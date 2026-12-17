import { Account, Asset, type Keypair, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { Server } from '@stellar/stellar-sdk/rpc';

export const NETWORK = Networks.TESTNET;
export const USDC = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
export const rpc = new Server('https://soroban-testnet.stellar.org');
const MAX_FEE = '100000'; // stroops, the ceiling rather than the price paid

export const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function buildTrustline(account: Account) {
  return new TransactionBuilder(account, { fee: MAX_FEE, networkPassphrase: NETWORK })
    .addOperation(Operation.changeTrust({ asset: USDC }))
    .setTimeout(120)
    .build();
}

/** The memo is sha256(sessionId), which ties the payment to the touch that started it. */
export async function buildPayment(p: { from: Account; to: string; amount: string; sessionId: string }) {
  const memo = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, new TextEncoder().encode(p.sessionId)));
  return new TransactionBuilder(p.from, { fee: MAX_FEE, networkPassphrase: NETWORK })
    .addOperation(Operation.payment({ destination: p.to, asset: USDC, amount: p.amount }))
    .addMemo(Memo.hash(memo as never))
    .setTimeout(120)
    .build();
}

/** Signs a transaction the server prepared, and refuses if its hash is not the one announced. */
export function signPrepared(unsignedXdr: string, expectedHash: string, pair: Keypair): string {
  const tx = TransactionBuilder.fromXDR(unsignedXdr, NETWORK);
  if (toHex(tx.hash()) !== expectedHash) throw new Error('HASH_MISMATCH');
  tx.sign(pair);
  return tx.toXDR();
}
