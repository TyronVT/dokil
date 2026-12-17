// Tests run against the local Supabase database. The network, the escrow service and the rates are stand-ins.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { Account, Keypair, type Transaction } from 'npm:@stellar/stellar-sdk@17.5.0';
import { createApp, type Deps } from '../app.ts';
import type { ErrorCode, Profile } from '../contract.ts';
import { connect, must } from '../lib/db.ts';
import { txHash } from '../lib/stellar.ts';
import { toHex } from '../lib/touch.ts';

const status = await new Deno.Command('supabase', { args: ['status', '-o', 'env'], stderr: 'null' }).output();
const env = Object.fromEntries(
  new TextDecoder().decode(status.stdout).split('\n').map((l) => l.match(/^(\w+)="?(.*?)"?$/)?.slice(1) ?? []),
);
if (!env.API_URL) throw new Error('Start the local Supabase first: supabase start');
if (new URL(env.API_URL).hostname !== '127.0.0.1') throw new Error('Tests only run against a local Supabase');
export const db = connect(env.API_URL, env.SERVICE_ROLE_KEY);

export const randomHex = (bytes: number) => toHex(crypto.getRandomValues(new Uint8Array(bytes)));

/** A network in memory. `results` decides what `submit` does to a hash, `balances` starts every account at 100. */
export function fakeChain() {
  const sent: Transaction[] = [];
  const outcomes = new Map<string, 'success' | 'failed' | 'pending'>();
  const balances = new Map<string, number | null>();
  const opened: string[] = [];
  /** Set to an error text to make the next submits throw it. The outcome then comes from `outcomes`. */
  const net: { submitError: string | null } = { submitError: null };
  return {
    sent, outcomes, balances, opened, net,
    open: (publicKey: string) => { opened.push(publicKey); return Promise.resolve(); },
    account: (publicKey: string) => Promise.resolve(new Account(publicKey, '1')),
    balance: (publicKey: string) => Promise.resolve(balances.has(publicKey) ? balances.get(publicKey)! : 100),
    submit: (tx: Transaction) => {
      sent.push(tx);
      if (net.submitError) return Promise.reject(new Error(net.submitError));
      outcomes.set(txHash(tx), 'success');
      return Promise.resolve(txHash(tx));
    },
    outcome: (hash: string, expiresAt: number) =>
      Promise.resolve(outcomes.get(hash) ?? (expiresAt + 15 < Date.now() / 1000 ? 'failed' as const : 'pending' as const)),
  };
}

/** The app with stand-ins. An escrow call that the test did not provide throws. */
export function setup(over: { escrow?: Partial<Deps['escrow']>; rate?: Deps['rate'] } = {}) {
  const chain = fakeChain();
  const escrow = new Proxy(over.escrow ?? {}, {
    get: (given, name) => Reflect.get(given, name) ?? (() => Promise.reject(new Error(`ESCROW_TEST no ${String(name)}`))),
  }) as Deps['escrow'];
  const master = crypto.getRandomValues(new Uint8Array(32));
  const treasury = Keypair.random();
  const app = createApp({
    db, chain, escrow, master,
    rate: over.rate ?? ((currency) => Promise.resolve({ currency, rate: 1, at: Math.floor(Date.now() / 1000), source: 'Fixed' })),
    testFunds: { secret: treasury.secret(), amount: '3' },
  });
  /** Calls a route as `token`'s user. The reply is the parsed JSON body. */
  // deno-lint-ignore no-explicit-any
  const call = async (who: { token: string } | null, route: string, body?: unknown): Promise<{ status: number; json: any }> => {
    const [method, path] = route.split(' ');
    const res = await app.request(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${who.token}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  return { app, chain, master, treasury, call };
}
/** The error code of a reply, or null when it succeeded. */
export const codeOf = (r: { status: number; json: { code?: string } }) => (r.status < 400 ? null : r.json.code as ErrorCode);

/** A signed-in install without a wallet. */
export async function makeVisitor() {
  const client = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.session) throw error ?? new Error('No session');
  return { id: data.session.user.id, token: data.session.access_token, pair: Keypair.random() };
}
export type Visitor = Awaited<ReturnType<typeof makeVisitor>>;

/** A signed-in install with a finished wallet. */
export async function makeUser(name: string, currency = 'USD') {
  const visitor = await makeVisitor();
  const profile: Profile = {
    id: visitor.id, name, currency, handle: `t_${randomHex(8)}`, public_key: visitor.pair.publicKey(),
  };
  await must(db.from('profiles').insert({ ...profile, test_funds_at: new Date().toISOString() }));
  return { ...visitor, profile };
}
export type User = Awaited<ReturnType<typeof makeUser>>;
