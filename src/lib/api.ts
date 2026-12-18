import type { Api } from '../../supabase/functions/api/contract';
import { ApiError } from './errors';
import { accessToken, renewSession, supabaseUrl } from './supabase';

export { ApiError, errorText } from './errors';

const BASE = `${supabaseUrl}/functions/v1/api`;

/** Without an answer to one of these, money may have moved. Anything else is safe to ask again. */
const MOVES = /payments|submit|release|refund|resume|cancel/;
/** These wait for the network, some for several steps in a row. */
const SLOW = /wallet|payments|lock|release|refund|resume|cancel|verify/;
/** Supabase's own answers when our function died. They say nothing about what it had already done. */
const PLATFORM = /^(WORKER_|IDLE_TIMEOUT|BOOT_ERROR|LOAD_FUNCTION|EDGE_FUNCTION)/;

async function ask(url: string, method: string, body: unknown, timeout: number) {
  const headers = {
    apikey: process.env.EXPO_PUBLIC_SUPABASE_KEY!,
    authorization: `Bearer ${await accessToken()}`,
    'content-type': 'application/json',
    // Next to the database. Supabase would run it near the phone, and every query would cross the world.
    ...(process.env.EXPO_PUBLIC_SUPABASE_REGION && { 'x-region': process.env.EXPO_PUBLIC_SUPABASE_REGION }),
  };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: stop.signal });
    return { ok: res.ok, data: await res.json().catch(() => null) };
  } catch {
    // Never proof that it did not arrive: Android sends a request again by itself, and only tells us about the last try.
    return { ok: false, data: null, lost: true };
  } finally {
    clearTimeout(timer);
  }
}

export async function api<K extends keyof Api>(
  route: K, opts: { params?: Record<string, string>; body?: Api[K]['body'] } = {},
): Promise<Api[K]['reply']> {
  const [method, path] = route.split(' ');
  const url = BASE + path.replace(/:(\w+)/g, (_, name) => encodeURIComponent(opts.params?.[name] ?? ''));
  const send = () => ask(url, method, opts.body, SLOW.test(path) ? 100_000 : 20_000);

  let answer = await send();
  if (answer.data?.code === 'SIGN_IN') {
    await renewSession();
    answer = await send();
  }
  const { ok, data, lost } = answer;
  if (ok && data) return data;
  if (data?.code && !PLATFORM.test(data.code)) throw new ApiError(data.code, data.message);
  if (MOVES.test(path)) throw new ApiError('UNCLEAR');
  throw new ApiError(lost ? 'OFFLINE' : 'SERVER');
}
