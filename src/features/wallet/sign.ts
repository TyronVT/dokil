import type { Keypair } from '@stellar/stellar-sdk';
import { hasCode } from '../../lib/errors';
import { withKey } from '../../lib/wallet';
import { setStage } from './useStage';

/** `withKey`, and the app moves to the lost wallet screen when the key is gone. */
export async function signWith<T>(prompt: string, use: (pair: Keypair) => T): Promise<Awaited<T>> {
  try {
    return await withKey(prompt, use);
  } catch (e) {
    if (hasCode(e, 'WALLET_MISSING')) setStage('lost');
    throw e;
  }
}
