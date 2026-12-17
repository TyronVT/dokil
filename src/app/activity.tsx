import { RotateCw } from 'lucide-react-native';
import { useEffect } from 'react';
import { SectionList, View } from 'react-native';
import { Notice, Screen, Skeleton, Txt } from '../components';
import { ActivityRow } from '../features/activity/components/ActivityRow';
import { type ActivityItem, useActivity } from '../features/activity/useActivity';
import { useMe } from '../features/wallet/useMe';
import { clock, dayLabel } from '../lib/time';
import { hit, space } from '../theme/tokens';

function byDay(items: ActivityItem[]) {
  const days: { title: string; data: ActivityItem[] }[] = [];
  for (const item of items) {
    const title = dayLabel(new Date(item.at));
    if (days.at(-1)?.title === title) days.at(-1)!.data.push(item);
    else days.push({ title, data: [item] });
  }
  return days;
}

export default function Activity() {
  const { profile, rate } = useMe();
  const { items, loading, error, more, hasMore, refetch } = useActivity();

  // A page can hold only deals that moved none of this person's money. The list cannot ask for more while it is empty.
  useEffect(() => {
    if (!items.length && hasMore) more();
  });

  return (
    <Screen title="Activity" back scroll={false}>
      <SectionList
        sections={byDay(items)}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ActivityRow item={item} when={clock(new Date(item.at))} currency={profile?.currency ?? 'USD'} rate={rate} />
        )}
        renderSectionHeader={({ section }) => (
          <Txt v="heading" accessibilityRole="header" style={{ paddingTop: space.l, paddingBottom: space.xs }}>{section.title}</Txt>
        )}
        stickySectionHeadersEnabled={false}
        onEndReached={more}
        ListEmptyComponent={
          loading ? (
            <View style={{ gap: space.m, paddingTop: space.l }}>
              {[0, 1, 2, 3].map((n) => <Skeleton key={n} width="100%" height={hit.primary} />)}
            </View>
          ) : error || hasMore ? undefined : <Txt tone="text2" style={{ paddingTop: space.l }}>Payments will show up here</Txt>
        }
        ListFooterComponent={
          error ? (
            <View style={{ paddingTop: space.l }}>
              <Notice tone="danger" text={error} action={{ label: 'Try again', icon: RotateCw, onPress: refetch }} />
            </View>
          ) : undefined
        }
      />
    </Screen>
  );
}
