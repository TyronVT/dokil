import { useQuery } from '@tanstack/react-query';
import type { Deal } from '../../../supabase/functions/api/contract';
import { useChange } from '../../hooks/useChange';
import { useLive } from '../../hooks/useLive';
import { api, errorText } from '../../lib/api';
import { queryClient } from '../../lib/query';
import { rows, supabase } from '../../lib/supabase';
import { refreshMoney } from '../pay/running';

export const readDeal = (id: string): Promise<Deal | null> =>
  rows(supabase.from('deals').select('*').eq('id', id).maybeSingle());

/** Shows a deal the server just sent everywhere, and reads again what follows from it. */
export function keepDeal(deal: Deal) {
  queryClient.setQueryData(['deal', deal.id], deal);
  void queryClient.invalidateQueries({ queryKey: ['deals'] });
  void queryClient.invalidateQueries({ queryKey: ['deal-code', deal.code] });
  refreshMoney();
  return deal;
}

/** Every deal this person is part of, the one that changed last first. */
export function useDeals() {
  const query = useQuery({
    queryKey: ['deals'],
    queryFn: async (): Promise<Deal[]> => {
      // shortcut: the 50 that changed last, page through them when someone has more open at once
      return await rows(supabase.from('deals').select('*').order('updated_at', { ascending: false }).limit(50)) ?? [];
    },
  });
  useLive('deals', undefined, (o) => { void query.refetch(o); });
  useChange(query.data?.map((d) => d.id + d.status).join(), refreshMoney);
  return {
    deals: query.data ?? [],
    loading: query.isLoading,
    error: query.error ? errorText(query.error) : null,
    refetch: () => { void query.refetch(); },
  };
}

/** One deal, live. `deal` is null while it loads and for someone who is not part of it. */
export function useDeal(id: string | null | undefined) {
  const query = useQuery({ queryKey: ['deal', id], enabled: !!id, queryFn: () => readDeal(id!) });
  useLive('deals', id ? `id=eq.${id}` : null, (o) => { void query.refetch(o); });
  return {
    deal: query.data ?? null,
    loading: query.isLoading,
    error: query.error ? errorText(query.error) : null,
    refetch: () => { void query.refetch(); },
  };
}

/** A deal by its code, also for someone who is not part of it yet. Refetch it when the rate changed. */
export function useDealCode(code: string) {
  const query = useQuery({
    queryKey: ['deal-code', code.toUpperCase()],
    enabled: !!code,
    queryFn: async () => {
      const found = await api('GET /deals/code/:code', { params: { code } });
      if (found.deal) queryClient.setQueryData(['deal', found.deal.id], found.deal);
      return found;
    },
  });
  return {
    preview: query.data?.preview ?? null,
    deal: query.data?.deal ?? null,
    quote: query.data?.quote ?? null,
    loading: query.isLoading,
    error: query.error ? errorText(query.error) : null,
    refetch: () => query.refetch(),
  };
}
