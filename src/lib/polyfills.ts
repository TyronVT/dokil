import { getRandomValues } from 'expo-crypto';

// @stellar/stellar-sdk 17 needs crypto.getRandomValues, TextDecoder and btoa/atob. It does not need Buffer.
const g = globalThis as { crypto?: { getRandomValues?: unknown } };
if (!g.crypto?.getRandomValues) {
  Object.defineProperty(globalThis, 'crypto', {
    value: { ...(g.crypto ?? {}), getRandomValues },
    configurable: true,
  });
}
