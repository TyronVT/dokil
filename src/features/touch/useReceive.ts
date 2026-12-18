import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Api, Payment, TouchKind } from '../../../supabase/functions/api/contract';
import { useLive } from '../../hooks/useLive';
import { useTouchReceiver } from '../../hooks/useTouch';
import { api, errorText } from '../../lib/api';
import { hasCode } from '../../lib/errors';
import { rows, supabase } from '../../lib/supabase';
import { refreshMoney } from '../pay/running';
import { useNfcStatus } from './useNfcStatus';

/** A session lives 2 minutes. Counted from the answer, so it does not matter if this phone's clock is off. */
const RENEW_MS = 100_000;
const DEAD_MS = 120_000;
/** A phone that says no tells us. This is for one that was switched off or lost its connection. */
const SILENCE_MS = 60_000;
const RETRY_MS = 3000;

type Session = Api['POST /touch/arm']['reply'] & { armedAt: number };
type Options = { kind: TouchKind; amount?: number; dealId?: string; enabled: boolean };

/** Lets another phone touch this one, for as long as the screen is open. `amount` is USDC. */
export function useReceive({ kind, amount, dealId, enabled }: Options) {
  const [session, setSession] = useState<Session | null>(null);
  const [touched, setTouched] = useState(false);
  const [who, setWho] = useState<string | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missed, setMissed] = useState<string | null>(null); // why the last touch came to nothing
  const [news, setNews] = useState(0); // every sign of life from the other side starts the silence again
  const [round, setRound] = useState(0);
  // Every session of this visit, newest first. Someone who takes long to confirm still pays into an older one.
  const ids = useRef<string[]>([]);
  const seen = useRef('');

  const arm = async (): Promise<Session> => {
    const reply = await api('POST /touch/arm', { body: { kind, amount, dealId } });
    ids.current = [reply.sessionId, ...ids.current].slice(0, 30);
    return { ...reply, armedAt: Date.now() };
  };

  // Another amount or deal needs another session, and the old one must not be answered any more.
  useEffect(() => {
    if (!enabled) return;
    let on = true;
    setSession(null);
    setTouched(false);
    setWho(null);
    setMissed(null);
    setError(null);
    arm().then((s) => { if (on) setSession(s); }, (e) => { if (on) setError(errorText(e)); });
    return () => { on = false; };
  }, [enabled, kind, amount, dealId, round]);

  // Takes a new session without any visible change: before the old one ends, or when a touch came to nothing.
  useEffect(() => {
    if (!enabled || !session || payment) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout>;
    const renew = async () => {
      try {
        const next = await arm();
        if (!on) return;
        if (touched) setMissed(`No answer from ${who ?? 'the other phone'} yet`);
        setSession(next);
        setTouched(false);
        setWho(null);
      } catch (e) {
        if (!on) return;
        if (hasCode(e, 'OFFLINE', 'SERVER') && (touched || Date.now() - session.armedAt < DEAD_MS)) {
          timer = setTimeout(renew, RETRY_MS);
        } else if (!touched) {
          setSession(null);
          setError(errorText(e));
        } // a deal that moved on after the touch is refused here, and its own screen shows how it goes
      }
    };
    timer = setTimeout(renew, touched ? SILENCE_MS : session.armedAt + RENEW_MS - Date.now());
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [enabled, session, touched, news, payment]);

  const armed = useMemo(() => (session ? { id: session.sessionId, key: session.key } : null), [session]);
  const off = useNfcStatus() === 'off'; // armed again once it is on
  useTouchReceiver(enabled && !off && payment?.status !== 'success' ? armed : null, () => {
    setTouched(true);
    setMissed(null);
    setNews((n) => n + 1);
  });

  async function read() {
    const asked = ids.current;
    if (!asked.length) return;
    const [touch, paid] = await Promise.all([
      rows(
        supabase.from('touch_sessions').select('id, status, touched_name, touched_at').in('id', asked)
          .in('status', ['touched', 'expired'])
          .order('touched_at', { ascending: false }).limit(1).maybeSingle(),
      ),
      kind === 'pay'
        ? rows<Payment | null>(
          supabase.from('payments').select('*').in('session_id', asked).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        )
        : null,
    ]);
    if (!ids.current.includes(asked[0])) return; // started again while this was on its way
    const now = [touch?.id, touch?.status, touch?.touched_at, paid?.id, paid?.status].join();
    if (now === seen.current) return;
    seen.current = now;
    if (paid) {
      setPayment(paid);
      setWho(paid.from_name);
      setTouched(true);
      refreshMoney(); // a pending one is also looked up by the server when the balance is read
    } else if (touch?.status === 'expired') { // they said no
      setTouched(false);
      setWho(null);
      setMissed(`${touch.touched_name} didn't confirm. No money moved`);
      if (touch.id === asked[0]) setSession((s) => s && { ...s, armedAt: 0 }); // used up, so take a new one now
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else if (touch) {
      setTouched(true);
      setMissed(null);
      setWho(touch.touched_name);
      setNews((n) => n + 1);
    }
  }
  const onChange = () => { read().catch(() => {}); }; // asked again soon
  useLive('touch_sessions', enabled ? undefined : null, onChange);
  useLive('payments', enabled && kind === 'pay' ? undefined : null, onChange);

  // Live changes can be read out of order, so a payment that looks unfinished is read again.
  useEffect(() => {
    if (payment?.status !== 'pending') return;
    const timer = setInterval(onChange, RETRY_MS);
    return () => clearInterval(timer);
  }, [payment?.status]);

  const state: 'preparing' | 'ready' | 'touched' | 'error' =
    touched ? 'touched' : session ? 'ready' : error ? 'error' : 'preparing';
  return {
    state,
    who,
    /** Why the last touch came to nothing. Another touch works already. */
    missed,
    /** For the QR code. Only for `pay`. */
    code: session?.code ? `dokil://pay/${session.sessionId}/${session.code}` : null,
    error,
    payment,
    retry: () => {
      ids.current = [];
      seen.current = '';
      setPayment(null);
      setRound((n) => n + 1);
    },
  };
}
