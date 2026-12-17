import { createClient } from 'npm:@supabase/supabase-js@2.120.1';

/** The service role skips row level security, so every query checks the owner itself. */
export const connect = (url: string, serviceKey: string) =>
  createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
export type Db = ReturnType<typeof connect>;

type Reply = { data: unknown; error: { message: string } | null };
/** Returns the data, or throws when the query itself failed. */
export async function must<R extends Reply>(query: PromiseLike<R>): Promise<Extract<R, { error: null }>['data']> {
  const { data, error } = await query;
  if (error) throw new Error(`DATABASE ${error.message}`);
  return data;
}
/** Postgres' code for a broken unique constraint. */
export const DUPLICATE = '23505';
