import assert from 'node:assert/strict';
import { Account, Keypair, Operation, TransactionBuilder } from 'npm:@stellar/stellar-sdk@17.5.0';
import type { Deal, Prepared } from '../contract.ts';
import { must } from '../lib/db.ts';
import { NETWORK, parseTx, txHash } from '../lib/stellar.ts';
import { fromHex, toHex } from '../lib/touch.ts';
import { codeOf, db, makeUser, randomHex, setup, type User } from './helpers.ts';

type Action = 'deploy' | 'fund' | 'approve' | 'release' | 'dispute' | 'resolve';
type Contract = {
  usdc: number; seller: string; collector: string; balance: number;
  approved: boolean; disputed: boolean; released: boolean; resolved: boolean; paid: [string, number][];
};

/** Behaves like the escrow contract. `faults` breaks the next call of that kind before or after it lands. */
function fakeEscrow() {
  const contracts = new Map<string, Contract>();
  const built = new Map<string, { action: Action; id: string; by: string; run: (k: Contract) => void }>();
  const faults = new Map<Action, 'before' | 'after'>();
  const hooks = new Map<Action, () => Promise<unknown>>();
  const outcomes = { map: new Map<string, 'success' | 'failed' | 'pending'>() };
  const counts: Partial<Record<Action, number>> = {};
  let seq = 0;
  const releaser = Keypair.random();

  const prepare = (action: Action, id: string, by: string, run: (k: Contract) => void): Prepared => {
    const tx = new TransactionBuilder(new Account(by, String(++seq)), { fee: '100', networkPassphrase: NETWORK })
      .addOperation(Operation.manageData({ name: action, value: randomHex(8) })).setTimeout(100).build();
    built.set(txHash(tx), { action, id, by, run });
    return { unsignedXdr: tx.toXDR(), txHash: txHash(tx), expiresAt: Number(tx.timeBounds!.maxTime) };
  };
  const land = async (hash: string) => {
    const { action, id, run } = built.get(hash)!;
    await hooks.get(action)?.();
    const fault = faults.get(action);
    faults.delete(action);
    if (fault === 'before') throw new Error('ESCROW_500 "lost before"');
    if (outcomes.map.get(hash) === 'success') throw new Error('ESCROW_400 "duplicate"');
    try {
      run(contracts.get(id)!);
    } catch (e) {
      outcomes.map.set(hash, 'failed');
      throw e;
    }
    counts[action] = (counts[action] ?? 0) + 1;
    outcomes.map.set(hash, 'success');
    if (fault === 'after') throw new Error('ESCROW_500 "lost after"');
    return { txHash: hash };
  };
  const refuse = (when: boolean, why: string) => {
    if (when) throw new Error(`ESCROW_400 "${why}"`);
  };
  const closed = (k: Contract) => k.disputed || k.released || k.resolved;

  return {
    contracts, faults, hooks, outcomes, counts, land,
    api: {
      read: (id: string) => {
        const { approved, disputed, released, resolved, balance } = contracts.get(id)!;
        return Promise.resolve({ approved, disputed, released, resolved, balance });
      },
      deploy: async (d: { usdc: number; seller: string; collector: string }) => {
        const fault = faults.get('deploy');
        faults.delete('deploy');
        await hooks.get('deploy')?.();
        if (fault === 'before') throw new Error('ESCROW_500 "deploy"');
        const id = `C${randomHex(12)}`;
        contracts.set(id, {
          usdc: d.usdc, seller: d.seller, collector: d.collector, balance: 0,
          approved: false, disputed: false, released: false, resolved: false, paid: [],
        });
        counts.deploy = (counts.deploy ?? 0) + 1;
        if (fault === 'after') throw new Error('ESCROW_500 "deploy answer"');
        return id;
      },
      buildFund: (id: string, payer: string, usdc: number) =>
        Promise.resolve(prepare('fund', id, payer, (k) => { k.balance += usdc; })),
      buildApprove: (id: string, collector: string) =>
        Promise.resolve(prepare('approve', id, collector, (k) => {
          refuse(collector !== k.collector || k.approved || closed(k), 'approve');
          k.approved = true;
        })),
      sendSigned: (signedXdr: string) => {
        const tx = parseTx(signedXdr);
        const hash = txHash(tx);
        assert(Keypair.fromPublicKey(built.get(hash)!.by).verify(tx.hash(), tx.signatures[0].signature));
        return land(hash);
      },
      release: async (id: string, save?: (hash: string) => Promise<unknown>) => {
        refuse(!contracts.get(id)!.approved, 'milestone not approved');
        const p = prepare('release', id, releaser.publicKey(), (k) => {
          refuse(!k.approved || closed(k) || k.balance < k.usdc, 'release');
          k.released = true;
          k.balance -= k.usdc;
          k.paid.push([k.seller, k.usdc]);
        });
        await save?.(p.txHash);
        return land(p.txHash);
      },
      refund: async (id: string, payer: string, save?: (hash: string) => Promise<unknown>) => {
        if (!contracts.get(id)!.disputed) {
          await land(prepare('dispute', id, releaser.publicKey(), (k) => {
            refuse(closed(k), 'dispute');
            k.disputed = true;
          }).txHash);
        }
        const amount = contracts.get(id)!.balance;
        const p = prepare('resolve', id, releaser.publicKey(), (k) => {
          refuse(!k.disputed || k.resolved || k.balance !== amount, 'resolve');
          k.resolved = true;
          k.balance = 0;
          k.paid.push([payer, amount]);
        });
        await save?.(p.txHash);
        return land(p.txHash);
      },
    },
  };
}

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const sign = (p: Prepared, who: User) => {
  const tx = parseTx(p.unsignedXdr);
  tx.sign(who.pair);
  return tx.toXDR();
};

async function world(over: Parameters<typeof setup>[0] = {}) {
  const tw = fakeEscrow();
  const s = setup({ escrow: tw.api, ...over });
  tw.outcomes.map = s.chain.outcomes;
  const [seller, payer, collector] = await Promise.all([makeUser('Ben'), makeUser('Ana'), makeUser('Cy')]);
  const ok = async (who: User, route: string, body?: unknown) => {
    const r = await s.call(who, route, body);
    assert.equal(r.status, 200, `${route} ${JSON.stringify(r.json)}`);
    return r.json;
  };
  const refused = async (who: User, route: string, body?: unknown) => codeOf(await s.call(who, route, body));
  const row = async (id: string): Promise<Deal> => (await must(db.from('deals').select('*').eq('id', id).single()))!;
  const set = (id: string, fields: Record<string, unknown>) => must(db.from('deals').update(fields).eq('id', id));
  const create = async (): Promise<Deal> =>
    (await ok(seller, 'POST /deals', { title: 'Bike lamp', price: 2, currency: 'USD', meetBy: inHours(24) })).deal;
  const lock = async (deal: Deal, who = payer): Promise<{ deal: Deal; funding: Prepared }> =>
    await ok(who, `POST /deals/${deal.id}/lock`, { collector: collector.profile.handle, rateAt: 0 });
  const locked = async () => {
    const { deal, funding } = await lock(await create());
    const done: Deal = (await ok(payer, `POST /deals/${deal.id}/lock/submit`, { signedXdr: sign(funding, payer) })).deal;
    assert.equal(done.status, 'locked');
    return { deal: done, contract: tw.contracts.get(done.contract_id!)! };
  };
  /** A touch claimed by the collector, with its approval, exactly as /touch/verify leaves them. */
  const touched = async (deal: Deal, over: Record<string, unknown> = {}, by = collector) => {
    const sessionId = randomHex(16);
    await must(db.from('touch_sessions').insert({
      id: sessionId, owner_id: seller.id, kind: 'release', deal_id: deal.id, status: 'touched', touched_by: by.id,
      touched_at: new Date().toISOString(), expires_at: inHours(1), ...over,
    }));
    const approval = await tw.api.buildApprove(deal.contract_id!, by.profile.public_key);
    await must(db.from('prepared_txs').insert({
      user_id: by.id, purpose: 'approve', deal_id: deal.id, session_id: sessionId, tx_hash: approval.txHash,
      unsigned_xdr: approval.unsignedXdr, expires_at: new Date(approval.expiresAt * 1000).toISOString(),
    }));
    return { approval, body: { sessionId, signedXdr: sign(approval, by) } };
  };
  const expire = (deal: Deal, secondsAgo = 60) =>
    must(db.from('prepared_txs').update({ expires_at: new Date(Date.now() - secondsAgo * 1000).toISOString() }).eq('deal_id', deal.id));
  return { ...s, tw, seller, payer, collector, ok, refused, row, set, create, lock, locked, touched, expire };
}

const test = (name: string, fn: () => Promise<void>) => Deno.test({ name: `deals: ${name}`, fn, sanitizeOps: false, sanitizeResources: false });

test('create checks its input and gives a code without look-alikes', async () => {
  const w = await world();
  const good = { title: 'Lamp', price: 2, currency: 'USD', meetBy: inHours(1) };
  for (const bad of [{ title: ' ' }, { title: 'x'.repeat(61) }, { price: 0 }, { price: 0.001 }, { price: '2' }, { currency: 'usd' }, { meetBy: inHours(-1) }, { meetBy: 'soon' }]) {
    assert.equal(await w.refused(w.seller, 'POST /deals', { ...good, ...bad }), 'BAD_REQUEST', JSON.stringify(bad));
  }
  const { deal } = await w.ok(w.seller, 'POST /deals', good);
  assert.match(deal.code, /^[2-9A-HJKMNP-Z]{6}$/);
  assert.deepEqual([deal.status, deal.price_amount, deal.seller_name], ['draft', 2, 'Ben']);
});

test('a code that is taken is drawn again', async () => {
  const w = await world();
  const real = crypto.getRandomValues;
  const fixed = real.call(crypto, new Uint8Array(6)) as Uint8Array;
  let sixes = 0;
  // The second deal draws the same six bytes as the first one once, then real ones.
  // deno-lint-ignore no-explicit-any
  crypto.getRandomValues = ((a: any) => a.length === 6 && ++sixes <= 2 ? (a.set(fixed), a) : real.call(crypto, a)) as typeof real;
  try {
    const [a, b] = [await w.create(), await w.create()];
    assert.notEqual(a.code, b.code);
    assert.equal(sixes, 3);
  } finally {
    crypto.getRandomValues = real;
  }
});

test('preview shows the quote, and the row only to people on the deal', async () => {
  const w = await world();
  const deal = await w.create();
  const seen = await w.ok(w.payer, `GET /deals/code/${deal.code.toLowerCase()}`);
  assert.deepEqual([seen.deal, seen.quote.usdc, seen.preview.seller_name], [null, 2, 'Ben']);
  assert.equal(seen.preview.seller_id, undefined);
  assert.equal((await w.ok(w.seller, `GET /deals/code/${deal.code}`)).deal.id, deal.id);
  await w.lock(deal);
  assert.equal((await w.ok(w.collector, `GET /deals/code/${deal.code}`)).deal.id, deal.id);
  assert.equal(await w.refused(w.payer, 'GET /deals/code/000000'), 'NOT_FOUND');
  assert.equal(await w.refused(w.payer, 'POST /deals/nope/resume'), 'NOT_FOUND');
});

test('lock refuses the seller, a bad collector, an old rate and too little money', async () => {
  let at = 1_800_000_000;
  const w = await world({ rate: (currency) => Promise.resolve({ currency, rate: 0.5, at, source: 'Reflector' }) });
  const deal = await w.create();
  const route = `POST /deals/${deal.id}/lock`;
  assert.equal(await w.refused(w.seller, route, { collector: 'me', rateAt: at }), 'NOT_YOURS');
  assert.equal(await w.refused(w.payer, route, { collector: w.seller.profile.handle, rateAt: at }), 'NOT_YOURS');
  assert.equal(await w.refused(w.payer, route, { collector: 'nobody_here_x', rateAt: at }), 'HANDLE_NOT_FOUND');
  const old = at;
  at += 300;
  assert.equal(await w.refused(w.payer, route, { collector: 'me', rateAt: old }), 'RATE_CHANGED');
  w.chain.balances.set(w.payer.profile.public_key, 0.25);
  const poor = await w.call(w.payer, route, { collector: 'me', rateAt: at });
  assert.equal(codeOf(poor), 'LOW_BALANCE');
  assert.match(poor.json.message, /0\.75 USDC/);
  assert.equal((await w.row(deal.id)).status, 'draft');
  w.chain.balances.set(w.payer.profile.public_key, 1);
  const { deal: mine } = await w.ok(w.payer, route, { collector: 'me', rateAt: at });
  assert.deepEqual([mine.usdc_amount, mine.rate, mine.payer_name, mine.collector_name], [1, 0.5, 'Ana', 'Ana']);
});

test('happy release through a real touch', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  const { sessionId, key } = await w.ok(w.seller, 'POST /touch/arm', { kind: 'release', dealId: deal.id });
  const challenge = randomHex(32);
  const hmacKey = await crypto.subtle.importKey('raw', fromHex(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const text = new Uint8Array([...new TextEncoder().encode('dokil-touch-v1'), ...fromHex(sessionId), ...fromHex(challenge)]);
  const mac = toHex(new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, text)));
  const { approval } = await w.ok(w.collector, 'POST /touch/verify', { sessionId, challenge, mac });
  const body = { sessionId, signedXdr: sign(approval, w.collector) };
  const { deal: done } = await w.ok(w.collector, `POST /deals/${deal.id}/release`, body);
  assert.equal(done.status, 'released');
  assert.equal(done.approve_tx, approval.txHash);
  assert.equal(w.chain.outcomes.get(done.release_tx), 'success');
  assert.deepEqual(contract.paid, [[w.seller.profile.public_key, 2]]);
  assert.equal((await must(db.from('touch_sessions').select('status').eq('id', sessionId).single()))!.status, 'done');
  // The answer got lost, so the phone asks again.
  assert.equal((await w.ok(w.collector, `POST /deals/${deal.id}/release`, body)).deal.status, 'released');
  assert.equal(contract.paid.length, 1);
});

test('release needs this collector, this deal and a fresh touch', async () => {
  const w = await world();
  const { deal } = await w.locked();
  const other = (await w.locked()).deal;
  const route = `POST /deals/${deal.id}/release`;
  const { body } = await w.touched(deal);
  assert.equal(await w.refused(w.payer, route, body), 'NOT_YOURS');
  assert.equal(await w.refused(w.collector, route, { ...body, sessionId: randomHex(16) }), 'TOUCH_INVALID');
  const armed = await w.touched(deal, { status: 'armed', touched_by: null, touched_at: null });
  assert.equal(await w.refused(w.collector, route, armed.body), 'TOUCH_INVALID');
  const theirs = await w.touched(deal, {}, w.payer);
  assert.equal(await w.refused(w.collector, route, theirs.body), 'TOUCH_INVALID');
  assert.equal(await w.refused(w.collector, route, (await w.touched(other)).body), 'TOUCH_INVALID');
  const old = await w.touched(deal, { touched_at: new Date(Date.now() - 301_000).toISOString() });
  assert.equal(await w.refused(w.collector, route, old.body), 'TOUCH_EXPIRED');
  const used = await w.touched(deal, { status: 'done' });
  assert.equal(await w.refused(w.collector, route, used.body), 'TOUCH_USED');
  const stray = await w.tw.api.buildApprove(deal.contract_id!, w.collector.profile.public_key);
  assert.equal(await w.refused(w.collector, route, { ...body, signedXdr: sign(stray, w.collector) }), 'UNKNOWN_TX');
  const fresh = await w.touched(deal);
  assert.equal(await w.refused(w.collector, route, { ...fresh.body, signedXdr: sign(fresh.approval, w.payer) }), 'WRONG_SIGNER');
  assert.equal(await w.refused(w.collector, route, { ...fresh.body, signedXdr: 'junk' }), 'BAD_REQUEST');
  await w.expire(deal, 1);
  assert.equal(await w.refused(w.collector, route, fresh.body), 'TX_EXPIRED');
  assert.equal((await w.row(deal.id)).status, 'locked');
  assert.equal(w.tw.counts.approve, undefined);
});

test('an approval that never landed goes back to locked, and only then', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  w.tw.faults.set('approve', 'before');
  const first = await w.ok(w.collector, `POST /deals/${deal.id}/release`, (await w.touched(deal)).body);
  assert.deepEqual([first.deal.status, first.deal.failure], ['approving', 'TX_UNCLEAR']);
  assert.equal((await w.ok(w.seller, `POST /deals/${deal.id}/resume`)).deal.status, 'approving');
  assert.equal(await w.refused(w.seller, `POST /deals/${deal.id}/refund`), 'DEAL_STATE');
  await w.expire(deal, 5); // expired, but the last ledger may not have reached us
  assert.equal((await w.ok(w.seller, `POST /deals/${deal.id}/resume`)).deal.status, 'approving');
  await w.expire(deal);
  assert.equal((await w.ok(w.seller, `POST /deals/${deal.id}/resume`)).deal.status, 'locked');
  // The same deal can still be paid out with a new touch.
  const again = await w.ok(w.collector, `POST /deals/${deal.id}/release`, (await w.touched(deal)).body);
  assert.equal(again.deal.status, 'released');
  assert.equal(contract.paid.length, 1);
});

test('an approval the network refused goes back to locked at once', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  contract.disputed = true;
  const { body } = await w.touched(deal);
  assert.equal(await w.refused(w.collector, `POST /deals/${deal.id}/release`, body), 'TX_FAILED');
  assert.equal((await w.row(deal.id)).status, 'locked');
  // A dispute before the approval only leads to a refund.
  assert.equal((await w.ok(w.seller, `POST /deals/${deal.id}/refund`)).deal.status, 'refunded');
  assert.deepEqual(contract.paid, [[w.payer.profile.public_key, 2]]);
});

test('lost answers after the approval and after the release are looked up', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  w.tw.faults.set('approve', 'after').set('release', 'after');
  const { deal: done } = await w.ok(w.collector, `POST /deals/${deal.id}/release`, (await w.touched(deal)).body);
  assert.equal(done.status, 'released');
  assert.equal(w.chain.outcomes.get(done.release_tx), 'success');
  assert.equal(contract.paid.length, 1);
});

test('a release that fails is finished by resume without another fingerprint', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  w.tw.faults.set('release', 'before');
  const first = (await w.ok(w.collector, `POST /deals/${deal.id}/release`, (await w.touched(deal)).body)).deal;
  assert.deepEqual([first.status, first.failure], ['releasing', 'ESCROW']);
  const both = await Promise.all([w.ok(w.seller, `POST /deals/${deal.id}/resume`), w.ok(w.collector, `POST /deals/${deal.id}/resume`)]);
  assert(both.some((r) => r.deal.status === 'released'));
  const done = await w.row(deal.id);
  assert.deepEqual([done.status, done.failure, w.chain.outcomes.get(done.release_tx!)], ['released', null, 'success']);
  assert.deepEqual([contract.paid.length, w.tw.counts.approve, w.tw.counts.release], [1, 1, 1]);
});

test('resume leaves a running step alone, and takes over after a crash', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  contract.approved = true;
  await w.set(deal.id, { status: 'releasing', failure: null, updated_at: new Date().toISOString() });
  assert.equal((await w.ok(w.seller, `POST /deals/${deal.id}/resume`)).deal.status, 'releasing');
  assert.equal(w.tw.counts.release, undefined);
  await w.set(deal.id, { updated_at: inHours(-1) });
  assert.equal((await w.ok(w.seller, `POST /deals/${deal.id}/resume`)).deal.status, 'released');
  assert.equal(contract.paid.length, 1);
});

test('the payout hash is the one that landed, even when a later try was refused', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  contract.approved = true;
  const earlier = randomHex(32);
  await w.set(deal.id, { status: 'releasing', failure: 'ESCROW', release_tx: earlier });
  w.tw.hooks.set('release', () => {
    contract.released = true;
    w.chain.outcomes.set(earlier, 'success');
    return Promise.resolve();
  });
  const { deal: done } = await w.ok(w.seller, `POST /deals/${deal.id}/resume`);
  assert.deepEqual([done.status, done.release_tx], ['released', earlier]);
});

test('a dispute after the approval puts the deal on hold and is never refunded', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  w.tw.hooks.set('release', () => {
    contract.disputed = true;
    return Promise.resolve();
  });
  const held = (await w.ok(w.collector, `POST /deals/${deal.id}/release`, (await w.touched(deal)).body)).deal;
  assert.deepEqual([held.status, held.failure], ['releasing', 'ON_HOLD']);
  await w.set(deal.id, { meet_by: inHours(-1) });
  assert.equal((await w.ok(w.payer, `POST /deals/${deal.id}/resume`)).deal.failure, 'ON_HOLD');
  assert.equal(await w.refused(w.payer, `POST /deals/${deal.id}/refund`), 'ON_HOLD');
  assert.equal(await w.refused(w.seller, `POST /deals/${deal.id}/refund`), 'ON_HOLD');
  assert.deepEqual([contract.paid, contract.balance], [[], 2]);

  const next = await w.locked();
  Object.assign(next.contract, { approved: true, disputed: true });
  await w.set(next.deal.id, { status: 'approving', failure: 'TX_UNCLEAR' });
  const stuck = (await w.ok(w.payer, `POST /deals/${next.deal.id}/resume`)).deal;
  assert.deepEqual([stuck.status, stuck.failure, next.contract.paid.length], ['approving', 'ON_HOLD', 0]);
});

test('refund: too early for the payer, then everything in the escrow goes back', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  const route = `POST /deals/${deal.id}/refund`;
  assert.equal(await w.refused(w.payer, route), 'TOO_EARLY');
  assert.equal(await w.refused(w.collector, route), 'NOT_YOURS');
  contract.balance += 0.01; // a stranger topped it up
  await w.set(deal.id, { meet_by: inHours(-1) });
  const { deal: done } = await w.ok(w.payer, route);
  assert.equal(done.status, 'refunded');
  assert.equal(w.chain.outcomes.get(done.refund_tx), 'success');
  assert.deepEqual(contract.paid, [[w.payer.profile.public_key, 2.01]]);
  assert.equal((await w.ok(w.payer, route)).deal.status, 'refunded');
  assert.equal(contract.paid.length, 1);
});

test('the seller can cancel early, which pays the payer', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  assert.equal((await w.ok(w.seller, `POST /deals/${deal.id}/refund`)).deal.status, 'refunded');
  assert.deepEqual(contract.paid, [[w.payer.profile.public_key, 2]]);
});

test('a refund that stops after the dispute, or whose answer is lost, is finished once', async () => {
  const w = await world();
  const a = await w.locked();
  w.tw.faults.set('resolve', 'before');
  const half = (await w.ok(w.seller, `POST /deals/${a.deal.id}/refund`)).deal;
  assert.deepEqual([half.status, half.failure, a.contract.disputed], ['refunding', 'ESCROW', true]);
  assert.equal((await w.ok(w.payer, `POST /deals/${a.deal.id}/resume`)).deal.status, 'refunded');
  assert.deepEqual([a.contract.paid.length, w.tw.counts.dispute], [1, 1]);

  const b = await w.locked();
  w.tw.faults.set('dispute', 'after');
  assert.equal((await w.ok(w.seller, `POST /deals/${b.deal.id}/refund`)).deal.status, 'refunding');
  assert.equal((await w.ok(w.seller, `POST /deals/${b.deal.id}/refund`)).deal.status, 'refunded');
  assert.equal(b.contract.paid.length, 1);

  const c = await w.locked();
  Object.assign(c.contract, { disputed: true, resolved: true, balance: 0 });
  await w.set(c.deal.id, { status: 'refunding', failure: 'ESCROW' });
  assert.equal((await w.ok(w.payer, `POST /deals/${c.deal.id}/resume`)).deal.status, 'refunded');
  assert.equal(c.contract.paid.length, 0);
});

test('refund and release at the same time pay out once', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  const { body } = await w.touched(deal);
  await Promise.all([w.call(w.collector, `POST /deals/${deal.id}/release`, body), w.call(w.seller, `POST /deals/${deal.id}/refund`)]);
  assert.equal(contract.paid.length, 1);
  const { status } = await w.row(deal.id);
  assert(status === 'released' || status === 'refunded', status);
});

test('two approvals for the same deal at the same time pay out once', async () => {
  const w = await world();
  const { deal, contract } = await w.locked();
  const [a, b] = [await w.touched(deal), await w.touched(deal)];
  await Promise.all([a, a, b].map((t) => w.call(w.collector, `POST /deals/${deal.id}/release`, t.body)));
  assert.deepEqual([contract.paid.length, w.tw.counts.approve, (await w.row(deal.id)).status], [1, 1, 'released']);
});

test('locking twice makes one escrow and one funding transaction', async () => {
  const w = await world();
  const deal = await w.create();
  w.tw.hooks.set('deploy', () => new Promise((done) => setTimeout(done, 1500)));
  const [a, b] = await Promise.all([w.lock(deal), w.lock(deal)]);
  const c = await w.lock(deal);
  assert.deepEqual([b.funding, c.funding], [a.funding, a.funding]);
  assert.equal(w.tw.counts.deploy, 1);
  const signedXdr = sign(a.funding, w.payer);
  await Promise.all([1, 2].map(() => w.call(w.payer, `POST /deals/${deal.id}/lock/submit`, { signedXdr })));
  const done = await w.row(deal.id);
  assert.deepEqual([done.status, done.lock_tx, w.tw.contracts.get(done.contract_id!)!.balance], ['locked', a.funding.txHash, 2]);
  assert.equal((await w.lock(deal)).funding, null);
});

test('of two payers one gets the deal, with their own fields on it', async () => {
  for (let round = 0; round < 4; round++) {
    const w = await world();
    const deal = await w.create();
    const rival = await makeUser('Dee');
    const lock = (who: User) => w.call(who, `POST /deals/${deal.id}/lock`, { collector: 'me', rateAt: 0 });
    const replies = await Promise.all([lock(w.payer), lock(rival)]);
    assert.deepEqual(replies.map(codeOf).sort(), ['DEAL_STATE', null]);
    const winner = codeOf(replies[0]) === null ? w.payer : rival;
    const now = await w.row(deal.id);
    assert.deepEqual([now.payer_id, now.collector_id, now.payer_name, now.status], [winner.id, winner.id, winner.profile.name, 'locking']);
    assert.equal(w.tw.counts.deploy, 1);
  }
});

test('a deploy that fails can be tried again at once', async () => {
  const w = await world();
  const deal = await w.create();
  w.tw.faults.set('deploy', 'after');
  assert.equal(await w.refused(w.payer, `POST /deals/${deal.id}/lock`, { collector: 'me', rateAt: 0 }), 'ESCROW');
  assert.equal((await w.row(deal.id)).status, 'locking');
  const { funding, deal: now } = await w.lock(deal);
  assert(funding && now.contract_id);
  assert.equal(now.collector_id, w.payer.id);
});

test('funding: wrong people, wrong hash, lost answer, and a new one only after the old one expired', async () => {
  const w = await world();
  const { deal, funding } = await w.lock(await w.create());
  const route = `POST /deals/${deal.id}/lock/submit`;
  assert.equal(await w.refused(w.collector, route, { signedXdr: sign(funding, w.collector) }), 'NOT_YOURS');
  assert.equal(await w.refused(w.payer, route, { signedXdr: sign(funding, w.collector) }), 'WRONG_SIGNER');
  const stray = await w.tw.api.buildFund(deal.contract_id!, w.payer.profile.public_key, 2);
  assert.equal(await w.refused(w.payer, route, { signedXdr: sign(stray, w.payer) }), 'UNKNOWN_TX');
  w.tw.faults.set('fund', 'before');
  assert.equal(await w.refused(w.payer, route, { signedXdr: sign(funding, w.payer) }), 'TX_UNCLEAR');
  assert.equal((await w.lock(deal)).funding.txHash, funding.txHash);
  await w.expire(deal);
  assert.equal(await w.refused(w.payer, route, { signedXdr: sign(funding, w.payer) }), 'TX_EXPIRED');
  const next = await w.lock(deal);
  assert.notEqual(next.funding.txHash, funding.txHash);
  assert.equal(next.deal.contract_id, deal.contract_id);
  w.tw.faults.set('fund', 'after');
  assert.equal((await w.ok(w.payer, route, { signedXdr: sign(next.funding, w.payer) })).deal.status, 'locked');
  assert.equal(w.tw.contracts.get(deal.contract_id!)!.balance, 2);
});

test('a network that is behind does not lead to a second funding', async () => {
  const w = await world();
  const { deal, funding } = await w.lock(await w.create());
  w.tw.faults.set('fund', 'before');
  assert.equal(await w.refused(w.payer, `POST /deals/${deal.id}/lock/submit`, { signedXdr: sign(funding, w.payer) }), 'TX_UNCLEAR');
  await w.expire(deal);
  let asked = 0;
  w.chain.outcome = async () => {
    if (++asked === 2) await w.tw.land(funding.txHash);
    return 'pending';
  };
  const again = await w.lock(deal);
  assert.deepEqual([again.deal.status, again.funding], ['locked', null]);
  assert.equal(w.tw.contracts.get(deal.contract_id!)!.balance, 2);
});

test('money that landed unseen is found by lock and by resume', async () => {
  const w = await world();
  const a = await w.lock(await w.create());
  await w.tw.land(a.funding.txHash);
  const again = await w.lock(a.deal);
  assert.deepEqual([again.deal.status, again.funding], ['locked', null]);
  const b = await w.lock(await w.create());
  await w.tw.land(b.funding.txHash);
  assert.equal((await w.ok(w.payer, `POST /deals/${b.deal.id}/resume`)).deal.status, 'locked');
});

test('cancel: a draft by its seller only, and not while funding is in flight', async () => {
  const w = await world();
  const draft = await w.create();
  assert.equal(await w.refused(w.payer, `POST /deals/${draft.id}/cancel`), 'NOT_YOURS');
  assert.equal((await w.ok(w.seller, `POST /deals/${draft.id}/cancel`)).deal.status, 'cancelled');
  assert.equal(await w.refused(w.payer, `POST /deals/${draft.id}/lock`, { collector: 'me', rateAt: 0 }), 'DEAL_STATE');

  const { deal, funding } = await w.lock(await w.create());
  const route = `POST /deals/${deal.id}/cancel`;
  assert.equal(await w.refused(w.payer, route), 'LOCK_IN_FLIGHT');
  await w.expire(deal, 5);
  assert.equal(await w.refused(w.payer, route), 'LOCK_IN_FLIGHT');
  await w.expire(deal);
  assert.equal((await w.ok(w.payer, route)).deal.status, 'cancelled');
  // A cancelled deal never sends the money.
  await w.expire(deal, -60);
  assert.equal(await w.refused(w.payer, `POST /deals/${deal.id}/lock/submit`, { signedXdr: sign(funding, w.payer) }), 'DEAL_STATE');
  assert.equal(w.tw.counts.fund, undefined);

  const funded = await w.lock(await w.create());
  await w.tw.land(funded.funding.txHash);
  await w.expire(funded.deal);
  assert.equal((await w.ok(w.payer, `POST /deals/${funded.deal.id}/cancel`)).deal.status, 'locked');
  assert.equal(await w.refused(w.payer, `POST /deals/${funded.deal.id}/cancel`), 'DEAL_STATE');
});

test('cancel waits while the escrow is being made', async () => {
  const w = await world();
  const deal = await w.create();
  let cancelled: string | null = null;
  w.tw.hooks.set('deploy', async () => { cancelled = await w.refused(w.seller, `POST /deals/${deal.id}/cancel`); });
  await w.lock(deal);
  assert.equal(cancelled, 'LOCK_IN_FLIGHT');
});

test('money that lands after a cancel goes back to the payer', async () => {
  const w = await world();
  const a = await w.lock(await w.create());
  w.tw.hooks.set('fund', () => w.set(a.deal.id, { status: 'cancelled' }));
  const { deal } = await w.ok(w.payer, `POST /deals/${a.deal.id}/lock/submit`, { signedXdr: sign(a.funding, w.payer) });
  assert.equal(deal.status, 'refunded');
  assert.deepEqual(w.tw.contracts.get(a.deal.contract_id!)!.paid, [[w.payer.profile.public_key, 2]]);
  w.tw.hooks.clear();

  const b = await w.lock(await w.create());
  await w.set(b.deal.id, { status: 'cancelled' });
  assert.equal((await w.ok(w.payer, `POST /deals/${b.deal.id}/resume`)).deal.status, 'cancelled');
  await w.tw.land(b.funding.txHash);
  await Promise.all([1, 2].map(() => w.ok(w.payer, `POST /deals/${b.deal.id}/resume`)));
  assert.equal((await w.row(b.deal.id)).status, 'refunded');
  assert.equal(w.tw.contracts.get(b.deal.contract_id!)!.paid.length, 1);
  assert.equal(await w.refused(await makeUser('Eve'), `POST /deals/${b.deal.id}/resume`), 'NOT_YOURS');
});
