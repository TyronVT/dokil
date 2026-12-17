import { createApp } from './app.ts';
import { connect } from './lib/db.ts';
import { escrowApi } from './lib/escrow.ts';
import { cachedRate } from './lib/rates.ts';
import { chain } from './lib/stellar.ts';
import { fromHex } from './lib/touch.ts';

function need(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
const master = fromHex(need('TOUCH_MASTER_KEY'));
if (master.length !== 32) throw new Error('TOUCH_MASTER_KEY must be 32 bytes in hex');

const app = createApp({
  db: connect(need('SUPABASE_URL'), need('SUPABASE_SERVICE_ROLE_KEY')),
  chain,
  escrow: escrowApi({
    apiKey: need('TW_API_KEY'), releaser: need('RELEASER_SECRET'), resolver: need('RESOLVER_SECRET'), platform: need('PLATFORM_PUBLIC'),
  }),
  rate: cachedRate(),
  master,
  testFunds: { secret: need('TREASURY_SECRET'), amount: Deno.env.get('TEST_FUNDS_USDC') ?? '3' },
});
Deno.serve(app.fetch);
