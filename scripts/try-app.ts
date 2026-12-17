// Plays three phones against the running API: a touch payment, a released deal and a refunded deal, on Stellar testnet.
// The seller's "phone" answers the touch with the same HMAC the NFC module computes.
//   supabase start && supabase functions serve      (in another terminal)
//   npx deno run --allow-all --env-file=.env.local scripts/try-app.ts
import assert from 'node:assert/strict';
import { Asset, Keypair, Memo, Operation, TransactionBuilder } from 'npm:@stellar/stellar-sdk@17.5.0';
import type { Api } from '../supabase/functions/api/contract.ts';
import { NETWORK, parseTx, rpc, USDC } from '../supabase/functions/api/lib/stellar.ts';
import { fromHex, toHex } from '../supabase/functions/api/lib/touch.ts';

const BASE = Deno.env.get('EXPO_PUBLIC_SUPABASE_URL')!;
const KEY = Deno.env.get('EXPO_PUBLIC_SUPABASE_KEY')!;
const enc = new TextEncoder();

let last = Date.now();
const step = (text: string) => {
  console.log(`${((Date.now() - last) / 1000).toFixed(1).padStart(5)}s  ${text}`);
  last = Date.now();
};

class Refused extends Error {
  constructor(public code: string, message: string) { super(`${code}: ${message}`); }
}

async function phone(name: string) {
  const auth = await fetch(`${BASE}/auth/v1/signup`, {
    method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: '{}',
  }).then((r) => r.json());
  const pair = Keypair.random();

  async function call<K extends keyof Api>(route: K, params: Record<string, string> = {}, body?: Api[K]['body']): Promise<Api[K]['reply']> {
    const [method, path] = route.split(' ');
    const res = await fetch(`${BASE}/functions/v1/api${path.replace(/:(\w+)/g, (_, p) => params[p])}`, {
      method,
      headers: { apikey: KEY, authorization: `Bearer ${auth.access_token}`, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Refused(data.code, data.message);
    return data;
  }
  const sign = (xdr: string) => {
    const tx = parseTx(xdr);
    tx.sign(pair);
    return tx.toXDR();
  };

  const { nonce } = await call('POST /wallet/start', {}, { publicKey: pair.publicKey() });
  const trust = new TransactionBuilder(await rpc.getAccount(pair.publicKey()), { fee: '100000', networkPassphrase: NETWORK })
    .addOperation(Operation.changeTrust({ asset: USDC })).setTimeout(120).build();
  trust.sign(pair);
  const { profile } = await call('POST /wallet/finish', {}, {
    signature: toHex(new Uint8Array(pair.sign(enc.encode(`Dokil wallet link\n${nonce}`) as never))),
    signedTrustlineXdr: trust.toXDR(),
    name, handle: `${name.toLowerCase()}_${crypto.randomUUID().slice(0, 6)}`, currency: 'PHP',
  });
  return { pair, call, sign, profile, balance: async () => (await call('GET /me')).balance! };
}

const hmac = async (key: string, ...parts: Uint8Array[]) => {
  const k = await crypto.subtle.importKey('raw', fromHex(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', k, new Uint8Array(parts.flatMap((p) => [...p])))));
};
/** What the two phones exchange over NFC. */
async function touch(armed: { sessionId: string; key: string }) {
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const mac = await hmac(armed.key, enc.encode('dokil-touch-v1'), fromHex(armed.sessionId), challenge);
  return { sessionId: armed.sessionId, challenge: toHex(challenge), mac };
}
const refused = (code: string, work: Promise<unknown>) =>
  assert.rejects(work, (e) => e instanceof Refused && e.code === code);

const [ben, ana, cy] = await Promise.all([phone('Ben'), phone('Ana'), phone('Cy')]);
assert.deepEqual(await Promise.all([ben, ana, cy].map((p) => p.balance())), [3, 3, 3]);
step('three wallets with 3 USDC each');

// Touch to send
const armed = await ben.call('POST /touch/arm', {}, { kind: 'pay', amount: 0.5 });
const proof = await touch(armed);
await refused('TOUCH_INVALID', ana.call('POST /touch/verify', {}, { ...proof, mac: 'ab'.repeat(32) }));
const met = await ana.call('POST /touch/verify', {}, proof);
assert(met.kind === 'pay' && met.to.publicKey === ben.pair.publicKey() && met.amount === 0.5);
await refused('TOUCH_USED', cy.call('POST /touch/verify', {}, proof));
const pay = async (amount: string) => {
  const memo = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(proof.sessionId)));
  const tx = new TransactionBuilder(await rpc.getAccount(ana.pair.publicKey()), { fee: '100000', networkPassphrase: NETWORK })
    .addOperation(Operation.payment({ destination: ben.pair.publicKey(), asset: USDC as Asset, amount }))
    .addMemo(Memo.hash(memo as never)).setTimeout(120).build();
  tx.sign(ana.pair);
  return { sessionId: proof.sessionId, signedXdr: tx.toXDR() };
};
await refused('WRONG_AMOUNT', ana.call('POST /payments', {}, await pay('0.4')));
const { payment } = await ana.call('POST /payments', {}, await pay('0.5'));
assert.equal(payment.status, 'success');
assert.deepEqual([await ana.balance(), await ben.balance()], [2.5, 3.5]);
step(`touch payment ${payment.tx_hash}`);

// A deal: Ben sells, Ana pays from far away, Cy collects
async function lockedDeal(title: string, meetBy: Date) {
  const { deal } = await ben.call('POST /deals', {}, { title, price: 60, currency: 'PHP', meetBy: meetBy.toISOString() });
  const { quote } = await ana.call('GET /deals/code/:code', { code: deal.code });
  const { funding } = await ana.call('POST /deals/:id/lock', { id: deal.id }, { collector: cy.profile.handle, rateAt: quote.at });
  const done = await ana.call('POST /deals/:id/lock/submit', { id: deal.id }, { signedXdr: ana.sign(funding!.unsignedXdr) });
  assert.equal(done.deal.status, 'locked');
  step(`"${title}" locked, ${quote.usdc} USDC`);
  return done.deal;
}
const camera = await lockedDeal('Camera', new Date(Date.now() + 3600_000));
await refused('TOO_EARLY', ana.call('POST /deals/:id/refund', { id: camera.id }));
const handOver = await ben.call('POST /touch/arm', {}, { kind: 'release', dealId: camera.id });
assert.equal(handOver.code, undefined);
const dealProof = await touch(handOver);
await refused('NOT_YOURS', ana.call('POST /touch/verify', {}, dealProof));
const approve = await cy.call('POST /touch/verify', {}, dealProof);
assert(approve.kind === 'release');
const benBefore = await ben.balance();
const released = await cy.call('POST /deals/:id/release', { id: camera.id }, {
  sessionId: dealProof.sessionId, signedXdr: cy.sign(approve.approval.unsignedXdr),
});
assert.equal(released.deal.status, 'released');
step(`released ${released.deal.release_tx}, Ben got ${((await ben.balance()) - benBefore).toFixed(7)}`);
await refused('DEAL_STATE', cy.call('POST /touch/verify', {}, dealProof));
await refused('DEAL_STATE', ana.call('POST /deals/:id/refund', { id: camera.id }));

// A deal nobody turns up for
const lens = await lockedDeal('Lens', new Date(Date.now() + 45_000));
await new Promise((r) => setTimeout(r, Math.max(0, Date.parse(lens.meet_by) - Date.now()) + 1000));
const anaBefore = await ana.balance();
const refunded = await ana.call('POST /deals/:id/refund', { id: lens.id });
assert.equal(refunded.deal.status, 'refunded');
step(`refunded ${refunded.deal.refund_tx}, Ana got back ${((await ana.balance()) - anaBefore).toFixed(7)}`);
