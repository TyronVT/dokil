// @ts-nocheck: plain node runs this, and the app's TypeScript does not know node.
// Run with: node src/features/deals/components/dealView.test.ts
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({ resolve: (name, context, next) => next(/^\..*\/\w+$/.test(name) ? `${name}.ts` : name, context) });
const { canCancel, history, mainAction, people, statusText } = await import('./dealView.ts');

const now = Date.parse('2026-12-18T12:00:00Z');
const at = (ms) => new Date(now + ms).toISOString();
const deal = (fields = {}) => ({
  id: 'd', code: 'K7Q2MX', title: 'Bike helmet', seller_id: 'ben', payer_id: 'ana', collector_id: 'dan',
  seller_name: 'Ben', payer_name: 'Ana', collector_name: 'Dan', price_amount: 100, price_currency: 'PHP',
  usdc_amount: 1.75, meet_by: at(3600_000), status: 'locked', failure: null,
  lock_tx: 'a', approve_tx: null, release_tx: null, refund_tx: null, created_at: at(-7200_000), updated_at: at(0), ...fields,
});
const table = (fields, when = now) => ['ben', 'ana', 'dan'].map((me) => mainAction(deal(fields), me, when));

// The table in section 11: seller, payer, collector.
assert.deepEqual(table({ status: 'draft' }), ['share', 'lock', 'lock']);
assert.deepEqual(table({ status: 'locking' }), [null, 'lock', null]);
assert.deepEqual(table({}), ['handOver', null, 'collect']);
assert.equal(mainAction(deal({ collector_id: 'ana' }), 'ana', now), 'collect');
assert.deepEqual(table({ meet_by: at(-1) }), ['handOver', 'takeBack', 'collect']);
for (const status of ['approving', 'releasing', 'refunding']) {
  assert.deepEqual(table({ status }), [null, null, null]);
  assert.deepEqual(table({ status }, now + 61_000), ['tryAgain', 'tryAgain', 'tryAgain']);
  assert.deepEqual(table({ status, failure: 'ESCROW' }), ['tryAgain', 'tryAgain', 'tryAgain']);
  assert.deepEqual(table({ status, failure: 'ON_HOLD' }, now + 61_000), [null, null, null]);
}
for (const status of ['released', 'refunded', 'cancelled']) assert.deepEqual(table({ status }, now + 61_000), [null, null, null]);

assert.equal(canCancel(deal(), 'ben'), true);
assert.equal(canCancel(deal(), 'ana'), false);
assert.equal(canCancel(deal({ status: 'locking' }), 'ana'), true);
assert.equal(canCancel(deal({ status: 'approving' }), 'ben'), false);

assert.match(statusText(deal(), 'ben', now), /^₱100\.00 is locked for you\. Meet by /);
assert.equal(statusText(deal(), 'dan', now), 'Look it over first. Touching phones pays Ben');
assert.equal(statusText(deal({ meet_by: at(-1) }), 'ana', now), 'Nobody met in time. You can take the money back');
assert.match(statusText(deal({ status: 'locking', failure: 'TX_UNCLEAR' }), 'ana', now), /^Your last try may have gone through/);
assert.equal(statusText(deal({ status: 'released' }), 'dan', now), 'Paid to Ben');

assert.deepEqual(people(deal({ collector_id: 'ana', collector_name: 'Ana' }), 'ana').map((p) => [p.role, p.side]),
  [['Seller', 'them'], ['Payer and collector', 'you']]);
assert.deepEqual(history(deal({ status: 'released', approve_tx: 'b', release_tx: 'c' }), 'dan').map((h) => h.text),
  ['Ben made the deal', 'Ana locked ₱100.00', 'You approved it', 'Ben got paid']);
assert.equal(history(deal({ status: 'cancelled' }), 'ben').length, 2); // a lock that never landed is not shown

console.log('dealView ok');
