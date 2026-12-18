import { Hono } from 'npm:hono@4.13.27';
import type { Deps, WithProfile } from '../app.ts';
import type { Api, Payment } from '../contract.ts';
import { DUPLICATE, must } from '../lib/db.ts';
import { fail, readBody } from '../lib/errors.ts';
import { checkPayment, parseTx, txHash } from '../lib/stellar.ts';

// The table has no expiry column, so a payment may expire at most this long after it was saved.
const MAX_LIFE_S = 300;

async function finish(deps: Deps, payment: Payment, status: 'success' | 'failed'): Promise<Payment> {
  const row: Payment | null = await must(
    deps.db.from('payments').update({ status }).eq('id', payment.id).eq('status', 'pending').select().maybeSingle(),
  );
  if (row && status === 'success') {
    await must(deps.db.from('touch_sessions').update({ status: 'done' }).eq('id', payment.session_id));
  }
  return row ?? await must(deps.db.from('payments').select().eq('id', payment.id).single());
}

/** Looks a pending payment up by its hash. It stays pending for as long as it could still land. */
export async function settle(deps: Deps, payment: Payment): Promise<Payment> {
  const expiresAt = Date.parse(payment.created_at) / 1000 + MAX_LIFE_S;
  const outcome = await deps.chain.outcome(payment.tx_hash, expiresAt).catch((e: Error) => {
    console.error('outcome', payment.tx_hash, e.message);
    return 'pending' as const;
  });
  return outcome === 'pending' ? payment : finish(deps, payment, outcome);
}

export const payments = (deps: Deps) =>
  new Hono<WithProfile>().post('/', async (c) => {
    const me = c.get('profile');
    const { sessionId, signedXdr } = await readBody<Api['POST /payments']['body']>(c);
    if (typeof sessionId !== 'string' || typeof signedXdr !== 'string') return fail('BAD_REQUEST');
    const tx = (() => {
      try {
        return parseTx(signedXdr);
      } catch {
        return fail('BAD_REQUEST');
      }
    })();
    const hash = txHash(tx);

    const session = await must(
      deps.db.from('touch_sessions').select('id, kind, status, amount, touched_by, owner_id').eq('id', sessionId).maybeSingle(),
    );
    if (!session || session.kind !== 'pay' || session.touched_by !== me.id) return fail('TOUCH_INVALID');
    const to = await must(deps.db.from('profiles').select('id, name, public_key').eq('id', session.owner_id).single());

    const saved = async (): Promise<Payment | null> =>
      await must(deps.db.from('payments').select().eq('session_id', sessionId).maybeSingle());
    let payment = await saved();
    if (!payment) {
      if (session.status !== 'touched') return fail('TOUCH_USED'); // they were told that nothing is coming
      const wrong = await checkPayment(tx, {
        from: me.public_key, to: to.public_key, sessionId, amount: session.amount === null ? null : String(session.amount),
      });
      if (wrong) return fail(wrong);
      const op = tx.operations[0];
      if (op.type !== 'payment') return fail('WRONG_OPERATION');

      const now = Date.now() / 1000;
      const expiresAt = Number(tx.timeBounds?.maxTime ?? 0);
      if (!expiresAt || expiresAt > now + MAX_LIFE_S) return fail('BAD_REQUEST');
      if (expiresAt <= now) return fail('TX_EXPIRED');
      if ((await deps.chain.balance(me.public_key) ?? 0) < Number(op.amount)) return fail('LOW_BALANCE');

      // Saved before it is sent. If the answer is lost, the hash tells us what happened.
      const { data, error } = await deps.db.from('payments').insert({
        session_id: sessionId, from_id: me.id, to_id: to.id, from_name: me.name, to_name: to.name,
        amount: op.amount, tx_hash: hash,
      }).select().single();
      if (error && error.code !== DUPLICATE) throw new Error(`DATABASE ${error.message}`);
      payment = data ?? await saved();
    }
    if (payment?.tx_hash !== hash) return fail('TOUCH_USED');
    if (payment.status !== 'pending') return c.json({ payment });

    // The same signed payment can only land once, so sending it again after a crash is safe.
    const landed = await deps.chain.submit(tx).then(() => true, (e: Error) => {
      console.error('submit', hash, e.message);
      return false;
    });
    return c.json({ payment: landed ? await finish(deps, payment, 'success') : await settle(deps, payment) });
  });
