import { router, useLocalSearchParams } from 'expo-router';
import { HandCoins, Handshake, Keyboard, Lock, type LucideIcon, RotateCw, Share2, Undo2, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Amount, Button, Notice, PersonCircle, Row, Screen, Skeleton, Txt } from '../../components';
import { resumeDeal, shareDeal } from '../../features/deals/actions';
import { CodeSheet } from '../../features/deals/components/CodeSheet';
import { DealCode } from '../../features/deals/components/DealCode';
import {
  canCancel, history, isLate, isMoving, isOnHold, mainAction, people, priceOf, statusText,
} from '../../features/deals/components/dealView';
import { HistoryRow } from '../../features/deals/components/HistoryRow';
import { MoneyBackSheet } from '../../features/deals/components/MoneyBackSheet';
import { useNow } from '../../features/deals/components/useNow';
import { useDeal, useDealCode, useDeals } from '../../features/deals/useDeals';
import { useMe } from '../../features/wallet/useMe';
import { errorText } from '../../lib/api';
import { usdc } from '../../lib/money';
import { meetBy } from '../../lib/time';
import { space } from '../../theme/tokens';

export default function DealPage() {
  const code = useLocalSearchParams<{ code: string }>().code.toUpperCase();
  const now = useNow();
  const me = useMe().profile?.id ?? '';
  const [sheet, setSheet] = useState<'code' | 'back' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // My own deals open without asking for the exchange rate, which a preview needs.
  const mine = useDeals();
  const known = mine.deals.find((d) => d.code === code);
  const look = useDealCode(known || mine.loading ? '' : code);
  const live = useDeal(known?.id ?? look.deal?.id);
  const deal = live.deal ?? known ?? look.deal;
  const view = deal ?? look.preview;

  // Nobody knows yet if the money went in, so the server looks it up.
  const unclear = deal?.status === 'locking' && deal.failure === 'TX_UNCLEAR' ? deal.id : null;
  useEffect(() => {
    if (unclear) resumeDeal(unclear).catch(() => {});
  }, [unclear]);

  if (!view) {
    const error = mine.loading || look.loading ? null : look.error;
    return (
      <Screen title="Deal" back>
        {error ? (
          <View style={styles.missing}>
            <Notice tone="danger" text={error} action={{ label: 'Try again', icon: RotateCw, onPress: look.refetch }} />
            <Button kind="quiet" label="Type another code" icon={Keyboard} onPress={() => setSheet('code')} />
            <CodeSheet open={sheet === 'code'} onClose={() => setSheet(null)} initial={code} />
          </View>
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

  const seller = { id: 'seller', name: view.seller_name, role: 'Seller', side: 'them' as const };
  const action = !me ? null : deal ? mainAction(deal, me, now) : view.status === 'draft' ? 'lock' : null;
  const status = deal ? statusText(deal, me, now)
    : view.status === 'draft' ? 'Waiting for someone to lock the money'
    : view.status === 'cancelled' ? 'This deal was cancelled'
    : 'Someone else has already locked this deal';

  const touch = (pathname: '/deal/hand-over' | '/deal/collect') => () => {
    if (deal) router.push({ pathname, params: { id: deal.id } });
  };
  const resume = async () => {
    setProblem(null);
    try {
      if (deal) await resumeDeal(deal.id);
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  const buttons: Record<NonNullable<typeof action>, { label: string; icon: LucideIcon; onPress: () => unknown }> = {
    share: { label: 'Share', icon: Share2, onPress: () => shareDeal(view) },
    lock: {
      label: view.status === 'locking' ? 'Finish locking' : `Lock ${priceOf(view)}`,
      icon: Lock,
      onPress: () => router.push({ pathname: '/deal/lock', params: { code } }),
    },
    handOver: { label: 'Hand over', icon: Handshake, onPress: touch('/deal/hand-over') },
    collect: { label: 'Collect', icon: HandCoins, onPress: touch('/deal/collect') },
    takeBack: { label: 'Take it back', icon: Undo2, onPress: () => setSheet('back') },
    tryAgain: { label: 'Try again', icon: RotateCw, onPress: resume },
  };

  // The seller's line about a locked deal already says it.
  const showMeetBy = !isLate(view, now) && (['draft', 'locking'].includes(view.status) || (view.status === 'locked' && me !== deal?.seller_id));
  const locked = deal?.status === 'draft' ? null : deal?.usdc_amount;
  const cost = locked ?? (deal ? null : look.quote?.usdc);
  const alsoCollects = action === 'takeBack' && me === deal?.collector_id;

  return (
    <Screen title={view.title} back footer={action && <Button {...buttons[action]} />}>
      <View style={styles.page}>
        <View style={styles.price}>
          <Amount value={view.price_amount} currency={view.price_currency} sub={cost ? usdc(cost) : undefined} />
          {showMeetBy ? <Txt tone="text2" tab style={styles.center}>Meet by {meetBy(new Date(view.meet_by))}</Txt> : null}
        </View>

        <View>
          {(deal ? people(deal, me) : [seller]).map((p) => (
            <Row
              key={p.id}
              left={<PersonCircle name={p.name} side={p.side} />}
              title={p.side === 'you' ? `${p.name} (you)` : p.name}
              detail={p.role}
            />
          ))}
        </View>

        <View style={styles.status} accessibilityLiveRegion="polite">
          <Txt v="bodyStrong" tab>{status}</Txt>
          {deal && isMoving(deal) && !isOnHold(deal) ? (
            <Txt tone="text2">
              {action === 'tryAgain' ? 'This is taking longer than it should. The money is safe. Try again' : 'This takes about 20 seconds'}
            </Txt>
          ) : null}
          {deal?.status === 'locked' && deal.failure ? (
            <Txt tone="text2">The last try didn't go through. Nobody was paid, so you can touch phones again</Txt>
          ) : null}
        </View>

        {problem ? <Notice tone="danger" text={problem} /> : null}
        {deal && live.error ? (
          <Notice text="We can't reach the network, so this may be out of date" action={{ label: 'Try again', icon: RotateCw, onPress: live.refetch }} />
        ) : null}

        {action === 'share' ? <DealCode code={code} /> : null}

        {deal ? (
          <View>
            <Txt v="heading" accessibilityRole="header">What happened</Txt>
            {history(deal, me).map((step) => <HistoryRow key={step.text} {...step} />)}
          </View>
        ) : null}

        {alsoCollects ? <Button kind="quiet" label="Collect it after all" icon={HandCoins} onPress={touch('/deal/collect')} /> : null}
        {deal && canCancel(deal, me) ? <Button kind="quiet" label="Cancel deal" icon={X} onPress={() => setSheet('back')} /> : null}
      </View>
      {deal ? <MoneyBackSheet deal={deal} me={me} open={sheet === 'back'} onClose={() => setSheet(null)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: space.xl, paddingTop: space.s, paddingBottom: space.l },
  missing: { gap: space.m, paddingTop: space.s },
  price: { gap: space.xs },
  status: { gap: space.xs },
  center: { textAlign: 'center' },
});
