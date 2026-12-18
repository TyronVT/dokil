import { Hono } from 'npm:hono@4.13.27';
import type { Deps, WithProfile } from '../app.ts';
import type { Api, Deal, Prepared } from '../contract.ts';
import { must } from '../lib/db.ts';
import { fail, readBody } from '../lib/errors.ts';
import { qrCode, sessionKey, toHex, verifyTouch } from '../lib/touch.ts';

const SESSION_S = 120;
const REPEAT_S = 5 * 60;
/** An approval with less time left than this is replaced, so there is time for the fingerprint. */
const MIN_LEFT_S = 30;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function approval(deps: Deps, deal: Deal, sessionId: string, collector: { id: string; public_key: string }): Promise<Prepared> {
  const [kept] = await must(
    deps.db.from('prepared_txs').select('unsigned_xdr, tx_hash, expires_at')
      .match({ purpose: 'approve', session_id: sessionId, user_id: collector.id }).is('used_at', null)
      .gt('expires_at', new Date(Date.now() + MIN_LEFT_S * 1000).toISOString())
      .order('expires_at', { ascending: false }).limit(1),
  ) ?? [];
  if (kept) return { unsignedXdr: kept.unsigned_xdr, txHash: kept.tx_hash, expiresAt: Date.parse(kept.expires_at) / 1000 };
  if (!deal.contract_id) return fail('DEAL_STATE');
  const built = await deps.escrow.buildApprove(deal.contract_id, collector.public_key);
  // Two requests in the same second can be handed the same transaction.
  await must(deps.db.from('prepared_txs').upsert({
    user_id: collector.id, purpose: 'approve', deal_id: deal.id, session_id: sessionId,
    tx_hash: built.txHash, unsigned_xdr: built.unsignedXdr, expires_at: new Date(built.expiresAt * 1000).toISOString(),
  }, { onConflict: 'tx_hash', ignoreDuplicates: true }));
  return built;
}

export const touch = (deps: Deps) => {
  const getDeal = async (id: string): Promise<Deal> =>
    await must(deps.db.from('deals').select().eq('id', id).maybeSingle()) ?? fail('NOT_FOUND');

  return new Hono<WithProfile>()
    .post('/arm', async (c) => {
      const me = c.get('profile');
      const { kind, amount, dealId } = await readBody<Api['POST /touch/arm']['body']>(c);
      const row: { kind: string; amount?: string; deal_id?: string } = { kind: String(kind) };
      if (kind === 'pay') {
        if (amount !== undefined) {
          if (typeof amount !== 'number' || !(amount >= 1e-7 && amount < 1e9)) return fail('BAD_REQUEST');
          row.amount = amount.toFixed(7);
        }
      } else if (kind === 'release') {
        if (typeof dealId !== 'string' || !UUID.test(dealId)) return fail('BAD_REQUEST');
        const deal = await getDeal(dealId);
        if (deal.seller_id !== me.id) return fail('NOT_YOURS');
        if (deal.status !== 'locked') return fail('DEAL_STATE');
        row.deal_id = deal.id;
      } else return fail('BAD_REQUEST');

      const sessionId = toHex(crypto.getRandomValues(new Uint8Array(16)));
      const expiresAt = Math.floor(Date.now() / 1000) + SESSION_S;
      await must(deps.db.from('touch_sessions').insert({
        ...row, id: sessionId, owner_id: me.id, expires_at: new Date(expiresAt * 1000).toISOString(),
      }));
      return c.json({
        sessionId, expiresAt, key: toHex(await sessionKey(deps.master, sessionId)),
        ...(kind === 'pay' && { code: await qrCode(deps.master, sessionId) }),
      });
    })
    .post('/verify', async (c) => {
      const me = c.get('profile');
      const { sessionId, challenge, mac, code } = await readBody<{ sessionId: string; challenge: string; mac: string; code: string }>(c);
      if (typeof sessionId !== 'string' || !/^[0-9a-f]{32}$/.test(sessionId)) return fail('TOUCH_INVALID');
      const byCode = code !== undefined;
      const genuine = byCode
        ? code === await qrCode(deps.master, sessionId)
        : typeof challenge === 'string' && typeof mac === 'string' && await verifyTouch(deps.master, { sessionId, challenge, mac });
      if (!genuine) return fail('TOUCH_INVALID');

      const session = await must(deps.db.from('touch_sessions').select().eq('id', sessionId).maybeSingle());
      if (!session || session.owner_id === me.id) return fail('TOUCH_INVALID');
      // A photo of a QR code could be forwarded, so it never releases a deal.
      if (byCode && session.kind !== 'pay') return fail('TOUCH_INVALID');
      const deal = session.kind === 'release' ? await getDeal(session.deal_id) : null;
      if (deal && deal.collector_id !== me.id) return fail('NOT_YOURS');
      if (deal && deal.status !== 'locked') return fail('DEAL_STATE');

      // Claimed last, so the wrong person cannot use the session up.
      const claimed = await must(deps.db.rpc('claim_touch', { p_session: sessionId, p_user: me.id }));
      if (!claimed.length) {
        const now = await must(deps.db.from('touch_sessions').select().eq('id', sessionId).single());
        if (now.status === 'armed') return fail('TOUCH_EXPIRED');
        if (now.touched_by !== me.id || now.status !== 'touched') return fail('TOUCH_USED');
        if (Date.parse(now.touched_at) < Date.now() - REPEAT_S * 1000) return fail('TOUCH_EXPIRED');
      }

      if (deal) return c.json({ kind: 'release', sessionId, deal, approval: await approval(deps, deal, sessionId, me) });
      const to = await must(deps.db.from('profiles').select('name, public_key').eq('id', session.owner_id).single());
      return c.json({ kind: 'pay', sessionId, to: { name: to.name, publicKey: to.public_key }, amount: session.amount });
    })
    .post('/decline', async (c) => {
      const { sessionId } = await readBody<Api['POST /touch/decline']['body']>(c);
      if (typeof sessionId !== 'string') return fail('BAD_REQUEST');
      const payment = await must(deps.db.from('payments').select('id').eq('session_id', sessionId).maybeSingle());
      if (payment) return c.json({ declined: false }); // too late, the money may be on its way
      // The receiver's phone sees this change live. The session is used up, so the next touch needs a new one.
      const rows = await must(
        deps.db.from('touch_sessions').update({ status: 'expired' })
          .match({ id: sessionId, touched_by: c.get('profile').id, status: 'touched' }).select('id'),
      );
      return c.json({ declined: !!rows?.length });
    });
};
