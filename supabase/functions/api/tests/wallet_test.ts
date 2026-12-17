import assert from 'node:assert/strict';
import { Account, type Keypair, Operation, TransactionBuilder } from 'npm:@stellar/stellar-sdk@17.5.0';
import { must } from '../lib/db.ts';
import { cachedRate } from '../lib/rates.ts';
import { NETWORK, txHash, USDC } from '../lib/stellar.ts';
import { toHex } from '../lib/touch.ts';
import { codeOf, db, makeUser, makeVisitor, randomHex, setup } from './helpers.ts';

function trustline(pair: Keypair) {
  const tx = new TransactionBuilder(new Account(pair.publicKey(), '1'), { fee: '100', networkPassphrase: NETWORK })
    .addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(120).build();
  tx.sign(pair);
  return tx.toXDR();
}
const finishBody = (pair: Keypair, nonce: string, handle = `t_${randomHex(8)}`) => ({
  signature: toHex(pair.sign(new TextEncoder().encode(`Dokil wallet link\n${nonce}`))),
  signedTrustlineXdr: trustline(pair), name: ' Ana ', handle, currency: 'PHP',
});

Deno.test('no session token, or a wrong one, is refused', async () => {
  const { call } = setup();
  for (const route of ['GET /me', 'POST /touch/arm', 'POST /payments', 'GET /deals/code/ABCDEF']) {
    assert.equal(codeOf(await call(null, route, route.startsWith('POST') ? {} : undefined)), 'SIGN_IN', route);
  }
  assert.equal(codeOf(await call({ token: 'nope' }, 'GET /me')), 'SIGN_IN');
});

Deno.test('a wallet can be started and finished again, and gets its test money once', async () => {
  const { call, chain } = setup();
  const ana = await makeVisitor();
  const key = ana.pair.publicKey();
  chain.balances.set(key, null);
  const submit = chain.submit;
  chain.submit = (tx) => {
    if (tx.source === key) chain.balances.set(key, 0);
    return submit(tx);
  };
  assert.deepEqual((await call(ana, 'GET /me')).json, { profile: null, balance: null, pending: [] });
  assert.equal(codeOf(await call(ana, 'POST /touch/arm', { kind: 'pay' })), 'NO_PROFILE');

  await call(ana, 'POST /wallet/start', { publicKey: key });
  const { json: { nonce } } = await call(ana, 'POST /wallet/start', { publicKey: key });
  const body = finishBody(ana.pair, nonce);
  const replies = await Promise.all([1, 2, 3].map(() => call(ana, 'POST /wallet/finish', body)));
  replies.push(await call(ana, 'POST /wallet/finish', body));
  for (const r of replies) {
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual([r.json.profile.name, r.json.profile.handle, r.json.profile.public_key], ['Ana', body.handle, key]);
  }
  assert.equal(chain.sent.filter((tx) => tx.source !== key).length, 1);
});

Deno.test('finishing needs the nonce signed by the same wallet', async () => {
  const { call } = setup();
  const [ana, ben] = await Promise.all([makeVisitor(), makeVisitor()]);
  assert.equal(codeOf(await call(ana, 'POST /wallet/finish', finishBody(ana.pair, 'x'))), 'NONCE_EXPIRED');
  const { json: { nonce } } = await call(ana, 'POST /wallet/start', { publicKey: ana.pair.publicKey() });
  const good = finishBody(ana.pair, nonce);
  assert.equal(codeOf(await call(ana, 'POST /wallet/finish', { ...good, signature: finishBody(ben.pair, nonce).signature })), 'BAD_SIGNATURE');
  assert.equal(codeOf(await call(ana, 'POST /wallet/finish', { ...good, signature: finishBody(ana.pair, 'other').signature })), 'BAD_SIGNATURE');
  await must(db.from('link_challenges').update({ expires_at: new Date(0).toISOString() }).eq('user_id', ana.id));
  assert.equal(codeOf(await call(ana, 'POST /wallet/finish', good)), 'NONCE_EXPIRED');
});

Deno.test('a taken handle or wallet is refused', async () => {
  const { call } = setup();
  const [ben, ana] = await Promise.all([makeUser('Ben'), makeVisitor()]);
  assert.equal(codeOf(await call(ana, 'POST /wallet/start', { publicKey: ben.profile.public_key })), 'WALLET_TAKEN');
  assert.equal((await call(ana, `GET /handles/${ben.profile.handle.toUpperCase()}`)).json.available, false);
  assert.equal((await call(ben, `GET /handles/${ben.profile.handle}`)).json.available, true);
  const { json: { nonce } } = await call(ana, 'POST /wallet/start', { publicKey: ana.pair.publicKey() });
  assert.equal(codeOf(await call(ana, 'POST /wallet/finish', finishBody(ana.pair, nonce, ben.profile.handle))), 'HANDLE_TAKEN');
  assert.equal((await call(ana, 'POST /wallet/finish', finishBody(ana.pair, nonce))).status, 200);
});

Deno.test('test money with a lost answer is sent again only when the first one cannot land', async () => {
  const { call, chain } = setup();
  const ana = await makeUser('Ana');
  const body = finishBody(ana.pair, 'unused');
  const finishWith = async (first: 'success' | 'failed') => {
    await must(db.from('profiles').update({ test_funds_at: null }).eq('id', ana.id));
    const before = chain.sent.length;
    chain.net.submitError = 'STELLAR_NOT_FOUND';
    chain.outcome = () => {
      chain.net.submitError = null;
      return Promise.resolve(first);
    };
    assert.equal((await call(ana, 'POST /wallet/finish', body)).status, 200);
    assert.equal((await call(ana, 'POST /wallet/finish', body)).status, 200);
    return chain.sent.length - before;
  };
  assert.equal(await finishWith('success'), 1);
  assert.equal(await finishWith('failed'), 2);
});

/** Ana has a wallet with nothing in it. `claim` sets how far her test money got. */
async function broke() {
  const { call, chain, treasury } = setup();
  const ana = await makeUser('Ana');
  chain.balances.set(ana.profile.public_key, 0);
  const claim = (minutesAgo: number | null, tx: string | null) => must(db.from('profiles').update({
    test_funds_at: minutesAgo === null ? null : new Date(Date.now() - minutesAgo * 60_000).toISOString(), test_funds_tx: tx,
  }).eq('id', ana.id));
  const row = async () => (await must(db.from('profiles').select('test_funds_at, test_funds_tx').eq('id', ana.id).single()))!;
  const me = async () => assert.equal((await call(ana, 'GET /me')).status, 200);
  return { chain, treasury, claim, row, me };
}

Deno.test('a crashed try of the test money is taken over, a running or paid one is not', async () => {
  const { chain, claim, row, me } = await broke();
  const paysAfter = async (minutesAgo: number, tx: string | null) => {
    await claim(minutesAgo, tx);
    const before = chain.sent.length;
    await me();
    return chain.sent.length - before;
  };
  assert.equal(await paysAfter(4, null), 0, 'still running');
  assert.equal(await paysAfter(4, randomHex(32)), 0, 'still running, with a hash');
  assert.equal(await paysAfter(60, 'paid'), 0, 'from before hashes were kept');
  const hash = randomHex(32);
  for (const outcome of ['success', 'pending'] as const) {
    chain.outcomes.set(hash, outcome);
    assert.equal(await paysAfter(60, hash), 0, outcome);
  }
  chain.outcomes.set(hash, 'failed');
  assert.equal(await paysAfter(6, hash), 1, 'the network says it failed');
  assert.equal(await paysAfter(6, null), 1, 'stopped before it was sent');
  assert.equal((await row()).test_funds_tx, txHash(chain.sent.at(-1)!));
  await me();
  assert.equal(chain.sent.length, 2);
});

Deno.test('test money that could not be sent is sent by a later GET /me, with its hash saved first', async () => {
  const { chain, claim, row, me } = await broke();
  await claim(null, null);
  chain.net.submitError = 'STELLAR_FAILED';
  await me();
  assert.equal(chain.sent.length, 1, 'a payment that failed on the ledger is not repeated at once');
  assert.deepEqual(await row(), { test_funds_at: null, test_funds_tx: null });

  chain.net.submitError = null;
  const submit = chain.submit;
  let saved = null;
  chain.submit = async (tx) => {
    saved = (await row()).test_funds_tx;
    return submit(tx);
  };
  await me();
  assert.equal(saved, txHash(chain.sent[1]));
  await me();
  assert.equal(chain.sent.length, 2);
});

Deno.test('GET /me at the same time pays the test money once', async () => {
  const { chain, claim, me } = await broke();
  for (const minutesAgo of [null, 6]) {
    await claim(minutesAgo, null);
    const before = chain.sent.length;
    await Promise.all([1, 2, 3, 4].map(me));
    assert.equal(chain.sent.length - before, 1);
  }
});

Deno.test('on the server GET /me answers before the test money is sent', async () => {
  const { chain, claim, me } = await broke();
  await claim(null, null);
  const gate = Promise.withResolvers<void>();
  const submit = chain.submit;
  chain.submit = async (tx) => {
    await gate.promise;
    return submit(tx);
  };
  let work: Promise<unknown> | undefined;
  const server = globalThis as { EdgeRuntime?: unknown };
  server.EdgeRuntime = { waitUntil: (p: Promise<unknown>) => (work = p) };
  try {
    await me();
    assert.equal(chain.sent.length, 0);
  } finally {
    delete server.EdgeRuntime;
    gate.resolve();
  }
  await work;
  assert.equal(chain.sent.length, 1);
});

Deno.test('a try that lost its claim sends nothing', async () => {
  const { chain, treasury, claim, me } = await broke();
  await claim(null, null);
  const account = chain.account;
  chain.account = async (key) => {
    if (key === treasury.publicKey()) await claim(0, 'other');
    return account(key);
  };
  await me();
  assert.equal(chain.sent.length, 0);
});

Deno.test('name and currency can be changed', async () => {
  const { call } = setup();
  const ana = await makeUser('Ana');
  assert.equal((await call(ana, 'PATCH /me', { name: 'Anna', currency: 'PHP' })).json.profile.name, 'Anna');
  assert.equal((await call(ana, 'GET /me')).json.profile.currency, 'PHP');
  assert.equal(codeOf(await call(ana, 'PATCH /me', { name: '  ' })), 'BAD_REQUEST');
});

Deno.test('a rate is read once in 5 minutes, and a failed read is not remembered', async () => {
  let reads = 0;
  const at = Math.floor(Date.now() / 1000);
  const rate = cachedRate(() => ++reads === 1 ? Promise.reject(new Error('down')) : Promise.resolve({ rate: 0.0157, at }));
  const { call } = setup({ rate });
  const ana = await makeVisitor();
  assert.equal(codeOf(await call(ana, 'GET /rates/PHP')), 'RATE_MISSING');
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await call(ana, 'GET /rates/PHP')).json, { currency: 'PHP', rate: 0.0157, at, source: 'Reflector' });
  }
  assert.equal(reads, 2);
});
