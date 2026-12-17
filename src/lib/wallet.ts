import { Keypair } from '@stellar/stellar-sdk';
import * as SecureStore from 'expo-secure-store';
import { ApiError } from './errors';

const SECRET = 'dokil.secret.v1';
const PUBLIC = 'dokil.public.v1';

export const getPublicKey = () => SecureStore.getItemAsync(PUBLIC);

/**
 * Closed by the person, by Android (code 5) when the app leaves the screen, or by waiting too long. The iOS Keychain
 * says "User canceled the operation." when Face ID is closed and "User interaction is not allowed." in the background.
 */
const CLOSED = /user canceled|code: 5\)|not in the foreground|timeout|interaction is not allowed/i;

/**
 * Runs something that shows the fingerprint or Face ID prompt. Both systems only describe their errors in words.
 * Anything else, such as a failed or locked Face ID ("Authentication failed."), is `FINGERPRINT`.
 */
async function prompted<T>(run: (options: SecureStore.SecureStoreOptions) => Promise<T>, prompt: string): Promise<T> {
  try {
    return await run({ requireAuthentication: true, authenticationPrompt: prompt });
  } catch (e) {
    throw new ApiError(CLOSED.test(String(e)) ? 'CANCELLED' : 'FINGERPRINT');
  }
}

/** Saves a new key, then passes it to `setup` once, so first-time signing needs no second fingerprint. */
export async function createWallet<T>(setup: (pair: Keypair) => Promise<T>): Promise<T> {
  if (await getPublicKey()) throw new Error('WALLET_EXISTS'); // never overwrite a key
  const prompt = 'Protect your wallet';
  // Only there when an earlier setup stopped between the two saves below. Without one, this shows no prompt.
  const kept = await prompted((options) => SecureStore.getItemAsync(SECRET, options), prompt);
  const pair = kept ? Keypair.fromSecret(kept) : Keypair.random();
  if (!kept) await prompted((options) => SecureStore.setItemAsync(SECRET, pair.secret(), options), prompt);
  await SecureStore.setItemAsync(PUBLIC, pair.publicKey());
  return setup(pair);
}

/** Shows the fingerprint prompt and passes the key to `work`. Keep the key inside that callback. */
export async function withKey<T>(prompt: string, work: (pair: Keypair) => T): Promise<Awaited<T>> {
  const secret = await prompted((options) => SecureStore.getItemAsync(SECRET, options), prompt);
  // Android threw the key away, for example because a fingerprint was added. No prompt was shown. iOS hides the
  // key the same way when Face ID is set up again or the passcode is turned off: the Keychain reports it not found.
  if (!secret) throw new ApiError('WALLET_MISSING');
  return await work(Keypair.fromSecret(secret));
}

/** Only for Start again, after the old wallet turned out to be lost. */
export async function clearWallet() {
  await SecureStore.deleteItemAsync(SECRET);
  await SecureStore.deleteItemAsync(PUBLIC);
}
