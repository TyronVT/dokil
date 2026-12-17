// Runs two real escrows on Stellar testnet with throwaway accounts: one is approved and released,
// the other is topped up by a stranger and then refunded. Buys its test USDC with free test XLM.
//   npx deno run --allow-all --env-file=.env scripts/try-escrow.ts
import assert from 'node:assert/strict';
import { Address, Asset, Contract, Keypair, nativeToScVal, Operation, TransactionBuilder } from 'npm:@stellar/stellar-sdk@17.5.0';
import { escrowApi, type Prepared } from '../supabase/functions/api/lib/escrow.ts';
import { NETWORK, parseTx, rpc, submit, USDC, USDC_CONTRACT } from '../supabase/functions/api/lib/stellar.ts';

const apiKey = Deno.env.get('TW_API_KEY') ?? Deno.env.get('trustless_work_api_key');
if (!apiKey) throw new Error('Set TW_API_KEY in .env');

const PRICE = 2;
const people = Array.from({ length: 6 }, () => Keypair.random());
const [releaser, resolver, platform, seller, collector, payer] = people;

let last = Date.now();
const step = (text: string) => {
  console.log(`${((Date.now() - last) / 1000).toFixed(1).padStart(5)}s  ${text}`);
  last = Date.now();
};
const secondsLeft = (p: Prepared) => `${Math.round(p.expiresAt - Date.now() / 1000)}s to sign`;
const balance = async (id: string) =>
  Number((await rpc.queryContract<bigint>(USDC_CONTRACT, 'balance', { id }, NETWORK)).result) / 1e7;
const start = async (source: Keypair) =>
  new TransactionBuilder(await rpc.getAccount(source.publicKey()), { fee: '100000', networkPassphrase: NETWORK }).setTimeout(120);
const signed = (p: Prepared, by: Keypair) => {
  const tx = parseTx(p.unsignedXdr);
  tx.sign(by);
  return tx.toXDR();
};

await Promise.all(people.map((k) => rpc.requestAirdrop(k.publicKey())));
const setup = await start(payer);
// Trustless Work refuses to build an escrow unless the seller and the platform can hold USDC, even when the platform fee is 0.
for (const k of [payer, seller, platform]) setup.addOperation(Operation.changeTrust({ asset: USDC, source: k.publicKey() }));
setup.addOperation(Operation.pathPaymentStrictReceive({
  sendAsset: Asset.native(), sendMax: '1000', destination: payer.publicKey(), destAsset: USDC, destAmount: '10', path: [],
}));
const setupTx = setup.build();
setupTx.sign(payer, seller, platform);
await submit(setupTx);
step('accounts ready, payer holds 10 USDC');

const tw = escrowApi({ apiKey, releaser: releaser.secret(), resolver: resolver.secret(), platform: platform.publicKey() });

async function lock(title: string) {
  const id = await tw.deploy({
    id: crypto.randomUUID(), title, usdc: PRICE, seller: seller.publicKey(), collector: collector.publicKey(),
  });
  step(`deployed ${id}`);
  const fund = await tw.buildFund(id, payer.publicKey(), PRICE);
  const sent = await tw.sendSigned(signed(fund, payer));
  assert.equal(sent.txHash, fund.txHash);
  assert.equal((await tw.read(id)).balance, PRICE);
  step(`funded ${sent.txHash} (${secondsLeft(fund)})`);
  return id;
}

const a = await lock('Release test');
await assert.rejects(tw.release(a), /milestone|completed|approved/i);
step('release without approval refused');
const approval = await tw.buildApprove(a, collector.publicKey());
const { txHash: approveTx } = await tw.sendSigned(signed(approval, collector));
assert.equal((await tw.read(a)).approved, true);
step(`approved ${approveTx} (${secondsLeft(approval)})`);
const paid = await tw.release(a);
const afterRelease = await tw.read(a);
assert.deepEqual([afterRelease.released, afterRelease.balance], [true, 0]);
const got = await balance(seller.publicKey());
step(`released ${paid.txHash}`);
console.log(`        seller got ${got} of ${PRICE}, fee ${((1 - got / PRICE) * 100).toFixed(2)}%`);

const b = await lock('Refund test');
const extra = await rpc.prepareTransaction((await start(seller)).addOperation(new Contract(USDC_CONTRACT).call('transfer',
  new Address(seller.publicKey()).toScVal(), new Address(b).toScVal(), nativeToScVal(100_000n, { type: 'i128' }))).build());
extra.sign(seller);
await submit(parseTx(extra.toXDR()));
const total = (await tw.read(b)).balance;
assert.equal(total, PRICE + 0.01);
step('a stranger added 0.01');
const before = await balance(payer.publicKey());
const refunded = await tw.refund(b, payer.publicKey());
const afterRefund = await tw.read(b);
assert.deepEqual([afterRefund.resolved, afterRefund.balance], [true, 0]);
step(`refunded ${refunded.txHash}`);
console.log(`        payer got ${((await balance(payer.publicKey())) - before).toFixed(7)} of ${total}`);
