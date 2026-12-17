// Creates and funds the server's testnet accounts and writes supabase/functions/.env, which git ignores.
//   npx deno run --allow-all --env-file=.env scripts/setup-keys.ts
// For a hosted project, send the same file up:
//   supabase secrets set --env-file supabase/functions/.env
import { Asset, Keypair, Operation, TransactionBuilder } from 'npm:@stellar/stellar-sdk@17.5.0';
import { NETWORK, rpc, submit, USDC } from '../supabase/functions/api/lib/stellar.ts';
import { toHex } from '../supabase/functions/api/lib/touch.ts';

const FILE = new URL('../supabase/functions/.env', import.meta.url);
const TREASURY_USDC = '2000';

const apiKey = Deno.env.get('TW_API_KEY') ?? Deno.env.get('trustless_work_api_key');
if (!apiKey) throw new Error('Set TW_API_KEY in .env');
if (await Deno.stat(FILE).then(() => true, () => false)) {
  throw new Error('supabase/functions/.env already exists. Open deals depend on its keys, so delete it yourself if you are sure.');
}

const [releaser, resolver, platform, treasury] = Array.from({ length: 4 }, () => Keypair.random());
const all = [treasury, releaser, resolver, platform];
await Promise.all(all.map((k) => rpc.requestAirdrop(k.publicKey())));

const tx = new TransactionBuilder(await rpc.getAccount(treasury.publicKey()), { fee: '100000', networkPassphrase: NETWORK }).setTimeout(120);
for (const k of all) tx.addOperation(Operation.changeTrust({ asset: USDC, source: k.publicKey() }));
tx.addOperation(Operation.pathPaymentStrictReceive({
  sendAsset: Asset.native(), sendMax: '9000', destination: treasury.publicKey(), destAsset: USDC, destAmount: TREASURY_USDC, path: [],
}));
const built = tx.build();
built.sign(...all);
await submit(built);

await Deno.writeTextFile(FILE, [
  `TW_API_KEY=${apiKey}`,
  `TOUCH_MASTER_KEY=${toHex(crypto.getRandomValues(new Uint8Array(32)))}`,
  `RELEASER_SECRET=${releaser.secret()}`,
  `RESOLVER_SECRET=${resolver.secret()}`,
  `PLATFORM_PUBLIC=${platform.publicKey()}`,
  `TREASURY_SECRET=${treasury.secret()}`,
  'TEST_FUNDS_USDC=3',
  '',
].join('\n'), { mode: 0o600 });
console.log(`Wrote supabase/functions/.env. The treasury ${treasury.publicKey()} holds ${TREASURY_USDC} test USDC.`);
