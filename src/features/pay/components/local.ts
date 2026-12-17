import { fromUsdc, money, toUsdc } from '../../../lib/money';

/** USDC in the reader's own currency, or in dollars while the rate is not known. */
export const local = (usdc: number, currency: string, rate: number | null) =>
  rate ? { value: fromUsdc(usdc, rate), currency } : { value: usdc, currency: 'USD' };

/** A typed amount in USDC. Typing the whole balance as it is shown sends all of it, also when it was rounded up. */
export function typedUsdc(amount: number, balance: number | null, currency: string, rate: number) {
  const usdc = toUsdc(amount, rate);
  const all = balance !== null && usdc > balance && money(amount, currency) === money(fromUsdc(balance, rate), currency);
  return all ? balance : usdc;
}

/** What to say when `usdc` is more than the balance, otherwise null. */
export function shortBy(usdc: number, balance: number | null, currency: string, rate: number | null) {
  if (balance === null || usdc <= balance) return null;
  const have = local(balance, currency, rate);
  const more = local(usdc - balance, currency, rate);
  return `Your balance is ${money(have.value, have.currency)}. You need ${money(more.value, more.currency)} more`;
}
