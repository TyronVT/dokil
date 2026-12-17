import { type Account, Asset, Keypair, Networks, Transaction, TransactionBuilder, xdr } from 'npm:@stellar/stellar-sdk@17.5.0';
import { Api, Server } from 'npm:@stellar/stellar-sdk@17.5.0/rpc';
import { toHex } from './touch.ts';

export const NETWORK = Networks.TESTNET;
export const USDC = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
export const USDC_CONTRACT = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
export const rpc = new Server('https://soroban-testnet.stellar.org');

export function parseTx(xdr: string): Transaction {
  const tx = TransactionBuilder.fromXDR(xdr, NETWORK);
  if (!(tx instanceof Transaction)) throw new Error('FEE_BUMP_NOT_ALLOWED');
  return tx;
}
export const txHash = (tx: Transaction) => toHex(tx.hash());

export function signedBy(tx: Transaction, publicKey: string): boolean {
  const key = Keypair.fromPublicKey(publicKey);
  return tx.signatures.some((s) => key.verify(tx.hash(), s.signature));
}

/** Returns an error code, or null when the payment is exactly what the touch allowed. */
export async function checkPayment(
  tx: Transaction,
  want: { from: string; to: string; sessionId: string; amount?: string | null },
) {
  if (tx.source !== want.from || !signedBy(tx, want.from)) return 'WRONG_SIGNER';
  if (tx.operations.length !== 1) return 'WRONG_OPERATION';
  const op = tx.operations[0];
  if (op.type !== 'payment' || (op.source && op.source !== want.from)) return 'WRONG_OPERATION';
  if (op.destination !== want.to) return 'WRONG_RECEIVER';
  if (!op.asset.equals(USDC)) return 'WRONG_ASSET';
  if (!(Number(op.amount) > 0) || (want.amount && Number(op.amount) !== Number(want.amount))) return 'WRONG_AMOUNT';
  const memo = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(want.sessionId)));
  const got = tx.memo.type === 'hash' ? toHex(tx.memo.value as Uint8Array) : '';
  return got === toHex(memo) ? null : 'WRONG_MEMO';
}

/** Returns once the network has accepted it. `STELLAR_NOT_FOUND` and a lost connection mean it may still land. */
export async function submit(tx: Transaction): Promise<string> {
  const sent = await rpc.sendTransaction(tx);
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') throw new Error(`STELLAR_${sent.status}`);
  const done = await rpc.pollTransaction(sent.hash, { attempts: 20 });
  if (done.status !== Api.GetTransactionStatus.SUCCESS) throw new Error(`STELLAR_${done.status}`);
  return sent.hash;
}

/** The network as the routes see it, so tests can stand in for it. */
export type Chain = {
  /** Creates the account with Friendbot. Does nothing when it exists. */
  open(publicKey: string): Promise<void>;
  account(publicKey: string): Promise<Account>;
  /** USDC, or null when the account cannot hold it yet. */
  balance(publicKey: string): Promise<number | null>;
  submit(tx: Transaction): Promise<string>;
  /** What became of a transaction. `expiresAt` is in unix seconds: one that is not found can still land until then. */
  outcome(hash: string, expiresAt: number): Promise<'success' | 'failed' | 'pending'>;
};

export const chain: Chain = {
  submit,
  account: (publicKey) => rpc.getAccount(publicKey),
  async open(publicKey) {
    const exists = () => rpc.getAccount(publicKey).then(() => true, () => false);
    if (await exists()) return;
    try {
      await rpc.requestAirdrop(publicKey);
    } catch (e) {
      if (!(await exists())) throw e; // a second request can lose to the first
    }
  },
  async balance(publicKey) {
    const { entries } = await rpc.getLedgerEntries(xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({
      accountId: Keypair.fromPublicKey(publicKey).xdrAccountId(), asset: USDC.toTrustLineXdrObject(),
    })));
    const entry = entries[0]?.val;
    return entry?.type === 'trustline' ? Number(entry.value.balance) / 1e7 : null;
  },
  async outcome(hash, expiresAt) {
    const tx = await rpc.getTransaction(hash);
    if (tx.status === Api.GetTransactionStatus.SUCCESS) return 'success';
    if (tx.status === Api.GetTransactionStatus.FAILED) return 'failed';
    // shortcut: the RPC forgets after about a week, so an older one stays pending. Ask Horizon if that ever happens.
    return tx.latestLedgerCloseTime > expiresAt && tx.oldestLedgerCloseTime < expiresAt - 600 ? 'failed' : 'pending';
  },
};
