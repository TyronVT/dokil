import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { Check, HandCoins, Nfc, RotateCw, Undo2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import DokilNfc from '../../modules/dokil-nfc';
import { Button, QrCode, Screen, Skeleton, Txt } from '../components';
import { AmountSheet, CodeInstead, DoneDetails, DoneFooter, TouchStage } from '../features/pay/components';
import { useNfcStatus } from '../features/touch/useNfcStatus';
import { useReceive } from '../features/touch/useReceive';
import { NoRate } from '../features/wallet/components/NoRate';
import { useMe } from '../features/wallet/useMe';
import { money, toUsdc } from '../lib/money';
import { playNote } from '../lib/sound';
import { space } from '../theme/tokens';

const goHome = () => router.dismissTo('/');

export default function Receive() {
  useKeepAwake();
  const { profile, rate } = useMe();
  const currency = profile?.currency ?? 'USD';
  const nfc = useNfcStatus();

  const [byCode, setByCode] = useState(false);
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState<{ amount: number; usdc: number } | null>(null);
  const { state, who, missed, code, error, payment, retry } = useReceive({ kind: 'pay', amount: asked?.usdc, enabled: true });

  useEffect(() => {
    if (state === 'touched') void playNote('receive');
  }, [state]);

  const got = payment?.status === 'success' ? payment : null;
  const failed = payment?.status === 'failed';
  const showCode = byCode || nfc === 'unsupported';
  const open = !payment && (state === 'ready' || state === 'preparing');

  const ask = asked ? (
    <>
      <Txt tab tone="text2" style={styles.center}>Asking for {money(asked.amount, currency)}</Txt>
      <Button kind="quiet" label="Let them set the amount" icon={Undo2} onPress={() => setAsked(null)} />
    </>
  ) : (
    <>
      <NoRate />
      {rate ? <Button kind="quiet" label="Ask for an amount" icon={HandCoins} onPress={() => setAsking(true)} /> : null}
    </>
  );
  const sheet = (
    <AmountSheet
      open={asking && open}
      onClose={() => setAsking(false)}
      title="Ask for an amount"
      currency={currency}
      action="Ask for it"
      icon={Check}
      problem={() => (rate ? null : "We can't get the exchange rate right now. Try again in a moment")}
      onAmount={(amount) => {
        if (rate) setAsked({ amount, usdc: toUsdc(amount, rate) });
        setAsking(false);
      }}
    />
  );

  if (showCode && open) {
    return (
      <Screen title="Receive" back>
        <View style={styles.code}>
          {code ? <QrCode value={code} size={240} label="Payment code for the other phone" /> : <Skeleton width={240} height={240} />}
          <Txt v="heading" style={styles.center} accessibilityLiveRegion="polite">{missed ?? 'Ask them to scan this code'}</Txt>
          <Txt tone="text2" style={styles.center}>
            {missed ? 'They can scan this code to try again' : 'They tap Send, then point their camera at it.'}
          </Txt>
        </View>
        {ask}
        {nfc === 'unsupported' ? null : (
          <Button kind="quiet" label="Touch phones instead" icon={Nfc} onPress={() => setByCode(false)} />
        )}
        {sheet}
      </Screen>
    );
  }

  const off = open && nfc === 'off';
  const text = got ? `From ${got.from_name}`
    : failed ? `The payment from ${payment.from_name} did not go through`
    : state === 'error' ? error
    : state === 'touched' ? (who ? `${who} is confirming` : 'One moment')
    : off ? 'NFC is off. Turn it on so the phones can touch'
    : state === 'preparing' ? null
    : missed ?? 'Hold your phones back to back';

  const footer = got ? <DoneFooter onDone={goHome} />
    : failed || state === 'error' ? <Button label="Try again" icon={RotateCw} onPress={retry} />
    : off ? <Button label="Turn on NFC" icon={Nfc} onPress={() => DokilNfc.openNfcSettings()} />
    : null;

  return (
    <>
      <TouchStage
        title="Receive"
        flow="in"
        back={!got}
        state={got ? 'done' : failed || state === 'error' ? 'failed' : state === 'touched' ? 'met' : 'waiting'}
        pulse={state === 'touched'}
        you={profile?.name}
        them={got?.from_name ?? who ?? undefined}
        text={text}
        footer={footer}
      >
        {got ? (
          <DoneDetails usdc={got.amount} currency={currency} rate={rate} txHash={got.tx_hash} />
        ) : open ? (
          <>
            {missed && !off ? <Txt tone="text2" style={styles.center}>Hold your phones back to back to try again</Txt> : null}
            {off ? null : ask}
            <CodeInstead who="Sender" onPress={() => setByCode(true)} />
          </>
        ) : null}
      </TouchStage>
      {sheet}
    </>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  code: { alignItems: 'center', gap: space.m, paddingTop: space.xl, paddingBottom: space.l },
});
