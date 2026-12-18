import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowRight, House, Nfc, RotateCw, Send } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import DokilNfc, { type TouchProof } from '../../../modules/dokil-nfc';
import type { Api, Payment } from '../../../supabase/functions/api/contract';
import { Button, Screen } from '../../components';
import {
  AmountSheet, CodeInstead, CodeScanner, ConfirmSheet, DoneDetails, DoneFooter, local, shortBy, TouchStage, typedUsdc,
} from '../../features/pay/components';
import { sendPayment } from '../../features/pay/send';
import { useRunningPayment } from '../../features/pay/useRunningPayment';
import { useNfcStatus } from '../../features/touch/useNfcStatus';
import { useSendTouch } from '../../features/touch/useSendTouch';
import { declineTouch, verifyTouch } from '../../features/touch/verify';
import { useMe } from '../../features/wallet/useMe';
import { errorText } from '../../lib/api';
import { hasCode } from '../../lib/errors';
import { money } from '../../lib/money';
import { playNote } from '../../lib/sound';
import { space } from '../../theme/tokens';

type Target = Extract<Api['POST /touch/verify']['reply'], { kind: 'pay' }>;
const NOT_SENT = 'The payment did not go through. Nothing was sent';

export default function SendTouch() {
  useKeepAwake();
  const params = useLocalSearchParams<{ amount?: string }>();
  const { profile, balance, rate, refetch } = useMe();
  const currency = profile?.currency ?? 'USD';
  const nfc = useNfcStatus();

  const [byCode, setByCode] = useState(false);
  const [checking, setChecking] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [typed, setTyped] = useState(Number(params.amount) || 0); // in the sender's currency
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [unclear, setUnclear] = useState(false);
  const { payment: running, dismiss } = useRunningPayment();
  const attempt = useRef(0); // an answer that comes back after the person moved on is ignored

  const code = byCode || nfc === 'unsupported';
  // An unclear payment is looked up until the network answers.
  const late = unclear && running?.session_id === target?.sessionId ? running : null;
  const done = payment ?? (late?.status === 'success' ? late : null);
  const problem = refused ?? (late?.status === 'failed' ? NOT_SENT : null);
  const idle = !checking && !target && !problem;
  const { proof, miss, reset } = useSendTouch({ active: !code && nfc === 'ready' && idle });

  async function check(read: TouchProof | { sessionId: string; code: string }) {
    const mine = ++attempt.current;
    setChecking(true);
    try {
      const reply = await verifyTouch(read);
      if (mine !== attempt.current) return declineTouch(reply.sessionId);
      if (reply.kind === 'pay') setTarget(reply);
      else {
        declineTouch(reply.sessionId);
        setRefused('That phone has a deal open. Open the deal to collect it');
      }
    } catch (e) {
      if (mine === attempt.current) setRefused(errorText(e));
    } finally {
      if (mine === attempt.current) setChecking(false);
    }
  }

  useEffect(() => {
    if (!proof) return;
    void playNote('send');
    void check(proof);
  }, [proof]);
  // Leaving the screen without an answer is a no as well.
  const asking = useRef<string | null>(null);
  asking.current = target && !busy && !payment && !unclear ? target.sessionId : null;
  useEffect(() => () => {
    attempt.current++;
    if (asking.current) declineTouch(asking.current);
  }, []);

  function cancel() {
    if (!target) return;
    declineTouch(target.sessionId);
    touchAgain("You didn't confirm. Nothing was sent");
  }

  function startOver() {
    attempt.current++;
    setChecking(false);
    setTarget(null);
    setRefused(null);
    setSendError(null);
    setUnclear(false);
    if (late) dismiss();
    setTyped(Number(params.amount) || 0);
    if (!rate) refetch();
    reset();
  }

  function goHome() {
    if (late) dismiss(); // its result was seen here
    router.dismissTo('/');
  }

  // What the receiver asked for wins over what was typed here.
  const usdc = target?.amount ?? (typed && rate ? typedUsdc(typed, balance, currency, rate) : 0);
  const shown = local(usdc, currency, rate);
  const label = money(shown.value, shown.currency);
  const them = target?.to.name;
  const short = target ? shortBy(usdc, balance, currency, rate) : null;

  /** A touch pays once, so after this only another one helps. */
  function touchAgain(why: string) {
    setTarget(null);
    setRefused(why);
  }

  async function send() {
    if (!target) return;
    setBusy(true);
    setSendError(null);
    try {
      const sent = await sendPayment({ sessionId: target.sessionId, to: target.to, usdc, label });
      if (sent.status === 'failed') touchAgain(NOT_SENT);
      else if (sent.status === 'pending') setUnclear(true);
      else setPayment(sent);
    } catch (e) {
      if (hasCode(e, 'UNCLEAR')) setUnclear(true);
      else if (hasCode(e, 'TOUCH_INVALID', 'TOUCH_USED', 'TOUCH_EXPIRED')) touchAgain(errorText(e));
      else setSendError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (code && idle) {
    return (
      <Screen title="Send" back>
        <CodeScanner onCode={check} />
        {nfc === 'unsupported' ? null : (
          <View style={styles.link}>
            <Button kind="quiet" label="Touch phones instead" icon={Nfc} onPress={() => setByCode(false)} />
          </View>
        )}
      </Screen>
    );
  }

  const text = done ? `Sent to ${done.to_name}`
    : problem ? problem
    : unclear ? "We're checking whether this went through. Don't send it again yet"
    : target ? `Sending to ${them}`
    : checking ? 'One moment'
    : nfc === 'off' ? 'NFC is off. Turn it on so the phones can touch'
    : miss === 'LOST' ? 'Almost. Hold them together a little longer.'
    : miss === 'NOT_READY' ? 'Ask them to open Receive'
    : 'Hold your phones back to back';

  const footer = done ? <DoneFooter onDone={goHome} />
    : problem ? <Button label="Try again" icon={RotateCw} onPress={startOver} />
    : unclear ? <DoneFooter label="Go to Home" icon={House} onDone={goHome} />
    : idle && nfc === 'off' ? <Button label="Turn on NFC" icon={Nfc} onPress={() => DokilNfc.openNfcSettings()} />
    : null;

  return (
    <>
      <TouchStage
        title="Send"
        flow="out"
        back={done ? false : unclear && !problem ? goHome : true}
        state={done ? 'done' : problem ? 'failed' : idle ? 'waiting' : 'met'}
        you={profile?.name}
        them={them}
        text={text}
        footer={footer}
      >
        {done ? (
          <DoneDetails usdc={done.amount} currency={currency} rate={rate} txHash={done.tx_hash} />
        ) : idle ? (
          <CodeInstead who="Receiver" onPress={() => setByCode(true)} />
        ) : null}
      </TouchStage>

      <AmountSheet
        open={!!target && usdc === 0}
        onClose={cancel}
        title={`How much for ${them}?`}
        currency={currency}
        action="Next"
        icon={ArrowRight}
        problem={(n) => (rate ? shortBy(typedUsdc(n, balance, currency, rate), balance, currency, rate) : "We can't get the exchange rate right now. Try again in a moment")}
        onAmount={setTyped}
      />
      <ConfirmSheet
        open={!!target && usdc > 0 && !payment && !unclear}
        person={them ?? ''}
        usdc={usdc}
        currency={currency}
        rate={rate}
        detail={target?.amount != null ? `${them} asked for this amount` : "This can't be undone"}
        action={`Send ${label}`}
        icon={Send}
        onConfirm={send}
        onClose={cancel}
        error={sendError ?? (busy || payment ? null : short)} // the balance already drops while it is being sent
        busy={busy}
        disabled={!!short}
      />
    </>
  );
}

const styles = StyleSheet.create({
  link: { marginTop: space.l },
});
