import { Networks } from 'npm:@stellar/stellar-sdk@17.5.0';
import { Server } from 'npm:@stellar/stellar-sdk@17.5.0/rpc';
import type { Rate } from '../contract.ts';

// Reflector's mainnet fiat feed, read only. Its testnet feed lacks PHP, TRY and CLP.
const FIAT_FEED = 'CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC';
const mainnet = new Server(Deno.env.get('MAINNET_RPC_URL') ?? 'https://mainnet.sorobanrpc.com');
const MAX_AGE_S = 60 * 60;

/** USD per 1 unit of `currency`. Throws instead of guessing when the price is missing or old. */
export async function usdRate(currency: string): Promise<{ rate: number; at: number }> {
  if (currency === 'USD') return { rate: 1, at: Math.floor(Date.now() / 1000) };
  const ask = <R>(method: string, args?: Record<string, unknown>) =>
    mainnet.queryContract<R>(FIAT_FEED, method, args ?? null, Networks.PUBLIC).then((r) => r.result);
  const [price, decimals] = await Promise.all([
    ask<{ price: bigint; timestamp: bigint } | null>('lastprice', { asset: { tag: 'Other', values: [currency] } }),
    ask<number>('decimals'),
  ]);
  if (!price) throw new Error('RATE_MISSING');
  const at = Number(price.timestamp);
  if (Date.now() / 1000 - at > MAX_AGE_S) throw new Error('RATE_OLD');
  return { rate: Number(price.price) / 10 ** Number(decimals), at };
}

const CACHE_S = 5 * 60;
/** Remembers each rate for 5 minutes. An answer we could not get counts as missing and is not remembered. */
export function cachedRate(read = usdRate) {
  const known = new Map<string, Rate & { until: number }>();
  return async (currency: string): Promise<Rate> => {
    const now = Date.now() / 1000;
    const hit = known.get(currency);
    if (hit && now < hit.until) return { currency, rate: hit.rate, at: hit.at, source: hit.source };
    const { rate, at } = await read(currency).catch((e: Error) => {
      if (e.message === 'RATE_OLD') throw e;
      if (e.message !== 'RATE_MISSING') console.error('rate', currency, e.message);
      throw new Error('RATE_MISSING');
    });
    const fresh: Rate = { currency, rate, at, source: currency === 'USD' ? 'Fixed' : 'Reflector' };
    known.set(currency, { ...fresh, until: Math.min(now + CACHE_S, at + MAX_AGE_S) });
    return fresh;
  };
}

/** Rounds up to the cent, so rounding never costs the seller. The escrow fee still comes off this amount. */
export const toUsdc = (amount: number, rate: number) => Math.ceil(amount * rate * 100 - 1e-9) / 100;
