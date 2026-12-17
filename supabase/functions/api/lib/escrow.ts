import { Keypair } from 'npm:@stellar/stellar-sdk@17.5.0';
import { NETWORK, parseTx, rpc, txHash, USDC, USDC_CONTRACT } from './stellar.ts';

// Trustless Work version 1 on testnet. This is the only file that knows the version.
const BASE = 'https://dev.api.trustlesswork.com';
const ESCROW = '/escrow/single-release';

export type Prepared = { unsignedXdr: string; txHash: string; expiresAt: number };
type SaveHash = (txHash: string) => Promise<unknown>;
type Sent = { txHash: string; contractId?: string };
type Stored = {
  flags: { disputed: boolean; released: boolean; resolved: boolean };
  milestones: { approved: boolean }[];
};

export function escrowApi(env: {
  apiKey: string; releaser: string; resolver: string; platform: string; fetch?: typeof fetch;
}) {
  const releaser = Keypair.fromSecret(env.releaser);
  const resolver = Keypair.fromSecret(env.resolver);

  const call = async (path: string, body: unknown) => {
    const res = await (env.fetch ?? fetch)(BASE + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': env.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status === 'FAILED') {
      throw new Error(`ESCROW_${res.status} ${JSON.stringify(data.message ?? '')} ${data.traceId ?? ''}`);
    }
    return data;
  };

  // Version 1 returns only the transaction, so we work out its hash and expiry ourselves.
  const prepare = async (path: string, body: unknown): Promise<Prepared> => {
    const { unsignedTransaction } = await call(path, body);
    const tx = parseTx(unsignedTransaction);
    return { unsignedXdr: unsignedTransaction, txHash: txHash(tx), expiresAt: Number(tx.timeBounds?.maxTime ?? 0) };
  };

  const sendSigned = async (signedXdr: string): Promise<Sent> => {
    const { contractId } = await call('/helper/send-transaction', { signedXdr });
    return { txHash: txHash(parseTx(signedXdr)), contractId };
  };

  // `save` gets the hash before anything is sent, because the answer can get lost after the money moved.
  const signAndSend = async (p: Prepared, signer: Keypair, save?: SaveHash) => {
    await save?.(p.txHash);
    const tx = parseTx(p.unsignedXdr);
    tx.sign(signer); // the XDR is signed exactly as returned
    return await sendSigned(tx.toXDR());
  };

  /** Read from the contract itself, so a slow index cannot mislead us. */
  const read = async (contractId: string) => {
    const [stored, balance] = await Promise.all([
      rpc.queryContract<{ unwrap(): Stored }>(contractId, 'get_escrow', null, NETWORK),
      rpc.queryContract<bigint>(USDC_CONTRACT, 'balance', { id: contractId }, NETWORK),
    ]);
    const { flags, milestones } = stored.result.unwrap();
    return { ...flags, approved: milestones.every((m) => m.approved), balance: Number(balance.result) / 1e7 };
  };

  return {
    read,
    sendSigned,
    /** The server deploys, so the payer signs only once. No money moves here. */
    async deploy(d: { id: string; title: string; usdc: number; seller: string; collector: string }) {
      const built = await prepare('/deployer/single-release', {
        signer: releaser.publicKey(),
        engagementId: d.id, title: d.title, description: 'Dokil deal. Paid out when the phones meet.',
        amount: d.usdc, platformFee: 0,
        roles: {
          approver: d.collector,
          serviceProvider: d.seller,
          receiver: d.seller,
          releaseSigner: releaser.publicKey(),
          disputeResolver: resolver.publicKey(),
          platformAddress: env.platform,
        },
        milestones: [{ description: 'Handed over in person' }],
        trustline: { address: USDC.getIssuer(), symbol: USDC.getCode() },
      });
      const { contractId } = await signAndSend(built, releaser);
      if (!contractId) throw new Error('NO_CONTRACT_ID');
      return contractId;
    },
    buildFund: (contractId: string, payer: string, usdc: number) =>
      prepare(`${ESCROW}/fund-escrow`, { contractId, signer: payer, amount: usdc }),
    buildApprove: (contractId: string, collector: string) =>
      prepare(`${ESCROW}/approve-milestone`, { contractId, approver: collector, milestoneIndex: '0' }),
    release: async (contractId: string, save?: SaveHash) =>
      signAndSend(await prepare(`${ESCROW}/release-funds`, { contractId, releaseSigner: releaser.publicKey() }), releaser, save),
    /**
     * Everything goes back to the payer. There is no other destination in this function on purpose.
     * Pays out the live balance, because the contract refuses any other total and anyone can add to it.
     * Can be retried after the dispute opened. Check `resolved` first, since a finished refund cannot run twice.
     */
    async refund(contractId: string, payer: string, save?: SaveHash) {
      if (!(await read(contractId)).disputed) {
        await signAndSend(await prepare(`${ESCROW}/dispute-escrow`, { contractId, signer: releaser.publicKey() }), releaser);
      }
      const { balance } = await read(contractId);
      const built = await prepare(`${ESCROW}/resolve-dispute`, {
        contractId, disputeResolver: resolver.publicKey(),
        distributions: [{ address: payer, amount: balance }],
      });
      return signAndSend(built, resolver, save);
    },
  };
}
