import { type Context, Hono } from 'npm:hono@4.13.27';
import type { Deps, WithProfile } from '../app.ts';
import type { Api, Deal, DealPreview, DealStatus, ErrorCode, Prepared } from '../contract.ts';
import { DUPLICATE, must } from '../lib/db.ts';
import { ApiError, fail, readBody } from '../lib/errors.ts';
import { toUsdc } from '../lib/rates.ts';
import { parseTx, signedBy, txHash } from '../lib/stellar.ts';

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no look-alikes: 0 O 1 I L
const TOUCH_MS = 5 * 60_000;
/** Longer than any step takes. After this, a step that neither finished nor failed has crashed. */
const STEP_MS = 120_000;
/** A ledger that closed just before a transaction expired can reach us a little later. */
const LATE_MS = 15_000;
/** Our node is never this far behind. After this, a sent transaction is over even if the network forgot it. */
const FORGOTTEN_MS = 10 * 60_000;

type PreparedRow = { tx_hash: string; unsigned_xdr: string; session_id: string | null; used_at: string | null; expires_at: string };
type Seen = Awaited<ReturnType<Deps['escrow']['read']>>;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const now = () => new Date().toISOString();
const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => LETTERS[x % LETTERS.length]).join('');
const expired = (p: PreparedRow) => Date.parse(p.expires_at) <= Date.now();
const asPrepared = (p: PreparedRow): Prepared => ({
  unsignedXdr: p.unsigned_xdr, txHash: p.tx_hash, expiresAt: Math.floor(Date.parse(p.expires_at) / 1000),
});
const log = (deal: Deal, e: unknown) => console.error('deal', deal.id, deal.status, e instanceof Error ? e.message : e);

function readTx(signedXdr: unknown) {
  if (typeof signedXdr !== 'string') return fail('BAD_REQUEST');
  try {
    return parseTx(signedXdr);
  } catch {
    return fail('BAD_REQUEST');
  }
}

export function deals({ db, chain, escrow, rate }: Deps) {
  const app = new Hono<WithProfile>();

  const get = async (id: string): Promise<Deal> => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('NOT_FOUND');
    return await must(db.from('deals').select('*').eq('id', id).maybeSingle()) ?? fail('NOT_FOUND');
  };

  /** Writes fields other than the state, only while the deal is still in the state we saw. */
  const patch = (deal: Deal, fields: Partial<Deal>): Promise<Deal | null> =>
    must(db.from('deals').update({ ...fields, updated_at: now() }).eq('id', deal.id).eq('status', deal.status).select().maybeSingle());

  /**
   * Moves a deal, or returns null when someone else did. The fields go in first, so a crash cannot leave a
   * state without them. After the move nobody can change them, so they say whose move it was.
   */
  const move = async (deal: Deal, to: DealStatus, fields: Partial<Deal> = {}): Promise<Deal | null> => {
    await patch(deal, { failure: null, ...fields });
    return await must(db.rpc('move_deal', { p_deal: deal.id, p_from: [deal.status], p_to: to }).maybeSingle()) as Deal | null;
  };

  /** Ends a step that could not finish. A failure on the deal means nobody is working on it, so it can be retried at once. */
  const stop = async (deal: Deal, failure: ErrorCode): Promise<Deal> => await patch(deal, { failure }) ?? await get(deal.id);

  /** Takes over a stuck step. Null while another request is still on it. */
  const takeOver = (deal: Deal): Promise<Deal | null> =>
    must(
      db.from('deals').update({ failure: null, updated_at: now() }).eq('id', deal.id).eq('status', deal.status)
        .or(`failure.not.is.null,updated_at.lt."${new Date(Date.now() - STEP_MS).toISOString()}"`)
        .select().maybeSingle(),
    );

  const publicKey = async (userId: string | null): Promise<string> =>
    (await must(db.from('profiles').select('public_key').eq('id', userId).single()))!.public_key;

  /** True when the transaction can no longer land. Read the escrow after this, not before. */
  const isOver = async (p: PreparedRow) =>
    Date.parse(p.expires_at) + (p.used_at === null ? LATE_MS : FORGOTTEN_MS) < Date.now() ||
    (p.used_at !== null &&
      await chain.outcome(p.tx_hash, Date.parse(p.expires_at) / 1000).catch(() => 'pending') === 'failed');

  /** Our node can be a few seconds behind the one that took the transaction, so a sent one gets a few reads. */
  const readAfter = async (deal: Deal, sent: boolean, done: (seen: Seen) => boolean) => {
    for (let left = sent ? 5 : 0;; left--) {
      const seen = await escrow.read(deal.contract_id!);
      if (done(seen) || left === 0) return seen;
      await sleep(1000);
    }
  };
  const isFull = (deal: Deal) => (seen: Seen) => seen.balance >= deal.usdc_amount!;

  /** Runs a step whose transaction may have moved money. It never throws away where the deal stands. */
  const step = (run: (deal: Deal) => Promise<Deal>) => async (deal: Deal) => {
    try {
      return await run(deal);
    } catch (e) {
      log(deal, e);
      return await stop(deal, 'ESCROW');
    }
  };

  /** Pays out unless the escrow already did, and believes only the escrow about the result. */
  const payOut = async (
    deal: Deal, flag: 'released' | 'resolved', to: 'released' | 'refunded', column: 'release_tx' | 'refund_tx',
    send: (save: (hash: string) => Promise<void>) => Promise<unknown>,
  ) => {
    let hash = deal[column];
    let seen = await escrow.read(deal.contract_id!);
    // A dispute after the approval may be a try to get both the item and the money.
    const onHold = () => flag === 'released' && !seen.released && (seen.disputed || seen.resolved);
    if (onHold()) return await stop(deal, 'ON_HOLD');
    if (!seen[flag]) {
      let sent = false;
      try {
        await send(async (next) => {
          if (!await patch(deal, { [column]: next })) throw new Error('DEAL_MOVED');
          hash = next;
        });
        sent = true;
      } catch (e) {
        log(deal, e);
      }
      seen = await readAfter(deal, sent, (s) => s[flag]);
      if (onHold()) return await stop(deal, 'ON_HOLD');
      if (!seen[flag]) return await stop(deal, 'ESCROW');
      // Refused because an earlier try had landed after all: that one is the payout.
      const earlier = deal[column];
      if (!sent && earlier && await chain.outcome(earlier, 0).catch(() => 'pending') === 'success') hash = earlier;
    }
    return await move(deal, to, { [column]: hash }) ?? await get(deal.id);
  };

  const finishRelease = step(async (deal) => {
    const done = await payOut(deal, 'released', 'released', 'release_tx', (save) => escrow.release(deal.contract_id!, save));
    if (done.status === 'released') {
      await must(db.from('touch_sessions').update({ status: 'done' }).eq('deal_id', deal.id).eq('status', 'touched'));
    }
    return done;
  });

  const finishRefund = step(async (deal) => {
    const payer = await publicKey(deal.payer_id);
    return await payOut(deal, 'resolved', 'refunded', 'refund_tx', (save) => escrow.refund(deal.contract_id!, payer, save));
  });

  const finishApproval = (sent: boolean) => step(async (deal) => {
    const approval: PreparedRow | null = deal.approve_tx
      ? await must(db.from('prepared_txs').select('*').eq('tx_hash', deal.approve_tx).maybeSingle())
      : null;
    const over = !approval || await isOver(approval);
    const seen = await readAfter(deal, sent, (s) => s.approved);
    if (seen.approved && (seen.disputed || seen.resolved)) return await stop(deal, 'ON_HOLD');
    if (seen.approved) {
      const moved = await move(deal, 'releasing');
      return moved ? await finishRelease(moved) : await get(deal.id);
    }
    if (!over) return await stop(deal, 'TX_UNCLEAR');
    return await move(deal, 'locked', { failure: 'TX_FAILED' }) ?? await get(deal.id);
  });

  const refund = async (deal: Deal) => {
    const moved = await move(deal, 'refunding');
    return moved ? await finishRefund(moved) : await get(deal.id);
  };

  /** Reads the escrow and goes on from what really happened. */
  const resume = async (deal: Deal): Promise<Deal> => {
    if (deal.failure === 'ON_HOLD' || !deal.contract_id) return deal;
    if (deal.status === 'locking') {
      return isFull(deal)(await escrow.read(deal.contract_id)) ? await move(deal, 'locked') ?? await get(deal.id) : deal;
    }
    if (deal.status === 'cancelled') {
      return (await escrow.read(deal.contract_id)).balance > 0 ? await refund(deal) : deal;
    }
    const finish = { approving: finishApproval(false), releasing: finishRelease, refunding: finishRefund }[deal.status as string];
    if (!finish) return deal;
    const mine = await takeOver(deal);
    return mine ? await finish(mine) : await get(deal.id);
  };

  /** The funding transaction that can still land, if there is one. */
  const liveFunding = async (deal: Deal): Promise<PreparedRow | null> => {
    const rows: PreparedRow[] = (await must(
      db.from('prepared_txs').select('*').eq('deal_id', deal.id).eq('purpose', 'lock').order('expires_at', { ascending: false }),
    ))!;
    for (const row of rows) if (!await isOver(row)) return row;
    return null;
  };

  const findPrepared = async (deal: Deal, userId: string, purpose: 'lock' | 'approve', hash: string): Promise<PreparedRow> =>
    await must(
      db.from('prepared_txs').select('*')
        .eq('tx_hash', hash).eq('deal_id', deal.id).eq('user_id', userId).eq('purpose', purpose).maybeSingle(),
    ) ?? fail('UNKNOWN_TX');

  /** An error reply when the payer cannot afford it, otherwise null. */
  const tooLittle = async (c: Context<WithProfile>, usdc: number) => {
    const missing = usdc - (await chain.balance(c.get('profile').public_key) ?? 0);
    if (missing <= 0) return null;
    const message = `You need ${(Math.ceil(missing * 100 - 1e-6) / 100).toFixed(2)} USDC more to lock this. Nothing was sent.`;
    return c.json({ code: 'LOW_BALANCE' satisfies ErrorCode, message }, 409);
  };

  app.post('/', async (c) => {
    const body = await readBody<Api['POST /deals']['body']>(c);
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const price = typeof body.price === 'number' ? Math.round(body.price * 100) / 100 : 0;
    const meetBy = typeof body.meetBy === 'string' ? new Date(body.meetBy) : new Date(NaN);
    if (!title || [...title].length > 60 || !(price > 0 && price < 1e12) || !(meetBy.getTime() > Date.now())) fail('BAD_REQUEST');
    if (typeof body.currency !== 'string' || !/^[A-Z]{3}$/.test(body.currency)) return fail('BAD_REQUEST');
    await rate(body.currency); // a price that nobody can lock is refused here
    const seller = c.get('profile');
    for (let tries = 0; tries < 5; tries++) {
      const { data, error } = await db.from('deals').insert({
        code: makeCode(), title, seller_id: seller.id, seller_name: seller.name,
        price_amount: price, price_currency: body.currency, meet_by: meetBy.toISOString(),
      }).select().single();
      if (!error) return c.json({ deal: data as Deal });
      if (error.code !== DUPLICATE) throw new Error(`DATABASE ${error.message}`);
    }
    throw new Error('NO_FREE_CODE');
  });

  app.get('/code/:code', async (c) => {
    const me = c.get('userId');
    const deal: Deal = await must(db.from('deals').select('*').eq('code', c.req.param('code').toUpperCase()).maybeSingle()) ??
      fail('NOT_FOUND');
    const { id, code, title, seller_name, price_amount, price_currency, meet_by, status } = deal;
    const preview: DealPreview = { id, code, title, seller_name, price_amount, price_currency, meet_by, status };
    // Until it is locked, a draft can carry the fields of a payer who did not get through.
    const draft = status === 'draft';
    const part = me === deal.seller_id || (!draft && (me === deal.payer_id || me === deal.collector_id));
    let quote;
    if (!draft && deal.usdc_amount && deal.rate && deal.rate_at) {
      quote = { usdc: deal.usdc_amount, rate: deal.rate, at: Math.floor(Date.parse(deal.rate_at) / 1000) };
    } else {
      const current = await rate(price_currency);
      quote = { usdc: toUsdc(price_amount, current.rate), rate: current.rate, at: current.at };
    }
    return c.json({ preview, deal: part ? deal : null, quote });
  });

  app.post('/:id/lock', async (c) => {
    const me = c.get('profile');
    const body = await readBody<Api['POST /deals/:id/lock']['body']>(c);
    let deal = await get(c.req.param('id'));
    if (me.id === deal.seller_id) fail('NOT_YOURS');
    let mine = false;

    if (deal.status === 'draft') {
      if (typeof body.collector !== 'string' || typeof body.rateAt !== 'number') return fail('BAD_REQUEST');
      const collector: { id: string; name: string } = body.collector === 'me' ? me : await must(
        db.from('profiles').select('id, name').eq('handle', body.collector.trim().replace(/^@/, '')).maybeSingle(),
      ) ?? fail('HANDLE_NOT_FOUND');
      if (collector.id === deal.seller_id) fail('NOT_YOURS');
      const quote = await rate(deal.price_currency);
      if (quote.source !== 'Fixed' && quote.at !== body.rateAt) fail('RATE_CHANGED');
      const usdc = toUsdc(deal.price_amount, quote.rate);
      const refused = await tooLittle(c, usdc);
      if (refused) return refused;

      const moved = await move(deal, 'locking', {
        payer_id: me.id, payer_name: me.name, collector_id: collector.id, collector_name: collector.name,
        usdc_amount: usdc, rate: quote.rate, rate_at: new Date(quote.at * 1000).toISOString(),
      });
      mine = moved?.payer_id === me.id;
      // Another payer wrote last, so the deal is theirs. Their request is waiting to go on.
      if (moved && !mine) await stop(moved, 'DEAL_STATE');
      deal = moved ?? await get(deal.id);
    }
    if (deal.payer_id !== me.id) fail('DEAL_STATE');

    try {
      for (const until = Date.now() + 45_000; Date.now() < until;) {
        if (deal.status === 'locked') return c.json({ deal, funding: null });
        if (deal.status !== 'locking') fail('DEAL_STATE');
        if (deal.contract_id) {
          const live = await liveFunding(deal);
          if (isFull(deal)(await escrow.read(deal.contract_id))) {
            deal = await move(deal, 'locked') ?? await get(deal.id);
            continue;
          }
          if (live && !expired(live)) return c.json({ deal, funding: asPrepared(live) });
          // It expired a moment ago, so it may still show up.
          if (live) {
            await sleep(1000);
            deal = await get(deal.id);
            continue;
          }
        }
        if (!mine) {
          const taken = await takeOver(deal);
          if (!taken) {
            await sleep(1000);
            deal = await get(deal.id);
            continue;
          }
          deal = taken;
          mine = true;
          const refused = await tooLittle(c, deal.usdc_amount!);
          if (refused) {
            await stop(deal, 'LOW_BALANCE');
            return refused;
          }
        }
        if (!deal.contract_id) {
          const [seller, collector] = await Promise.all([publicKey(deal.seller_id), publicKey(deal.collector_id)]);
          const contractId = await escrow.deploy({ id: deal.id, title: deal.title, usdc: deal.usdc_amount!, seller, collector });
          const saved: Deal | null = await must(
            db.from('deals').update({ contract_id: contractId, updated_at: now() })
              .eq('id', deal.id).eq('status', 'locking').is('contract_id', null).select().maybeSingle(),
          );
          deal = saved ?? await get(deal.id);
          if (!saved) continue;
        }
        const funding = await escrow.buildFund(deal.contract_id!, me.public_key, deal.usdc_amount!);
        await must(db.from('prepared_txs').insert({
          user_id: me.id, purpose: 'lock', deal_id: deal.id, tx_hash: funding.txHash, unsigned_xdr: funding.unsignedXdr,
          expires_at: new Date(funding.expiresAt * 1000).toISOString(),
        }));
        deal = await get(deal.id);
        if (deal.status === 'locking') return c.json({ deal, funding });
      }
    } catch (e) {
      if (e instanceof ApiError) throw e;
      log(deal, e);
      if (mine) await stop(deal, 'ESCROW');
      fail('ESCROW');
    }
    return fail('LOCK_IN_FLIGHT');
  });

  app.post('/:id/lock/submit', async (c) => {
    const me = c.get('profile');
    const { signedXdr } = await readBody<Api['POST /deals/:id/lock/submit']['body']>(c);
    const deal = await get(c.req.param('id'));
    if (me.id !== deal.payer_id) fail('NOT_YOURS');
    const tx = readTx(signedXdr);
    const hash = txHash(tx);
    const funding = await findPrepared(deal, me.id, 'lock', hash);
    if (!signedBy(tx, me.public_key)) fail('WRONG_SIGNER');
    if (deal.status !== 'locking') {
      if (deal.lock_tx !== hash) fail('DEAL_STATE');
      return c.json({ deal: deal.status === 'cancelled' ? await resume(deal) : deal });
    }

    // Sending the same transaction again is safe, because it can land only once.
    let sent = false;
    const late = expired(funding);
    if (!late) {
      if (!await patch(deal, { lock_tx: hash, failure: null })) fail('DEAL_STATE');
      funding.used_at = now();
      await must(db.from('prepared_txs').update({ used_at: funding.used_at }).eq('tx_hash', hash));
      try {
        await escrow.sendSigned(signedXdr as string);
        sent = true;
      } catch (e) {
        log(deal, e);
      }
    }
    const over = await isOver(funding);
    const seen = await readAfter(deal, sent, isFull(deal)).catch((e) => log(deal, e));
    if (seen && isFull(deal)(seen)) {
      const current = await move(deal, 'locked') ?? await get(deal.id);
      return c.json({ deal: current.status === 'cancelled' ? await resume(current) : current });
    }
    const code = !seen || !over ? 'TX_UNCLEAR' : late ? 'TX_EXPIRED' : 'TX_FAILED';
    await stop(deal, code);
    return fail(code);
  });

  app.post('/:id/release', async (c) => {
    const me = c.get('profile');
    const { sessionId, signedXdr } = await readBody<Api['POST /deals/:id/release']['body']>(c);
    const deal = await get(c.req.param('id'));
    if (me.id !== deal.collector_id) fail('NOT_YOURS');
    if (typeof sessionId !== 'string') fail('BAD_REQUEST');
    const tx = readTx(signedXdr);
    const hash = txHash(tx);
    if (deal.status !== 'locked') {
      if (deal.approve_tx === hash) return c.json({ deal });
      fail(deal.failure === 'ON_HOLD' ? 'ON_HOLD' : 'DEAL_STATE');
    }

    const touch = await must(db.from('touch_sessions').select('*').eq('id', sessionId).eq('deal_id', deal.id).maybeSingle());
    if (!touch || touch.touched_by !== me.id) fail('TOUCH_INVALID');
    if (touch.status !== 'touched') fail('TOUCH_USED');
    if (Date.parse(touch.touched_at) + TOUCH_MS <= Date.now()) fail('TOUCH_EXPIRED');
    const approval = await findPrepared(deal, me.id, 'approve', hash);
    if (approval.session_id !== sessionId || approval.used_at) fail('UNKNOWN_TX');
    if (expired(approval)) fail('TX_EXPIRED');
    if (!signedBy(tx, me.public_key)) fail('WRONG_SIGNER');

    const first = await must(
      db.from('prepared_txs').update({ used_at: now() }).eq('tx_hash', hash).is('used_at', null).select().maybeSingle(),
    );
    if (!first) return c.json({ deal: await get(deal.id) });
    const current = await move(deal, 'approving', { approve_tx: hash }) ?? await get(deal.id);
    if (current.status !== 'approving' || current.approve_tx !== hash) return c.json({ deal: current });

    let sent = false;
    try {
      await escrow.sendSigned(signedXdr as string);
      sent = true;
    } catch (e) {
      log(current, e);
    }
    const done = await finishApproval(sent)(current);
    if (done.status === 'locked') fail('TX_FAILED');
    return c.json({ deal: done });
  });

  app.post('/:id/refund', async (c) => {
    const me = c.get('userId');
    const deal = await get(c.req.param('id'));
    if (me !== deal.payer_id && me !== deal.seller_id) fail('NOT_YOURS');
    if (deal.status === 'refunding' || deal.status === 'refunded') return c.json({ deal: await resume(deal) });
    if (deal.status !== 'locked') fail(deal.failure === 'ON_HOLD' ? 'ON_HOLD' : 'DEAL_STATE');
    if (me === deal.payer_id && Date.parse(deal.meet_by) > Date.now()) fail('TOO_EARLY');
    return c.json({ deal: await refund(deal) });
  });

  app.post('/:id/resume', async (c) => {
    const deal = await get(c.req.param('id'));
    if (![deal.seller_id, deal.payer_id, deal.collector_id].includes(c.get('userId'))) fail('NOT_YOURS');
    return c.json({ deal: await resume(deal) });
  });

  app.post('/:id/cancel', async (c) => {
    const me = c.get('userId');
    let deal = await get(c.req.param('id'));
    if (me !== deal.seller_id && (me !== deal.payer_id || deal.status === 'draft')) fail('NOT_YOURS');
    if (deal.status === 'cancelled') return c.json({ deal: await resume(deal) });
    if (deal.status === 'locking') {
      if (await liveFunding(deal)) fail('LOCK_IN_FLIGHT');
      if (deal.contract_id) {
        const settled = await resume(deal);
        if (settled.status !== 'locking') return c.json({ deal: settled });
      } else deal = await takeOver(deal) ?? fail('LOCK_IN_FLIGHT'); // the escrow is being made right now
    } else if (deal.status !== 'draft') fail('DEAL_STATE');
    const cancelled = await move(deal, 'cancelled') ?? await get(deal.id);
    return c.json({ deal: cancelled.status === 'cancelled' ? await resume(cancelled) : cancelled });
  });

  return app;
}
