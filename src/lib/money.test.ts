// @ts-nocheck: plain node runs this, and the app's TypeScript does not know node.
// Run with: node src/lib/money.test.ts
import assert from 'node:assert/strict';
import { afterFee, CURRENCIES, decimals, fromUsdc, money, regionCurrency, splitMoney, toUsdc, usdc } from './money.ts';
import { ago, clock, dayLabel, meetBy } from './time.ts';

assert.equal(money(1250, 'PHP'), '₱1,250.00');
assert.equal(money(1234567.891, 'USD'), '$1,234,567.89');
assert.equal(money(999.999, 'USD'), '$1,000.00');
assert.equal(money(1.005, 'USD'), '$1.01');
assert.equal(money(0, 'EUR'), '€0.00');
assert.equal(money(1500.5, 'JPY'), '¥1,501');
assert.equal(money(-5, 'PHP'), '−₱5.00');
assert.equal(money(-0.001, 'PHP'), '₱0.00');
assert.equal(money(5, 'CHF'), 'CHF 5.00');
assert.deepEqual(splitMoney(1250, 'GBP'), { sign: '£', number: '1,250.00' });
assert.equal(decimals('KRW'), 0);
assert.equal(decimals('PHP'), 2);
assert.equal(CURRENCIES.length, 21);

assert.equal(toUsdc(150, 0.01708), 2.562);
assert.equal(toUsdc(1, 0.0170812345), 0.0170812);
assert.equal(money(fromUsdc(toUsdc(150, 0.0170812345), 0.0170812345), 'PHP'), '₱150.00');
assert.equal(usdc(1.5625), '1.56 USDC');
assert.equal(afterFee(100), 99.7);
assert.equal(money(afterFee(60), 'PHP'), '₱59.82');

assert.equal(regionCurrency('PH'), 'PHP');
assert.equal(regionCurrency('DE'), 'EUR');
assert.equal(regionCurrency('US'), 'USD');
assert.equal(regionCurrency('CH'), 'USD');
assert.equal(regionCurrency(null), 'USD');

const at = (days: number, h: number, m = 0) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h, m);
};
const day = (d: Date) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
assert.equal(clock(at(0, 0, 5)), '12:05 AM');
assert.equal(clock(at(0, 12)), '12:00 PM');
assert.equal(clock(at(0, 18)), '6:00 PM');
assert.equal(meetBy(at(2, 18)), `${day(at(2, 18))}, 6:00 PM`);
assert.match(meetBy(at(7, 18)), /^\w{3}, \w{3} \d{1,2}(, \d{4})?, 6:00 PM$/);
assert.equal(dayLabel(at(0, 23, 59)), 'Today');
assert.equal(dayLabel(at(-1, 0)), 'Yesterday');
assert.match(dayLabel(new Date(2020, 11, 14)), /^Mon, Dec 14, 2020$/);
const now = Date.now() / 1000;
assert.equal(ago(now - 20), 'just now');
assert.equal(ago(now + 20), 'just now');
assert.equal(ago(now - 60), '1 minute ago');
assert.equal(ago(now - 125), '2 minutes ago');
assert.equal(ago(now - 7300), '2 hours ago');
assert.equal(ago(now - 90_000), '1 day ago');
console.log('money and time ok');
