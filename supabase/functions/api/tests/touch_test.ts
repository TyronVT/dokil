import assert from 'node:assert/strict';
import { must } from '../lib/db.ts';
import { fromHex, qrCode, toHex } from '../lib/touch.ts';
import { codeOf, db, makeUser, randomHex, setup, type User } from './helpers.ts';

/** What the receiver's phone answers: HMAC over the label, the session id and the challenge. */
async function tap(armed: { sessionId: string; key: string }) {
  const challenge = randomHex(32);
  const key = await crypto.subtle.importKey('raw', fromHex(armed.key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const data = new Uint8Array([...new TextEncoder().encode('dokil-touch-v1'), ...fromHex(armed.sessionId), ...fromHex(challenge)]);
  return { sessionId: armed.sessionId, challenge, mac: toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, data))) };
}
const expire = (id: string) => must(db.from('touch_sessions').update({ expires_at: new Date(0).toISOString() }).eq('id', id));
const lockedDeal = async (seller: User, collector: User): Promise<string> =>
  (await must(db.from('deals').insert({
    code: randomHex(6), title: 'Camera', seller_id: seller.id, payer_id: collector.id, collector_id: collector.id,
    seller_name: seller.profile.name, price_amount: 5, price_currency: 'USD', usdc_amount: 5,
    meet_by: new Date(Date.now() + 3600_000).toISOString(), status: 'locked', contract_id: 'CTEST',
  }).select('id').single())).id;

Deno.test('direct payment: forged, repeated, reused and expired touches', async () => {
  const { call } = setup();
  const [ben, ana, eve] = await Promise.all([makeUser('Ben'), makeUser('Ana'), makeUser('Eve')]);
  const armed = (await call(ben, 'POST /touch/arm', { kind: 'pay', amount: 1.5 })).json;
  const proof = await tap(armed);

  assert.equal(codeOf(await call(ana, 'POST /touch/verify', { ...proof, mac: randomHex(32) })), 'TOUCH_INVALID');
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', { ...proof, challenge: randomHex(32) })), 'TOUCH_INVALID');
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', { sessionId: armed.sessionId })), 'TOUCH_INVALID');
  assert.equal(codeOf(await call(ben, 'POST /touch/verify', proof)), 'TOUCH_INVALID');

  const first = await call(ana, 'POST /touch/verify', proof);
  assert.deepEqual(first.json, {
    kind: 'pay', sessionId: armed.sessionId, to: { name: 'Ben', publicKey: ben.profile.public_key }, amount: 1.5,
  });
  assert.deepEqual((await call(ana, 'POST /touch/verify', proof)).json, first.json);
  assert.equal(codeOf(await call(eve, 'POST /touch/verify', proof)), 'TOUCH_USED');
  const row = await must(db.from('touch_sessions').select().eq('id', armed.sessionId).single());
  assert.deepEqual([row.status, row.touched_name], ['touched', 'Ana']);

  await must(db.from('touch_sessions').update({ touched_at: new Date(Date.now() - 301_000).toISOString() }).eq('id', armed.sessionId));
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', proof)), 'TOUCH_EXPIRED');

  const old = (await call(ben, 'POST /touch/arm', { kind: 'pay' })).json;
  await expire(old.sessionId);
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', await tap(old))), 'TOUCH_EXPIRED');
});

Deno.test('two people racing for one touch: one wins', async () => {
  const { call } = setup();
  const [ben, ana, eve] = await Promise.all([makeUser('Ben'), makeUser('Ana'), makeUser('Eve')]);
  const proof = await tap((await call(ben, 'POST /touch/arm', { kind: 'pay' })).json);
  const codes = (await Promise.all([ana, eve].map((u) => call(u, 'POST /touch/verify', proof)))).map(codeOf);
  assert.deepEqual(codes.sort(), ['TOUCH_USED', null].sort());
});

Deno.test('a QR code works for a direct payment only', async () => {
  const { call, master } = setup();
  const [ben, ana] = await Promise.all([makeUser('Ben'), makeUser('Ana')]);
  const { sessionId, code } = (await call(ben, 'POST /touch/arm', { kind: 'pay' })).json;
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', { sessionId, code: randomHex(12) })), 'TOUCH_INVALID');
  assert.equal((await call(ana, 'POST /touch/verify', { sessionId, code })).json.amount, null);

  const old = (await call(ben, 'POST /touch/arm', { kind: 'pay' })).json;
  await expire(old.sessionId);
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', { sessionId: old.sessionId, code: old.code })), 'TOUCH_EXPIRED');

  const release = (await call(ben, 'POST /touch/arm', { kind: 'release', dealId: await lockedDeal(ben, ana) })).json;
  assert.equal(release.code, undefined);
  const forwarded = { sessionId: release.sessionId, code: await qrCode(master, release.sessionId) };
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', forwarded)), 'TOUCH_INVALID');
});

Deno.test('release: only the collector, and an unexpired approval is reused', async () => {
  let built = 0;
  let life = 90;
  const { call } = setup({
    escrow: {
      buildApprove: (contractId, collector) => {
        assert.deepEqual([contractId, collector], ['CTEST', ana.profile.public_key]);
        return Promise.resolve({ unsignedXdr: `xdr${++built}`, txHash: randomHex(32), expiresAt: Math.floor(Date.now() / 1000) + life });
      },
    },
  });
  const [ben, ana, eve] = await Promise.all([makeUser('Ben'), makeUser('Ana'), makeUser('Eve')]);
  const dealId = await lockedDeal(ben, ana);
  assert.equal(codeOf(await call(ana, 'POST /touch/arm', { kind: 'release', dealId })), 'NOT_YOURS');
  const armed = (await call(ben, 'POST /touch/arm', { kind: 'release', dealId })).json;
  const proof = await tap(armed);

  assert.equal(codeOf(await call(eve, 'POST /touch/verify', proof)), 'NOT_YOURS');
  assert.equal((await must(db.from('touch_sessions').select('status').eq('id', armed.sessionId).single())).status, 'armed');

  life = 10; // too short to sign, so the next request builds another
  assert.equal((await call(ana, 'POST /touch/verify', proof)).json.approval.unsignedXdr, 'xdr1');
  life = 90;
  const fresh = (await call(ana, 'POST /touch/verify', proof)).json;
  assert.deepEqual([fresh.kind, fresh.deal.id, fresh.approval.unsignedXdr], ['release', dealId, 'xdr2']);
  assert.deepEqual((await call(ana, 'POST /touch/verify', proof)).json.approval, fresh.approval);
  assert.equal(built, 2);

  await must(db.from('deals').update({ status: 'refunding' }).eq('id', dealId));
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', proof)), 'DEAL_STATE');
  assert.equal(codeOf(await call(ben, 'POST /touch/arm', { kind: 'release', dealId })), 'DEAL_STATE');
});

Deno.test('arming refuses a bad amount', async () => {
  const { call } = setup();
  const ben = await makeUser('Ben');
  for (const amount of [0, -1, 1e-9, '5', null]) {
    assert.equal(codeOf(await call(ben, 'POST /touch/arm', { kind: 'pay', amount })), 'BAD_REQUEST', String(amount));
  }
  assert.equal(codeOf(await call(ben, 'POST /touch/arm', { kind: 'gift' })), 'BAD_REQUEST');
});

Deno.test('declining: only by the person who touched, and it uses the touch up', async () => {
  const { call } = setup();
  const [ben, ana, eve] = await Promise.all([makeUser('Ben'), makeUser('Ana'), makeUser('Eve')]);
  const { sessionId, code } = (await call(ben, 'POST /touch/arm', { kind: 'pay' })).json;
  const no = async (who: User) => (await call(who, 'POST /touch/decline', { sessionId })).json.declined;
  assert.equal(await no(ana), false); // not touched yet
  await call(ana, 'POST /touch/verify', { sessionId, code });
  assert.deepEqual([await no(eve), await no(ben), await no(ana), await no(ana)], [false, false, true, false]);
  const row = await must(db.from('touch_sessions').select().eq('id', sessionId).single());
  assert.deepEqual([row.status, row.touched_name], ['expired', 'Ana']);
  assert.equal(codeOf(await call(ana, 'POST /touch/verify', { sessionId, code })), 'TOUCH_USED');
  assert.equal(codeOf(await call(ana, 'POST /touch/decline', {})), 'BAD_REQUEST');
});
