import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowRight, HandCoins, Nfc, RotateCw } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import DokilNfc, { type TouchProof } from '../../../modules/dokil-nfc';
import type { Api } from '../../../supabase/functions/api/contract';
import { Button, Txt } from '../../components';
import { releaseDeal } from '../../features/deals/actions';
import { isMoving, isOnHold, mainAction, priceOf, priceRate, statusText } from '../../features/deals/components/dealView';
import { NeedsNfc } from '../../features/deals/components/NeedsNfc';
import { openDeal } from '../../features/deals/components/openDeal';
import { useNow } from '../../features/deals/components/useNow';
import { useDeal } from '../../features/deals/useDeals';
import { ConfirmSheet, DoneDetails, DoneFooter, TouchStage } from '../../features/pay/components';
import { useNfcStatus } from '../../features/touch/useNfcStatus';
import { useSendTouch } from '../../features/touch/useSendTouch';
import { declineTouch, verifyTouch } from '../../features/touch/verify';
import { useMe } from '../../features/wallet/useMe';
import { phoneKind } from '../../lib/biometry';
import { errorText, hasCode } from '../../lib/errors';
import { playNote } from '../../lib/sound';

type Touched = Extract<Api['POST /touch/verify']['reply'], { kind: 'release' }> & { proof: TouchProof };
const goHome = () => router.dismissTo('/');

export default function Collect() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useMe();
  const now = useNow();
  const nfc = useNfcStatus();
  const { deal, error: loadError, refetch } = useDeal(id);

  const [checking, setChecking] = useState(false);
  const [touched, setTouched] = useState<Touched | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const attempt = useRef(0); // an answer that comes back after the person moved on is ignored

  const open = deal?.status === 'locked';
  const idle = open && !checking && !touched && !problem;
  const { proof, miss, reset } = useSendTouch({ active: idle && nfc === 'ready' });

  async function check(read: TouchProof) {
    const mine = ++attempt.current;
    setChecking(true);
    try {
      const reply = await verifyTouch(read);
      if (mine !== attempt.current) return declineTouch(reply.sessionId);
      if (reply.kind === 'release' && reply.deal.id === id) setTouched({ ...reply, proof: read });
      else {
        declineTouch(reply.sessionId);
        setProblem('That phone is open on something else. Ask them to tap Hand over on this deal');
      }
    } catch (e) {
      if (mine === attempt.current) setProblem(errorText(e));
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
  asking.current = touched && open && !busy ? touched.sessionId : null;
  useEffect(() => () => {
    attempt.current++;
    if (asking.current) declineTouch(asking.current);
  }, []);

  function cancel() {
    if (!touched) return;
    declineTouch(touched.sessionId);
    setTouched(null);
    setPayError(null);
    setProblem("You didn't confirm. No money moved");
  }

  const ended = !!deal && ['refunding', 'refunded', 'cancelled'].includes(deal.status);
  useEffect(() => {
    if (ended) openDeal(deal.code);
  }, [ended]);

  function startOver() {
    attempt.current++;
    setChecking(false);
    setTouched(null);
    setProblem(null);
    setPayError(null);
    reset();
  }

  async function pay() {
    if (!touched || !deal) return;
    setBusy(true);
    setPayError(null);
    try {
      await releaseDeal({ ...touched, label: priceOf(deal) });
    } catch (e) {
      if (hasCode(e, 'TOUCH_INVALID', 'TOUCH_USED', 'TOUCH_EXPIRED')) {
        setTouched(null); // only another touch helps
        setProblem(errorText(e));
      } else setPayError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (nfc === 'unsupported') {
    return (
      <NeedsNfc
        title="Collect"
        next={`If nobody meets by the agreed time, ${deal && deal.payer_id !== profile?.id ? deal.payer_name : 'you'} can take the money back.`}
      />
    );
  }

  const seller = deal?.seller_name;
  const paid = deal?.status === 'released';
  const moving = !!deal && isMoving(deal);
  const held = !!deal && isOnHold(deal);
  const stuck = held || (moving && mainAction(deal, profile?.id ?? '', now) === 'tryAgain');

  const text = !deal ? loadError
    : paid || moving || held ? statusText(deal, deal.collector_id ?? '', now)
    : problem ? problem
    : touched ? `Confirm to pay ${seller}`
    : checking ? 'One moment'
    : nfc === 'off' ? 'NFC is off. Turn it on so the phones can touch'
    : miss === 'LOST' ? 'Almost. Hold them together a little longer.'
    : miss === 'NOT_READY' ? `Ask ${seller} to tap Hand over`
    : `Look it over first. Touching phones pays ${seller}`;

  const footer = paid ? <DoneFooter onDone={goHome} />
    : stuck ? <Button label="See the deal" icon={ArrowRight} onPress={() => openDeal(deal.code)} />
    : problem && open ? <Button label="Try again" icon={RotateCw} onPress={startOver} />
    : !deal && loadError ? <Button label="Try again" icon={RotateCw} onPress={refetch} />
    : idle && nfc === 'off' ? <Button label="Turn on NFC" icon={Nfc} onPress={() => DokilNfc.openNfcSettings()} />
    : null;

  return (
    <>
      <TouchStage
        title="Collect"
        flow="out"
        back={!paid}
        state={paid ? 'done' : held || (problem && open) ? 'failed' : moving || touched || checking ? 'met' : 'waiting'}
        you={profile?.name}
        them={seller}
        text={text}
        footer={footer}
      >
        {paid ? (
          <DoneDetails usdc={deal.usdc_amount ?? 0} currency={deal.price_currency} rate={priceRate(deal)} txHash={deal.release_tx} />
        ) : idle && nfc === 'ready' ? (
          <>
            <Txt tone="text2" style={styles.center}>When you're happy with it, hold your phones back to back</Txt>
            <Txt v="caption" tone="text3" style={styles.center}>{phoneKind === 'iPhone' ? 'Both phones must be iPhones' : 'Both phones must be Android'}</Txt>
          </>
        ) : null}
      </TouchStage>
      <ConfirmSheet
        open={!!touched && open}
        person={seller ?? ''}
        title={deal?.title}
        usdc={deal?.usdc_amount ?? 0}
        currency={deal?.price_currency ?? 'USD'}
        rate={deal ? priceRate(deal) : null}
        detail={`${seller} is paid right away. This can't be undone`}
        action={`Pay ${seller}`}
        icon={HandCoins}
        onConfirm={pay}
        onClose={cancel}
        error={payError}
        busy={busy}
      />
    </>
  );
}

const styles = StyleSheet.create({ center: { textAlign: 'center' } });
