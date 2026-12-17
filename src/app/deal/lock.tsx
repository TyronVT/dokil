import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams } from 'expo-router';
import { Circle, CircleDot, Lock, RotateCw } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Amount, Button, Field, Notice, Row, Screen, Skeleton, Txt } from '../../components';
import { Press } from '../../components/Press';
import { lockDeal } from '../../features/deals/actions';
import { isLate, priceOf } from '../../features/deals/components/dealView';
import { openDeal } from '../../features/deals/components/openDeal';
import { useNow } from '../../features/deals/components/useNow';
import { useDealCode } from '../../features/deals/useDeals';
import { shortBy } from '../../features/pay/components';
import { useMe } from '../../features/wallet/useMe';
import { errorText, hasCode } from '../../lib/errors';
import { afterFee, money, usdc } from '../../lib/money';
import { ago, meetBy } from '../../lib/time';
import { hit, space, useTheme } from '../../theme/tokens';

export default function LockDeal() {
  const code = useLocalSearchParams<{ code: string }>().code.toUpperCase();
  const now = useNow();
  const t = useTheme();
  const { profile, balance, rate } = useMe();
  const { preview, deal, quote, error, refetch } = useDealCode(code);
  const [someone, setSomeone] = useState(false);
  const [handle, setHandle] = useState('');
  const [handleError, setHandleError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleKey = `dokil.collector.v1.${code}`;
  useEffect(() => {
    void AsyncStorage.getItem(handleKey).then((saved) => {
      if (!saved) return;
      setHandle(saved);
      setSomeone(true);
    });
  }, [handleKey]);

  const left = useRef(false);
  // A lock that finishes after the person went elsewhere must not pull them back here.
  useEffect(() => {
    left.current = false;
    return () => { left.current = true; };
  }, []);
  function leave() {
    if (left.current) return;
    left.current = true;
    openDeal(code);
  }
  const over = !!preview && preview.status !== 'draft' && preview.status !== 'locking';
  useEffect(() => {
    if (over) leave();
  }, [over]);

  if (!preview || !quote) {
    return (
      <Screen title="Lock the money" back>
        {error ? (
          <Notice tone="danger" text={error} action={{ label: 'Try again', icon: RotateCw, onPress: refetch }} />
        ) : (
          <View style={styles.page}>
            <Amount value={null} currency="USD" />
            <Skeleton width="100%" height={56} />
            <Skeleton width="100%" height={56} />
          </View>
        )}
      </Screen>
    );
  }

  const seller = preview.seller_name;
  const currency = preview.price_currency;
  const label = priceOf(preview);
  const started = preview.status === 'locking'; // the amount and the collector are fixed from here
  const typed = handle.trim().replace(/^@/, '').toLowerCase();
  // Money that is already on its way counts as gone from the balance, so a started lock is left to the server.
  const blocked = started ? null
    : isLate(preview, now) ? `The meet-by time has passed. Ask ${seller} to make a new deal`
    : shortBy(quote.usdc, balance, profile?.currency ?? 'USD', rate);
  const rateText = quote.rate > 0.5 ? `${money(1, currency)} = $${quote.rate.toFixed(4)}` : `$1 = ${money(1 / quote.rate, currency)}`;

  async function lock() {
    if (!preview || !quote) return;
    setBusy(true);
    setProblem(null);
    setHandleError(null);
    try {
      await lockDeal({ id: preview.id, title: preview.title, label, collector: someone ? typed : 'me', rateAt: quote.at });
      void AsyncStorage.removeItem(handleKey);
      leave();
    } catch (e) {
      if (someone && hasCode(e, 'HANDLE_NOT_FOUND')) setHandleError(errorText(e));
      else if (someone && hasCode(e, 'NOT_YOURS')) setHandleError(`${seller} is the seller, so someone else has to collect it`);
      else if (hasCode(e, 'RATE_CHANGED')) {
        await refetch();
        setProblem('The exchange rate changed, so the cost is new. Look at it, then lock it again');
      } else {
        setProblem(errorText(e));
        void refetch(); // the deal may have moved on
      }
    } finally {
      setBusy(false);
    }
  }

  const option = (other: boolean, text: string) => (
    <Press
      accessibilityRole="radio"
      accessibilityLabel={text}
      accessibilityState={{ checked: someone === other, disabled: busy }}
      disabled={busy}
      onPress={() => {
        setSomeone(other);
        setHandleError(null);
      }}
      style={styles.option}
    >
      {someone === other
        ? <CircleDot size={24} color={t.text} strokeWidth={1.5} />
        : <Circle size={24} color={t.control} strokeWidth={1.5} />}
      <Txt v="bodyStrong" style={styles.fill}>{text}</Txt>
    </Press>
  );

  return (
    <Screen
      title="Lock the money"
      back
      footer={
        <>
          {busy ? <Txt v="caption" tone="text2" style={styles.center} accessibilityLiveRegion="polite">This takes about 20 seconds. Keep Dokil open</Txt> : null}
          <Button label={`Lock ${label}`} icon={Lock} onPress={lock} busy={busy} disabled={!!blocked || (someone && !started && !typed)} />
        </>
      }
    >
      <View style={styles.page}>
        <View style={styles.top}>
          <Txt v="heading" style={styles.center}>{preview.title}</Txt>
          <Amount value={preview.price_amount} currency={currency} sub={usdc(quote.usdc)} />
          {blocked ? <Txt tone="danger" tab style={styles.center} accessibilityLiveRegion="polite">{blocked}</Txt> : null}
        </View>

        {problem ? <Notice tone="danger" text={problem} /> : null}

        <View>
          {currency === 'USD' ? null : (
            <Row title="Rate" right={rateText} rightDetail={`Reflector, ${ago(quote.at)}`} />
          )}
          <Row title={`${seller} receives`} right={money(afterFee(preview.price_amount), currency)} rightDetail="The escrow service keeps 0.3%" />
          <Row title="Meet by" right={meetBy(new Date(preview.meet_by))} rightDetail="After this you can take the money back" />
          {started && deal?.collector_name ? <Row title="Collects it" right={deal.collector_name} /> : null}
        </View>

        {started ? null : (
          <View accessibilityRole="radiogroup" accessibilityLabel="Who collects it?">
            <Txt v="heading" accessibilityRole="header">Who collects it?</Txt>
            {option(false, 'Me')}
            {option(true, 'Someone else')}
            {someone ? (
              <Field
                label="Their handle"
                value={handle}
                onChangeText={(next) => {
                  setHandle(next);
                  void AsyncStorage.setItem(handleKey, next);
                  setHandleError(null);
                }}
                error={handleError}
                hint="They meet the seller and approve the payment"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!busy}
                maxLength={21}
              />
            ) : null}
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: space.xl, paddingTop: space.s, paddingBottom: space.l },
  top: { gap: space.xs },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: hit.primary },
  fill: { flex: 1 },
  center: { textAlign: 'center' },
});
