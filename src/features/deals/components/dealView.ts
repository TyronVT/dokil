import type { Deal } from '../../../../supabase/functions/api/contract';
import { money } from '../../../lib/money';
import { meetBy } from '../../../lib/time';

const STUCK_MS = 60_000;
/** A step the network is working on right now. */
export const isMoving = (d: Deal) => d.status === 'approving' || d.status === 'releasing' || d.status === 'refunding';
export const isOnHold = (d: Deal) => d.failure === 'ON_HOLD';
export const priceOf = (d: Pick<Deal, 'price_amount' | 'price_currency'>) => money(d.price_amount, d.price_currency);
/** USD per 1 unit that turns the locked USDC back into exactly the price, because the USDC was rounded up to a cent. */
export const priceRate = (d: Deal) => (d.usdc_amount ?? 0) / d.price_amount;

export type DealAction = 'share' | 'lock' | 'handOver' | 'collect' | 'takeBack' | 'tryAgain';

/** The one main button. `me` is the profile id of the person holding the phone. */
export function mainAction(d: Deal, me: string, now: number): DealAction | null {
  if (isOnHold(d)) return null;
  // The server leaves a failure when it has stopped working on a step, so nobody has to wait for that.
  if (isMoving(d)) return d.failure || now - Date.parse(d.updated_at) > STUCK_MS ? 'tryAgain' : null;
  if (d.status === 'draft') return me === d.seller_id ? 'share' : 'lock';
  if (d.status === 'locking') return me === d.payer_id ? 'lock' : null;
  if (d.status !== 'locked') return null;
  if (me === d.seller_id) return 'handOver';
  if (me === d.payer_id && isLate(d, now)) return 'takeBack';
  return me === d.collector_id ? 'collect' : null;
}

export const isLate = (d: Pick<Deal, 'meet_by'>, now: number) => Date.parse(d.meet_by) <= now;

/** The payer may only stop it before any money is in. */
export const canCancel = (d: Deal, me: string) =>
  me === d.seller_id ? ['draft', 'locking', 'locked'].includes(d.status) : me === d.payer_id && d.status === 'locking';

export function statusText(d: Deal, me: string, now: number): string {
  const payer = d.payer_name ?? 'The payer';
  const iPay = me === d.payer_id;
  const iSell = me === d.seller_id;
  if (isOnHold(d)) return 'This deal is on hold. A person has to settle it';
  switch (d.status) {
    case 'draft': return 'Waiting for someone to lock the money';
    case 'locking':
      if (iPay && d.failure === 'TX_UNCLEAR') return 'Your last try may have gone through. Finish locking checks that first, so you never pay twice';
      return iPay ? "The money isn't locked yet. Finish locking it" : `${payer} is locking the money`;
    case 'locked':
      if (isLate(d, now)) {
        if (iPay) return 'Nobody met in time. You can take the money back';
        return `Nobody met in time. You can still ${iSell ? 'hand it over' : 'collect it'} until ${payer} takes the money back`;
      }
      if (iSell) return `${priceOf(d)} is locked for you. Meet by ${meetBy(new Date(d.meet_by))}`;
      if (me === d.collector_id) return `Look it over first. Touching phones pays ${d.seller_name}`;
      return `${priceOf(d)} is locked until ${d.collector_name} meets ${d.seller_name}`;
    case 'approving': return 'Checking the approval';
    case 'releasing': return `Approved. Paying ${iSell ? 'you' : d.seller_name}`;
    case 'released': return `Paid to ${iSell ? 'you' : d.seller_name}`;
    case 'refunding': return `Sending the money back to ${iPay ? 'you' : payer}`;
    case 'refunded': return `The money went back to ${iPay ? 'you' : payer}`;
    case 'cancelled': return 'This deal was cancelled. No money was locked';
  }
}

/** One row for each person, with every part they play. */
export function people(d: Deal, me: string) {
  const parts = [
    { id: d.seller_id, name: d.seller_name, role: 'Seller' },
    { id: d.payer_id, name: d.payer_name, role: 'Payer' },
    { id: d.collector_id, name: d.collector_name, role: 'Collector' },
  ];
  const rows: { id: string; name: string; role: string; side: 'you' | 'them' }[] = [];
  for (const { id, name, role } of d.status === 'draft' ? parts.slice(0, 1) : parts) {
    if (!id || !name) continue;
    const row = rows.find((r) => r.id === id);
    if (row) row.role += ` and ${role.toLowerCase()}`;
    else rows.push({ id, name, role, side: id === me ? 'you' : 'them' });
  }
  return rows;
}

/** What happened so far. A step with a `tx` gets its time from the network. */
export function history(d: Deal, me: string): { text: string; at?: string; tx?: string | null }[] {
  const who = (id: string | null, name: string | null) => (id === me ? 'You' : name);
  const seller = who(d.seller_id, d.seller_name);
  const payer = who(d.payer_id, d.payer_name);
  const steps: { text: string; at?: string; tx?: string | null }[] = [{ text: `${seller} made the deal`, at: d.created_at }];
  if (!['draft', 'locking', 'cancelled'].includes(d.status)) steps.push({ text: `${payer} locked ${priceOf(d)}`, tx: d.lock_tx });
  if (d.status === 'releasing' || d.status === 'released') {
    steps.push({ text: `${who(d.collector_id, d.collector_name)} approved it`, tx: d.approve_tx });
  }
  if (d.status === 'released') steps.push({ text: `${seller} got paid`, tx: d.release_tx });
  if (d.status === 'refunded') steps.push({ text: `${payer} got the money back`, tx: d.refund_tx });
  if (d.status === 'cancelled') steps.push({ text: 'The deal was cancelled', at: d.updated_at });
  return steps;
}
