import { Hono } from 'npm:hono@4.13.27';
import type { Deps, SignedIn } from '../app.ts';
import { fail } from '../lib/errors.ts';

export const rates = (deps: Deps) =>
  new Hono<SignedIn>().get('/:currency', async (c) => {
    const currency = c.req.param('currency');
    if (!/^[A-Z]{3}$/.test(currency)) return fail('BAD_REQUEST');
    return c.json(await deps.rate(currency));
  });
