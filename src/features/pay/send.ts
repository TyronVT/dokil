import type { Payment } from '../../../supabase/functions/api/contract';
import { api } from '../../lib/api';
import { ApiError, hasCode } from '../../lib/errors';
import { buildPayment, rpc, toHex } from '../../lib/stellar';
import { getPublicKey } from '../../lib/wallet';
import { signWith } from '../wallet/sign';
import { dropRunning, findPayment, keepRunning, loadRunning, refreshMoney, useRunningStore } from './running';

type Order = { sessionId: string; to: { name: string; publicKey: string }; usdc: number; label: string };

/** Looks for a few seconds. `UNCLEAR` when there is still no trace: it stays saved and Home goes on looking. */
async function lookUp(sessionId: string): Promise<Payment> {
  for (let tries = 0; tries < 4; tries++) {
    if (tries) await new Promise((done) => setTimeout(done, 2000));
    const found = await findPayment(sessionId).catch(() => null);
    if (found && (found.status !== 'pending' || tries === 3)) return found;
  }
  throw new ApiError('UNCLEAR');
}

/** The result can be `pending` or `failed`. Never sends the same order twice. */
export async function sendPayment(order: Order): Promise<Payment> {
  const { sessionId, to, usdc, label } = order;
  await loadRunning();
  const running = useRunningStore.getState().list.some((r) => r.session_id === sessionId && r.status !== 'failed');
  return running ? await settle(() => lookUp(sessionId), sessionId) : await start({ sessionId, to, usdc, label });
}

async function start({ sessionId, to, usdc, label }: Order) {
  const publicKey = await getPublicKey();
  if (!publicKey) throw new ApiError('WALLET_MISSING');
  const from = await rpc.getAccount(publicKey).catch(() => {
    throw new ApiError('OFFLINE', "We can't reach the network. Nothing was sent. Check your connection, then try again");
  });
  // Built after the fingerprint, so its two minutes start then.
  const tx = await signWith(`Send ${label} to ${to.name}`, async (pair) => {
    const built = await buildPayment({ from, to: to.publicKey, amount: usdc.toFixed(7), sessionId });
    built.sign(pair);
    return built;
  });
  // Saved before it is sent. If the answer is lost, this is how the next launch finds it.
  await keepRunning({
    session_id: sessionId, to_name: to.name, amount: usdc, tx_hash: toHex(tx.hash()), status: 'pending', label,
    expiresAt: Number(tx.timeBounds!.maxTime),
  });
  return await settle(async () => {
    try {
      return (await api('POST /payments', { body: { sessionId, signedXdr: tx.toXDR() } })).payment;
    } catch (e) {
      // `SERVER` can also come after the payment was sent.
      if (hasCode(e, 'UNCLEAR', 'SERVER')) return await lookUp(sessionId);
      throw e;
    }
  }, sessionId);
}

/** Forgets the saved payment once the person gets a definite answer. */
async function settle(run: () => Promise<Payment>, sessionId: string) {
  try {
    const payment = await run();
    if (payment.status !== 'pending') await dropRunning(sessionId);
    return payment;
  } catch (e) {
    if (!hasCode(e, 'UNCLEAR')) await dropRunning(sessionId);
    throw e;
  } finally {
    refreshMoney();
  }
}
