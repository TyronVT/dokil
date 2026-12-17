import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { ArrowDownLeft, ArrowUpRight, Check, ChevronRight, Keyboard, Plus, RotateCw, Settings } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Deal } from '../../supabase/functions/api/contract';
import { Amount, Button, Card, IconButton, Notice, PersonCircle, Screen, Skeleton, Txt } from '../components';
import { ActivityRow } from '../features/activity/components/ActivityRow';
import { useActivity } from '../features/activity/useActivity';
import { CodeSheet } from '../features/deals/components/CodeSheet';
import { priceOf, statusText } from '../features/deals/components/dealView';
import { useNow } from '../features/deals/components/useNow';
import { useDeals } from '../features/deals/useDeals';
import { local } from '../features/pay/components';
import type { RunningPayment } from '../features/pay/running';
import { useRunningPayment } from '../features/pay/useRunningPayment';
import { useMe } from '../features/wallet/useMe';
import { ApiError } from '../lib/api';
import { bio } from '../lib/biometry';
import { usdc } from '../lib/money';
import { dayLabel } from '../lib/time';
import { hit, space, useTheme } from '../theme/tokens';

const WARNED = 'dokil.warned.v1';
const CLOSED = ['released', 'refunded', 'cancelled'];
const OFFLINE = new ApiError('OFFLINE').message;

const RUNNING = {
  pending: (p: RunningPayment) => `${p.label} to ${p.to_name}. We're checking whether this went through. Don't send it again yet`,
  success: (p: RunningPayment) => `${p.label} went through. Sent to ${p.to_name}`,
  failed: (p: RunningPayment) => `${p.label} didn't go through. Nothing was sent to ${p.to_name}`,
};

function DealCard({ deal, me, now }: { deal: Deal; me: string; now: number }) {
  const price = priceOf(deal);
  const status = statusText(deal, me, now);
  return (
    <Card
      accessibilityLabel={`${deal.title}, ${price}, ${status}`}
      onPress={() => router.push({ pathname: '/deal/[code]', params: { code: deal.code } })}
    >
      <View style={styles.deal}>
        <Txt v="bodyStrong" style={{ flexShrink: 1 }}>{deal.title}</Txt>
        <Txt v="bodyStrong" tab>{price}</Txt>
      </View>
      <Txt v="caption" tone="text2" tab>{status}</Txt>
    </Card>
  );
}

export default function Home() {
  const t = useTheme();
  const now = useNow();
  const me = useMe();
  const { profile, balance, rate } = me;
  const deals = useDeals();
  const activity = useActivity({ limit: 5 });
  const running = useRunningPayment();
  const [typing, setTyping] = useState(false);
  const [warned, setWarned] = useState(true);
  useEffect(() => { void AsyncStorage.getItem(WARNED).then((seen) => setWarned(!!seen)); }, []);

  const currency = profile?.currency ?? 'USD';
  const have = balance === null || (!rate && me.loading) ? null : local(balance, currency, rate);
  const error = me.error ?? deals.error ?? activity.error;
  const retry = () => {
    me.refetch();
    deals.refetch();
    activity.refetch();
  };
  const sent = running.payment;

  return (
    <Screen
      footer={
        <View style={styles.row}>
          <Button grow kind="outlined" label="Receive" icon={ArrowDownLeft} onPress={() => router.push('/receive')} />
          <Button grow label="Send" icon={ArrowUpRight} onPress={() => router.push('/send/amount')} />
        </View>
      }
    >
      <View style={styles.top}>
        {profile && <PersonCircle name={profile.name} side="you" />}
        <Txt v="bodyStrong" style={{ flex: 1 }}>{profile?.name}</Txt>
        <IconButton icon={Settings} label="Settings" onPress={() => router.push('/settings')} />
      </View>

      <View style={styles.balance}>
        <Amount
          value={have?.value ?? null}
          currency={have?.currency ?? currency}
          sub={balance === null ? undefined : usdc(balance)}
          animate
        />
        <Txt v="caption" tone="text3">Test money</Txt>
      </View>

      <View style={styles.sections}>
        {sent && (
          <Notice
            text={RUNNING[sent.status](sent)}
            tone={sent.status === 'failed' ? 'danger' : 'plain'}
            action={sent.status === 'pending' ? undefined : { label: 'OK', icon: Check, onPress: running.dismiss }}
          />
        )}
        {!warned && !!balance && (
          <Notice
            text={bio(
              "If you lose this phone, delete the app or change the fingerprints saved on it, the money in this wallet can't be recovered.",
              "If you lose this phone, delete the app or set up Face ID again, the money in this wallet can't be recovered.",
            )}
            action={{ label: 'OK', icon: Check, onPress: () => { setWarned(true); void AsyncStorage.setItem(WARNED, 'yes'); } }}
          />
        )}
        {error && (
          <Notice
            text={error !== OFFLINE ? error
              : balance === null ? "You're offline. Connect to the internet to see your balance"
              : "You're offline. This is the last balance we saw"}
            action={{ label: 'Try again', icon: RotateCw, onPress: retry }}
          />
        )}

        <View style={styles.list}>
          <View style={styles.heading}>
            <Txt v="heading" accessibilityRole="header">Deals</Txt>
            <Button kind="quiet" label="Enter a code" icon={Keyboard} onPress={() => setTyping(true)} />
          </View>
          {profile && deals.deals.filter((d) => !CLOSED.includes(d.status))
            .map((d) => <DealCard key={d.id} deal={d} me={profile.id} now={now} />)}
          <Card dashed accessibilityLabel="New deal" onPress={() => router.push('/deal/new')}>
            <View style={styles.new}>
              <Plus size={20} color={t.text} strokeWidth={1.5} />
              <Txt v="bodyStrong">New deal</Txt>
            </View>
          </Card>
        </View>

        <View>
          <View style={styles.heading}>
            <Txt v="heading" accessibilityRole="header">Activity</Txt>
            {activity.items.length > 0 && (
              <Button kind="quiet" label="See all" icon={ChevronRight} onPress={() => router.push('/activity')} />
            )}
          </View>
          {activity.loading && (
            <View style={styles.list}>
              <Skeleton width="100%" height={hit.primary} />
              <Skeleton width="100%" height={hit.primary} />
            </View>
          )}
          {activity.items.slice(0, 5).map((item) => (
            <ActivityRow key={item.id} item={item} when={dayLabel(new Date(item.at))} currency={currency} rate={rate} />
          ))}
          {!activity.loading && !activity.error && !activity.items.length && (
            <Txt tone="text2">Payments will show up here</Txt>
          )}
        </View>
      </View>
      <CodeSheet open={typing} onClose={() => setTyping(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  balance: { alignItems: 'center', gap: space.xs, paddingVertical: space.xxl },
  sections: { gap: space.xl, paddingBottom: space.l },
  row: { flexDirection: 'row', gap: space.m },
  list: { gap: space.m },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', minHeight: hit.min },
  deal: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: space.m },
  new: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});
