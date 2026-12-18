import assert from 'node:assert/strict';
import { Account, Asset, Keypair, Memo, Operation, TransactionBuilder } from 'npm:@stellar/stellar-sdk@17.5.0';
import { must } from '../lib/db.ts';
import { NETWORK, parseTx, txHash, USDC } from '../lib/stellar.ts';
import { codeOf, db, makeUser, randomHex, setup } from './helpers.ts';

/** Ben asks for money, Ana has touched his phone. `pay` signs a payment that is right except for what is passed. */
async function touched(asked?: number) {
  const app = setup();
  const [ben, ana] = await Promise.all([makeUser('Ben'), makeUser('Ana')]);
  const { sessionId, code } = (await app.call(ben, 'POST /touch/arm', { kind: 'pay', amount: asked })).json;
  assert.equal((await app.call(ana, 'POST /touch/verify', { sessionId, code })).status, 200);
  const pay = async (o: { amount?: string; to?: string; memo?: string; by?: Keypair; asset?: Asset; seconds?: number } = {}) => {
    const memo = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(o.memo ?? sessionId)));
    const tx = new TransactionBuilder(new Account(ana.profile.public_key, '1'), {
      fee: '100', networkPassphrase: NETWORK, timebounds: { minTime: 0, maxTime: Math.floor(Date.now() / 1000) + (o.seconds ?? 120) },
    }).addOperation(Operation.payment({
      destination: o.to ?? ben.profile.public_key, asset: o.asset ?? USDC, amount: o.amount ?? String(asked ?? 2),
    })).addMemo(Memo.hash(memo as never)).build();
    tx.sign(o.by ?? ana.pair);
    return { sessionId, signedXdr: tx.toXDR() };
  };
  const rows = () => must(db.from('payments').select().eq('session_id', sessionId));
  return { ...app, ben, ana, sessionId, pay, rows };
}

Deno.test('a payment that differs from the touch is refused and never sent', async () => {
  const { call, chain, ana, ben, pay, rows } = await touched(2);
  const stranger = Keypair.random();
  const cases = {
    WRONG_AMOUNT: await pay({ amount: '3' }),
    WRONG_RECEIVER: await pay({ to: stranger.publicKey() }),
    WRONG_MEMO: await pay({ memo: randomHex(16) }),
    WRONG_SIGNER: await pay({ by: stranger }),
    WRONG_ASSET: await pay({ asset: Asset.native() }),
    TX_EXPIRED: await pay({ seconds: -5 }),
    BAD_REQUEST: await pay({ seconds: 3600 }),
  };
  for (const [code, body] of Object.entries(cases)) assert.equal(codeOf(await call(ana, 'POST /payments', body)), code);
  assert.equal(codeOf(await call(ben, 'POST /payments', await pay())), 'TOUCH_INVALID');
  chain.balances.set(ana.profile.public_key, 1);
  assert.equal(codeOf(await call(ana, 'POST /payments', await pay())), 'LOW_BALANCE');
  assert.deepEqual([chain.sent.length, (await rows())!.length], [0, 0]);
});

Deno.test('a payment needs a touch first', async () => {
  const { call, ben, ana, pay } = await touched();
  const { sessionId } = (await call(ben, 'POST /touch/arm', { kind: 'pay' })).json;
  assert.equal(codeOf(await call(ana, 'POST /payments', { ...await pay({ memo: sessionId }), sessionId })), 'TOUCH_INVALID');
});

Deno.test('sending twice makes one payment', async () => {
  const { call, chain, ana, pay, rows, sessionId } = await touched();
  const body = await pay();
  const replies = await Promise.all([call(ana, 'POST /payments', body), call(ana, 'POST /payments', body)]);
  replies.push(await call(ana, 'POST /payments', body));
  const hash = txHash(parseTx(body.signedXdr));
  for (const r of replies) assert.deepEqual([r.status, r.json.payment.tx_hash, r.json.payment.status], [200, hash, 'success']);
  assert.ok(chain.sent.every((tx) => txHash(tx) === hash));
  assert.equal((await rows())!.length, 1);
  assert.equal(codeOf(await call(ana, 'POST /payments', await pay({ amount: '4' }))), 'TOUCH_USED');
  assert.equal((await must(db.from('touch_sessions').select('status').eq('id', sessionId).single())).status, 'done');
});

Deno.test('an unclear payment stays pending until the network answers', async () => {
  const { call, chain, ana, ben, pay, rows } = await touched();
  chain.net.submitError = 'STELLAR_NOT_FOUND';
  const body = await pay();
  const { payment } = (await call(ana, 'POST /payments', body)).json;
  assert.equal(payment.status, 'pending');
  const me = (await call(ana, 'GET /me')).json;
  assert.deepEqual(me.pending.map((p: { id: string }) => p.id), [payment.id]);

  chain.outcomes.set(payment.tx_hash, 'success');
  assert.deepEqual((await call(ben, 'GET /me')).json.pending, []);
  assert.equal((await rows())![0].status, 'success');
});

Deno.test('a payment the network refused is marked failed, and asks about its own expiry', async () => {
  const { call, chain, ana, pay, rows } = await touched();
  chain.net.submitError = 'STELLAR_FAILED';
  const asked: number[] = [];
  chain.outcome = (_hash, expiresAt) => {
    asked.push(expiresAt);
    return Promise.resolve('failed');
  };
  const body = await pay({ seconds: 250 });
  const expiry = Number(parseTx(body.signedXdr).timeBounds!.maxTime);
  assert.equal((await call(ana, 'POST /payments', body)).json.payment.status, 'failed');
  assert.ok(asked[0] >= expiry, 'never judged before the payment itself has expired');
  assert.equal((await rows())![0].status, 'failed');
});

Deno.test('a declined touch cannot pay, and a paid one cannot be declined', async () => {
  const no = await touched();
  assert.equal((await no.call(no.ana, 'POST /touch/decline', { sessionId: no.sessionId })).json.declined, true);
  assert.equal(codeOf(await no.call(no.ana, 'POST /payments', await no.pay())), 'TOUCH_USED');
  assert.deepEqual([no.chain.sent.length, (await no.rows())!.length], [0, 0]);

  const yes = await touched();
  const body = await yes.pay();
  yes.chain.net.submitError = 'STELLAR_NO_ANSWER'; // saved, and still on its way
  assert.equal((await yes.call(yes.ana, 'POST /payments', body)).json.payment.status, 'pending');
  assert.equal((await yes.call(yes.ana, 'POST /touch/decline', { sessionId: yes.sessionId })).json.declined, false);
  yes.chain.net.submitError = null;
  assert.equal((await yes.call(yes.ana, 'POST /payments', body)).json.payment.status, 'success');
});
