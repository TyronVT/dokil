import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, isAuthApiError, isAuthRetryableFetchError } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { AppState, Platform } from 'react-native';
import { ApiError } from './errors';

// A local API at 127.0.0.1 is this computer. Android reaches it through `adb reverse`; an iPhone has no such
// thing, so in development it uses the computer's address on the Wi-Fi, the one it already loads the app from.
const devHost = __DEV__ && Platform.OS === 'ios' ? Constants.expoConfig?.hostUri?.split(':')[0] : undefined;
export const supabaseUrl = devHost ? process.env.EXPO_PUBLIC_SUPABASE_URL!.replace(/127\.0\.0\.1|localhost/, devHost) : process.env.EXPO_PUBLIC_SUPABASE_URL!;

export const supabase = createClient(supabaseUrl, process.env.EXPO_PUBLIC_SUPABASE_KEY!, {
  auth: { storage: AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

AppState.addEventListener('change', (s) => {
  if (s === 'active') void supabase.auth.startAutoRefresh();
  else void supabase.auth.stopAutoRefresh();
});

const asApiError = (e: unknown) => new ApiError(isAuthRetryableFetchError(e) ? 'OFFLINE' : 'SERVER');

async function signIn() {
  const { data, error } = await supabase.auth.getSession();
  // The session may only need another try, and signing in again would lose the account. A dead one is gone by the next call.
  if (error) throw asApiError(error);
  if (data.session) return data.session;
  const made = await supabase.auth.signInAnonymously();
  if (!made.data.session) throw asApiError(made.error);
  return made.data.session;
}

let signingIn: ReturnType<typeof signIn> | null = null;
const session = () => (signingIn ??= signIn().finally(() => { signingIn = null; }));

/** The user id. Signs in anonymously the first time, once, however many callers ask. */
export const ensureSession = async () => (await session()).user.id;
export const accessToken = async () => (await session()).access_token;

/** For a token the server no longer takes. Signs out only when the server says that the session is over. */
export async function renewSession() {
  const { error } = await supabase.auth.refreshSession();
  if (!error) return;
  if (!isAuthApiError(error) || ![400, 401, 403, 404].includes(error.status)) throw asApiError(error);
  await supabase.auth.signOut({ scope: 'local' });
}

/** The rows of a query, or an `ApiError`. */
export async function rows<T>(query: PromiseLike<{ data: T; error: unknown; status: number }>): Promise<T> {
  const { data, error, status } = await query;
  if (error) throw new ApiError(status === 0 ? 'OFFLINE' : 'SERVER');
  return data;
}
