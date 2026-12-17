import { Share } from 'react-native';
import type { Api, Deal, Prepared, TouchProof } from '../../../supabase/functions/api/contract';
import { api } from '../../lib/api';
import { ApiError, hasCode } from '../../lib/errors';
import { money } from '../../lib/money';
import { signPrepared } from '../../lib/stellar';
import { verifyTouch } from '../touch/verify';
import { signWith } from '../wallet/sign';
import { keepDeal, readDeal } from './useDeals';

const TRIES = 3;
/** The server needs a moment to take it, so one that is about to expire is replaced first. */
const expired = (p: Prepared) => Date.now() / 1000 > p.expiresAt - 5;
const wait = () => new Promise((done) => setTimeout(done, 2000));

/** `price` is in `currency`, the seller's own unless they chose dollars. `meetBy` is an ISO time. */
export const createDeal = async (body: Api['POST /deals']['body']) =>
  keepDeal((await api('POST /deals', { body })).deal);

/**
 * Locks the money with one fingerprint. `id` is the deal's, `label` the price as shown, `collector` is `me` or a
 * handle, `rateAt` the `at` of the quote on screen. `RATE_CHANGED` means the quote has to be read again first.
 */
export async function lockDeal(p: { id: string; title: string; label: string; collector: string; rateAt: number }): Promise<Deal> {
  const params = { id: p.id };
  // The server hands out the same transaction for as long as it can still land, so nobody pays twice.
  const prepare = () => api('POST /deals/:id/lock', { params, body: { collector: p.collector, rateAt: p.rateAt } });

  const first = await prepare();
  if (!first.funding) return keepDeal(first.deal);
  keepDeal(first.deal);
  let funding = first.funding;

  return keepDeal(await signWith(`Lock ${p.label} for ${p.title}`, async (pair) => {
    let unclear: unknown = null; // once the money may be on its way, "nothing was sent" is no longer true
    for (let tries = 1; ; tries++) {
      try {
        if (tries > 1 || expired(funding)) {
          const next = await prepare();
          if (!next.funding) return next.deal;
          funding = next.funding;
        }
        const signedXdr = signPrepared(funding.unsignedXdr, funding.txHash, pair);
        return (await api('POST /deals/:id/lock/submit', { params, body: { signedXdr } })).deal;
      } catch (e) {
        if (hasCode(e, 'UNCLEAR', 'TX_UNCLEAR')) unclear = e;
        const offline = hasCode(e, 'OFFLINE') && unclear;
        if (tries === TRIES || !(offline || hasCode(e, 'TX_EXPIRED', 'TX_FAILED', 'TX_UNCLEAR', 'UNCLEAR'))) throw offline || e;
        await wait();
      }
    }
  }));
}

/**
 * Pays the seller after a touch, with one fingerprint. The deal that comes back is not always `released`: look at
 * `status` and `failure`. Asks for a new approval with the same proof when the old one can no longer be used.
 */
export async function releaseDeal(p: {
  sessionId: string; deal: Deal; approval: Prepared; proof: TouchProof; label: string;
}): Promise<Deal> {
  const params = { id: p.deal.id };
  const renew = async () => {
    const reply = await verifyTouch(p.proof);
    if (reply.kind !== 'release') throw new ApiError('TOUCH_INVALID');
    return reply.approval;
  };
  return keepDeal(await signWith(`Pay ${p.deal.seller_name} ${p.label}`, async (pair) => {
    let approval = p.approval;
    let unclear: unknown = null;
    for (let tries = 1; ; tries++) {
      try {
        if (expired(approval)) approval = await renew();
        const signedXdr = signPrepared(approval.unsignedXdr, approval.txHash, pair);
        return (await api('POST /deals/:id/release', { params, body: { sessionId: p.sessionId, signedXdr } })).deal;
      } catch (e) {
        if (hasCode(e, 'UNCLEAR')) unclear = e;
        const lost = unclear && hasCode(e, 'UNCLEAR', 'OFFLINE'); // sending the same approval again is safe
        // The first request may have arrived after all, and then the deal has moved on.
        const deal = lost || hasCode(e, 'UNKNOWN_TX') ? await readDeal(p.deal.id).catch(() => null) : null;
        if (deal && deal.status !== 'locked') return deal;
        if (tries === TRIES || !(lost || hasCode(e, 'TX_EXPIRED', 'TX_FAILED', 'UNKNOWN_TX'))) throw lost ? unclear : e;
        if (!lost) approval = await renew();
        await wait();
      }
    }
  }));
}

/** Runs a step the server finishes by itself. Without an answer, the deal says whether it started. */
async function act(route: 'POST /deals/:id/refund' | 'POST /deals/:id/cancel' | 'POST /deals/:id/resume', id: string) {
  try {
    return keepDeal((await api(route, { params: { id } })).deal);
  } catch (e) {
    const deal = hasCode(e, 'UNCLEAR') ? await readDeal(id).catch(() => null) : null;
    if (!deal || ['draft', 'locking', 'locked'].includes(deal.status)) throw e;
    return keepDeal(deal);
  }
}
export const refundDeal = (id: string) => act('POST /deals/:id/refund', id);
export const cancelDeal = (id: string) => act('POST /deals/:id/cancel', id);
/** Reads the escrow and goes on with a step that got stuck. */
export const resumeDeal = (id: string) => act('POST /deals/:id/resume', id);

/** The code is in the text too, because many chat apps do not make our links tappable. */
export const shareDeal = (deal: Pick<Deal, 'code' | 'title' | 'price_amount' | 'price_currency'>) =>
  Share.share({
    message: `${deal.title}, ${money(deal.price_amount, deal.price_currency)}\n` +
      `Open it in Dokil with the code ${deal.code}\ndokil://deal/${deal.code}`,
  });
