import { useInfiniteQuery } from '@tanstack/react-query';
import type { Deal, Payment, PaymentStatus } from '../../../supabase/functions/api/contract';
import { useChange } from '../../hooks/useChange';
import { useLive } from '../../hooks/useLive';
import { errorText } from '../../lib/api';
import { afterFee } from '../../lib/money';
import { queryClient } from '../../lib/query';
import { ensureSession, rows, supabase } from '../../lib/supabase';

/** `refunded` is locked money that came back to the payer. A `failed` payment moved nothing. */
export type ActivityItem = {
  id: string; person: string; reason: string; usdc: number; direction: 'in' | 'out';
  at: string; txHash: string; status: PaymentStatus | 'refunded';
  /** What a deal was really worth in its own currency. A touch payment has no such record. */
  price?: { amount: number; currency: string };
};

const fromPayment = (p: Payment, me: string): ActivityItem => {
  const out = p.from_id === me;
  return {
    id: p.id, person: out ? p.to_name : p.from_name, reason: 'Touch payment', usdc: p.amount,
    direction: out ? 'out' : 'in', at: p.created_at, txHash: p.tx_hash, status: p.status,
  };
};

/** Null for a deal whose money was never this person's, such as for a collector who did not pay. */
function fromDeal(d: Deal, me: string): ActivityItem | null {
  const iSell = d.seller_id === me;
  const usdc = d.usdc_amount ?? 0;
  const item = { id: d.id, reason: d.title, at: d.updated_at };
  const price = (amount: number) => ({ amount, currency: d.price_currency });
  if (d.status === 'released') {
    if (!iSell && d.payer_id !== me) return null;
    return {
      ...item, status: 'success', txHash: d.release_tx ?? '', direction: iSell ? 'in' : 'out',
      person: iSell ? d.payer_name ?? '' : d.seller_name, usdc: iSell ? afterFee(usdc) : usdc,
      price: price(iSell ? afterFee(d.price_amount) : d.price_amount),
    };
  }
  if (d.payer_id !== me) return null;
  return {
    ...item, status: 'refunded', txHash: d.refund_tx ?? '', direction: 'in', person: d.seller_name,
    usdc: afterFee(usdc), price: price(afterFee(d.price_amount)),
  };
}

/** Reads one page: everything older than `before`, newest first. */
async function readPage(limit: number, before: string | null) {
  const me = await ensureSession();
  let payments = supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(limit);
  let deals = supabase.from('deals').select('*').in('status', ['released', 'refunded'])
    .order('updated_at', { ascending: false }).limit(limit);
  if (before) {
    payments = payments.lt('created_at', before);
    deals = deals.lt('updated_at', before);
  }
  const [paid, settled]: [Payment[] | null, Deal[] | null] = await Promise.all([rows(payments), rows(deals)]);
  const all = [
    ...(paid ?? []).map((p) => ({ at: p.created_at, item: fromPayment(p, me) })),
    ...(settled ?? []).map((d) => ({ at: d.updated_at, item: fromDeal(d, me) })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  // Past `limit`, the other table may hold newer rows that were not read yet, so the rest waits for the next page.
  const page = all.slice(0, limit);
  return { items: page.flatMap((x) => x.item ?? []), next: all.length >= limit ? page[page.length - 1].at : null };
}

/** What moved money in or out, newest first, `limit` at a time. */
export function useActivity({ limit = 20 }: { limit?: number } = {}) {
  const query = useInfiniteQuery({
    queryKey: ['activity', limit],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => readPage(limit, pageParam),
    getNextPageParam: (last) => last.next,
  });
  useLive('payments', undefined, (o) => { void query.refetch(o); });
  const newest = query.data?.pages[0].items[0];
  useChange(query.data && `${newest?.id} ${newest?.status}`, () => { void queryClient.invalidateQueries({ queryKey: ['me'] }); });
  return {
    items: query.data?.pages.flatMap((p) => p.items) ?? [],
    loading: query.isLoading,
    error: query.error ? errorText(query.error) : null,
    hasMore: query.hasNextPage,
    more: () => { if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage(); },
    refetch: () => { void query.refetch(); },
  };
}
