import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import type { Rate } from '../../../supabase/functions/api/contract';
import { api, errorText } from '../../lib/api';
import { hasCode } from '../../lib/errors';
import { queryClient } from '../../lib/query';

const FIVE_MINUTES = 5 * 60_000;
const HOUR_S = 60 * 60;
const storageKey = (currency: string) => `dokil.rate.v1.${currency}`;

/** Puts the last rate back, so the balance is right from the first frame. `useRate` ignores it when it is too old. */
export async function restoreRate(currency: string) {
  const saved = await AsyncStorage.getItem(storageKey(currency));
  if (saved) queryClient.setQueryData(['rate', currency], JSON.parse(saved), { updatedAt: 0 });
}

/** `rate` is USD for 1 unit, and null when there is none from the last hour. `at` is in unix seconds. */
export function useRate(currency: string | undefined) {
  const query = useQuery({
    queryKey: ['rate', currency],
    enabled: !!currency,
    staleTime: FIVE_MINUTES,
    refetchInterval: FIVE_MINUTES,
    queryFn: async () => {
      const rate = await api('GET /rates/:currency', { params: { currency: currency! } });
      await AsyncStorage.setItem(storageKey(currency!), JSON.stringify(rate));
      return rate;
    },
  });
  const known: Rate | undefined = query.data;
  const usable = known && (known.source === 'Fixed' || Date.now() / 1000 - known.at < HOUR_S) ? known : null;
  return {
    rate: usable?.rate ?? null,
    at: usable?.at ?? null,
    source: usable?.source ?? null,
    error: query.error && !usable ? errorText(query.error) : null,
    missing: !usable && hasCode(query.error, 'RATE_MISSING', 'RATE_OLD'),
    loading: !usable && query.isFetching,
    refetch: () => { void query.refetch(); },
  };
}
