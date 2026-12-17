import { Hono } from 'npm:hono@4.13.27';
import { createMiddleware } from 'npm:hono@4.13.27/factory';
import type { Profile, Rate } from './contract.ts';
import { deals } from './features/deals.ts';
import { payments } from './features/payments.ts';
import { rates } from './features/rates.ts';
import { touch } from './features/touch.ts';
import { wallet } from './features/wallet.ts';
import { type Db, must } from './lib/db.ts';
import { fail, onError } from './lib/errors.ts';
import type { escrowApi } from './lib/escrow.ts';
import type { Chain } from './lib/stellar.ts';

/** Everything that reaches outside this function. Tests replace all but the database. */
export type Deps = {
  db: Db;
  chain: Chain;
  escrow: ReturnType<typeof escrowApi>;
  /** Cached for 5 minutes. Throws `RATE_MISSING` or `RATE_OLD`. */
  rate: (currency: string) => Promise<Rate>;
  /** The bytes of `TOUCH_MASTER_KEY`. */
  master: Uint8Array;
  testFunds: { secret: string; amount: string };
};
/** Routes that work before the wallet exists read `c.get('userId')`. */
export type SignedIn = { Variables: { userId: string } };
/** Routes mounted behind the profile check, such as /deals, also read `c.get('profile')`. */
export type WithProfile = { Variables: { userId: string; profile: Profile } };

export function createApp(deps: Deps) {
  const app = new Hono<WithProfile>().basePath('/api');
  app.onError(onError);
  app.notFound(() => fail('NOT_FOUND'));

  app.use(createMiddleware<SignedIn>(async (c, next) => {
    const token = c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return fail('SIGN_IN');
    const { data, error } = await deps.db.auth.getUser(token);
    if (!data.user) {
      if (error && (!error.status || error.status >= 500)) throw new Error(`AUTH ${error.message}`);
      return fail('SIGN_IN');
    }
    c.set('userId', data.user.id);
    await next();
  }));
  app.route('/', wallet(deps));
  app.route('/rates', rates(deps));

  // Everything mounted below needs a finished wallet.
  app.use(createMiddleware<WithProfile>(async (c, next) => {
    const profile = await must(
      deps.db.from('profiles').select('id, handle, name, public_key, currency').eq('id', c.get('userId')).maybeSingle(),
    );
    c.set('profile', profile ?? fail('NO_PROFILE'));
    await next();
  }));
  app.route('/touch', touch(deps));
  app.route('/payments', payments(deps));
  app.route('/deals', deals(deps));
  return app;
}
