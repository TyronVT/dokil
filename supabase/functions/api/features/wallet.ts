import { Keypair, Operation, StrKey, TransactionBuilder } from 'npm:@stellar/stellar-sdk@17.5.0';
import { Hono } from 'npm:hono@4.13.27';
import type { Deps, SignedIn } from '../app.ts';
import type { Api, Payment, Profile } from '../contract.ts';
import { DUPLICATE, must } from '../lib/db.ts';
import { fail, readBody } from '../lib/errors.ts';
import { NETWORK, parseTx, signedBy, txHash, USDC } from '../lib/stellar.ts';
import { fromHex, toHex } from '../lib/touch.ts';
import { settle } from './payments.ts';

const NONCE_S = 10 * 60;
const HANDLE = /^[a-z0-9_]{3,20}$/;
const PROFILE = 'id, handle, name, public_key, currency';
const SEND_S = 20;
/** Longer than one try of the test money takes. After this, a claim that did not move on has crashed. */
const CLAIM_MS = 5 * 60_000;

function nameOf(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  return name && [...name].length <= 40 ? name : fail('BAD_REQUEST');
}
const currencyOf = (value: unknown): string =>
  typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : fail('BAD_REQUEST');

/** Lets the account hold USDC. Does nothing when it already can. */
async function openBalance(deps: Deps, signedXdr: string, publicKey: string) {
  const { chain } = deps;
  if (await chain.balance(publicKey) !== null) return;
  const tx = parseTx(signedXdr);
  const op = tx.operations[0];
  if (
    tx.operations.length !== 1 || op.type !== 'changeTrust' || (op.source && op.source !== publicKey) ||
    !('code' in op.line) || !USDC.equals(op.line) || !(Number(op.limit) > 0)
  ) return fail('WRONG_OPERATION');
  try {
    await chain.submit(tx);
  } catch (e) {
    // An earlier try may have landed, and then this one is refused.
    if (await chain.balance(publicKey) !== null) return;
    console.error('trustline', (e as Error).message);
    return fail(Number(tx.timeBounds?.maxTime ?? 0) < Date.now() / 1000 ? 'TX_EXPIRED' : 'TX_UNCLEAR');
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Lets the reply go out first. The runtime may stop work that it was not told about. */
async function afterReply(work: Promise<unknown>) {
  const { EdgeRuntime } = globalThis as { EdgeRuntime?: { waitUntil(work: Promise<unknown>): void } };
  if (EdgeRuntime) EdgeRuntime.waitUntil(work); // not returned: it gives the same promise back
  else await work;
}

/**
 * Pays from the treasury. Returns false only when it is certain that nothing was or will be sent.
 * `save` keeps the hash, and answers false when another request has taken over.
 */
async function payTestFunds({ chain, testFunds }: Deps, to: string, save: (hash: string) => Promise<boolean>): Promise<boolean> {
  const treasury = Keypair.fromSecret(testFunds.secret);
  for (let attempt = 1; attempt <= 4; attempt++) {
    let sent: { hash: string; expiresAt: number } | null = null;
    try {
      const tx = new TransactionBuilder(await chain.account(treasury.publicKey()), { fee: '100000', networkPassphrase: NETWORK })
        .addOperation(Operation.payment({ destination: to, asset: USDC, amount: testFunds.amount }))
        .setTimeout(SEND_S).build();
      tx.sign(treasury);
      const hash = txHash(tx);
      if (!await save(hash)) return true;
      sent = { hash, expiresAt: Number(tx.timeBounds!.maxTime) };
      await chain.submit(tx);
      return true;
    } catch (e) {
      const { message } = e as Error;
      console.error('test funds', message);
      if (message === 'STELLAR_FAILED') return false; // it would fail again
      if (sent && message !== 'STELLAR_ERROR' && message !== 'STELLAR_TRY_AGAIN_LATER') {
        // Accepted, then no answer. Another send is only safe once this one cannot land.
        let outcome;
        do {
          outcome = await chain.outcome(sent.hash, sent.expiresAt).catch(() => 'pending' as const);
          if (outcome === 'pending') await sleep(2000);
        } while (outcome === 'pending' && Date.now() / 1000 < sent.expiresAt + 30);
        if (outcome !== 'failed') return true;
      }
    }
    await sleep(1000 + Math.random() * 3000);
  }
  return false;
}

export const wallet = (deps: Deps) => {
  const { db, chain } = deps;

  // Two sends at once would compete for the treasury's next sequence number, so they take turns.
  let turn: Promise<unknown> = Promise.resolve();
  /** Sends the starting money once. Whoever sets `test_funds_at` sends it, and a crashed try is taken over. */
  const sendTestFunds = async ({ id, public_key }: Profile) => {
    const row = await must(db.from('profiles').select('test_funds_at, test_funds_tx').eq('id', id).single());
    let at: string | null = row!.test_funds_at;
    const tx: string | null = row!.test_funds_tx;
    if (at) {
      const since = Date.parse(at);
      if (tx === 'paid' || since + CLAIM_MS > Date.now()) return;
      // The hash was saved after the transaction was built, so it expires by then at the latest.
      if (tx && await chain.outcome(tx, since / 1000 + SEND_S).catch(() => 'pending') !== 'failed') return;
    }
    /** Changes the claim only while it is the one we know. */
    const claim = async (next: string | null, hash: string | null) => {
      const change = db.from('profiles').update({ test_funds_at: next, test_funds_tx: hash }).eq('id', id);
      const won = await must((at ? change.eq('test_funds_at', at) : change.is('test_funds_at', null)).select('id'));
      if (!won?.length) return false;
      at = next;
      return true;
    };
    const now = () => new Date().toISOString();
    // Claimed only when it is our turn, so a long queue does not look like a crash.
    const mine = turn.then(async () => {
      if (!await claim(now(), null)) return;
      if (!await payTestFunds(deps, public_key, (hash) => claim(now(), hash))) await claim(null, null);
    });
    turn = mine.catch(() => {});
    await mine;
  };
  const getProfile = async (userId: string): Promise<Profile | null> =>
    await must(db.from('profiles').select(PROFILE).eq('id', userId).maybeSingle());

  return new Hono<SignedIn>()
    .get('/handles/:handle', async (c) => {
      const handle = c.req.param('handle').toLowerCase();
      if (!HANDLE.test(handle)) return c.json({ available: false });
      const other = await must(db.from('profiles').select('id').eq('handle', handle).neq('id', c.get('userId')).maybeSingle());
      return c.json({ available: !other });
    })
    .post('/wallet/start', async (c) => {
      const userId = c.get('userId');
      const { publicKey } = await readBody<Api['POST /wallet/start']['body']>(c);
      if (typeof publicKey !== 'string' || !StrKey.isValidEd25519PublicKey(publicKey)) return fail('BAD_REQUEST');
      const [mine, owner] = await Promise.all([
        getProfile(userId),
        must(db.from('profiles').select('id').eq('public_key', publicKey).maybeSingle()),
      ]);
      if ((mine && mine.public_key !== publicKey) || (owner && owner.id !== userId)) return fail('WALLET_TAKEN');
      await chain.open(publicKey);
      const nonce = toHex(crypto.getRandomValues(new Uint8Array(32)));
      await must(db.from('link_challenges').upsert({
        user_id: userId, nonce, expires_at: new Date(Date.now() + NONCE_S * 1000).toISOString(),
      }));
      return c.json({ nonce });
    })
    .post('/wallet/finish', async (c) => {
      const userId = c.get('userId');
      const body = await readBody<Api['POST /wallet/finish']['body']>(c);
      const { signature, signedTrustlineXdr } = body;
      const name = nameOf(body.name);
      const currency = currencyOf(body.currency);
      const handle = typeof body.handle === 'string' ? body.handle.toLowerCase() : '';
      if (
        !HANDLE.test(handle) || typeof signedTrustlineXdr !== 'string' ||
        typeof signature !== 'string' || !/^[0-9a-f]{128}$/.test(signature)
      ) return fail('BAD_REQUEST');

      const publicKey = (() => {
        try {
          const tx = parseTx(signedTrustlineXdr);
          return signedBy(tx, tx.source) ? tx.source : null;
        } catch {
          return fail('BAD_REQUEST');
        }
      })() ?? fail('WRONG_SIGNER');

      let profile = await getProfile(userId);
      if (!profile) {
        const challenge = await must(db.from('link_challenges').select().eq('user_id', userId).maybeSingle());
        if (!challenge || Date.parse(challenge.expires_at) < Date.now()) return fail('NONCE_EXPIRED');
        const text = new TextEncoder().encode(`Dokil wallet link\n${challenge.nonce}`);
        if (!Keypair.fromPublicKey(publicKey).verify(text, fromHex(signature))) return fail('BAD_SIGNATURE');
      } else if (profile.public_key !== publicKey) return fail('WALLET_TAKEN');

      await openBalance(deps, signedTrustlineXdr, publicKey);
      if (!profile) {
        const { data, error } = await db.from('profiles')
          .insert({ id: userId, handle, name, currency, public_key: publicKey }).select(PROFILE).single();
        if (error && error.code !== DUPLICATE) throw new Error(`DATABASE ${error.message}`);
        // No row means a repeated request was faster, or someone else has the handle or the key.
        profile = data ?? await getProfile(userId) ??
          fail(error?.message.includes('public_key') ? 'WALLET_TAKEN' : 'HANDLE_TAKEN');
      }
      await sendTestFunds(profile);
      return c.json({ profile });
    })
    .get('/me', async (c) => {
      const userId = c.get('userId');
      const profile = await getProfile(userId);
      if (!profile) return c.json({ profile: null, balance: null, pending: [] });
      const open: Payment[] = await must(
        db.from('payments').select().eq('status', 'pending').or(`from_id.eq.${userId},to_id.eq.${userId}`),
      ) ?? [];
      const settled = await Promise.all(open.map((p) => settle(deps, p)));
      const balance = await chain.balance(profile.public_key).catch((e: Error) => {
        console.error('balance', e.message);
        return null; // the app keeps showing the last one it knows
      });
      // The test money may never have arrived.
      if (balance === 0) await afterReply(sendTestFunds(profile).catch((e: Error) => console.error('test funds', e.message)));
      return c.json({ profile, balance, pending: settled.filter((p) => p.status === 'pending') });
    })
    .patch('/me', async (c) => {
      const body = await readBody<Api['PATCH /me']['body']>(c);
      const change = {
        ...(body.name !== undefined && { name: nameOf(body.name) }),
        ...(body.currency !== undefined && { currency: currencyOf(body.currency) }),
      };
      if (!Object.keys(change).length) return fail('BAD_REQUEST');
      const profile = await must(db.from('profiles').update(change).eq('id', c.get('userId')).select(PROFILE).maybeSingle());
      return c.json({ profile: profile ?? fail('NO_PROFILE') });
    });
};
