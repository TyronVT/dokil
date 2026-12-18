import AsyncStorage from '@react-native-async-storage/async-storage';
import { Keypair } from '@stellar/stellar-sdk';
import * as IntentLauncher from 'expo-intent-launcher';
import { hasHardwareAsync } from 'expo-local-authentication';
import { canUseBiometricAuthentication } from 'expo-secure-store';
import { Linking, Platform } from 'react-native';
import type { Profile } from '../../../supabase/functions/api/contract';
import { api } from '../../lib/api';
import { ApiError, hasCode } from '../../lib/errors';
import { queryClient } from '../../lib/query';
import { buildTrustline, rpc, toHex } from '../../lib/stellar';
import { supabase } from '../../lib/supabase';
import { clearWallet, createWallet, getPublicKey } from '../../lib/wallet';
import { forgetRunning } from '../pay/running';
import { type Draft, forgetDraft, saveDraft, saveMe } from './saved';
import { signWith } from './sign';
import { setStage } from './useStage';

export { type Draft, loadDraft, saveDraft } from './saved';

const PROMPT = 'Protect your wallet';

/**
 * Asks for the same strength the key needs, so a phone with only a simple face unlock counts as `none-enrolled`.
 * On iOS that is also what a phone without a passcode or with Face ID locked counts as; `unsupported` there means no
 * Face ID or Touch ID, or Face ID turned off for Dokil.
 */
export async function fingerprintReady(): Promise<'ready' | 'none-enrolled' | 'unsupported'> {
  if (canUseBiometricAuthentication()) return 'ready';
  return await hasHardwareAsync() ? 'none-enrolled' : 'unsupported';
}

/** Comes back when the person does. Check `fingerprintReady` again then. */
export async function openFingerprintSettings() {
  if (Platform.OS === 'ios') return await Linking.openSettings(); // iOS lets apps open only their own page in Settings
  try {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.BIOMETRIC_ENROLL, {
      extra: { 'android.provider.extra.BIOMETRIC_AUTHENTICATORS_ALLOWED': 15 }, // BIOMETRIC_STRONG
    });
  } catch {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.SECURITY_SETTINGS); // before Android 11
  }
}

/** Why this handle cannot be used, or null when it is free. Throws when the server cannot be reached. */
export async function checkHandle(handle: string): Promise<string | null> {
  if (!/^[a-z0-9_]{3,20}$/.test(handle)) return 'Use 3 to 20 small letters, numbers or _';
  const { available } = await api('GET /handles/:handle', { params: { handle } });
  return available ? null : 'Someone already has that handle. Pick another one';
}

/** "José Ramos" to "jose_ramos". Empty when the name has no letters a handle can use. */
export function suggestHandle(name: string) {
  const handle = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20);
  return handle && handle.padEnd(3, '0');
}

/** Everything that needs the key. Each step can run again, whatever an earlier try got done. */
async function link(pair: Keypair, draft: Draft, onStep: (step: number) => void): Promise<Profile> {
  onStep(1);
  for (let tries = 1; ; tries++) {
    try {
      const { nonce } = await api('POST /wallet/start', { body: { publicKey: pair.publicKey() } });
      onStep(2);
      const trustline = buildTrustline(await rpc.getAccount(pair.publicKey()));
      trustline.sign(pair);
      const { profile } = await api('POST /wallet/finish', {
        body: {
          signature: toHex(pair.sign(new TextEncoder().encode(`Dokil wallet link\n${nonce}`) as never)),
          signedTrustlineXdr: trustline.toXDR(),
          name: draft.name, handle: draft.handle, currency: draft.currency,
        },
      });
      return profile;
    } catch (e) {
      // A new account can take a moment to show up, and an earlier try may still be landing.
      const again = !(e instanceof ApiError) || hasCode(e, 'NONCE_EXPIRED', 'TX_EXPIRED', 'TX_UNCLEAR', 'SERVER');
      if (again && tries < 4) await new Promise((done) => setTimeout(done, 2000));
      else if (again) throw new ApiError('SERVER', "The setup didn't finish. Your wallet is saved on this phone. Try again");
      else throw e;
    }
  }
}

/**
 * Creates the wallet, or goes on with one that was left unfinished. A key that exists is never replaced.
 * `HANDLE_TAKEN` means another handle is needed: call this again with it.
 * `onStep` gets 1 when the key is saved and the account is being opened, and 2 when the test money is on its way.
 */
export async function finishSetup(
  input: { name: string; handle: string; currency: string }, onStep: (step: number) => void,
): Promise<Profile> {
  const draft: Draft = { name: input.name.trim(), handle: input.handle, currency: input.currency, ready: true };
  await saveDraft(draft);
  try {
    // An earlier try may have reached the end without its answer reaching us.
    let { profile } = await api('GET /me');
    const key = await getPublicKey();
    if (profile && profile.public_key !== key) throw new ApiError('WALLET_MISSING');
    profile ??= await (key ? signWith(PROMPT, (pair) => link(pair, draft, onStep)) : createWallet((pair) => link(pair, draft, onStep)));

    const me = { profile, balance: null, pending: [] };
    queryClient.setQueryData(['me'], me, { updatedAt: 0 });
    await saveMe(me);
    await forgetDraft();
    setStage('ready');
    return profile;
  } catch (e) {
    // The account this key belongs to can no longer be reached, so only Start again helps.
    if (hasCode(e, 'WALLET_MISSING', 'WALLET_TAKEN')) setStage('lost');
    throw e;
  }
}

/** Forgets the old wallet, signs out and returns to Welcome. Only for the `lost` stage. */
export async function startAgain() {
  await supabase.auth.signOut({ scope: 'local' }); // also works offline
  await clearWallet();
  await AsyncStorage.clear();
  forgetRunning();
  queryClient.clear();
  setStage('welcome');
}
