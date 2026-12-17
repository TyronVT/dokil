import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type { Payment } from '../../../supabase/functions/api/contract';
import { api } from '../../lib/api';
import { queryClient } from '../../lib/query';
import { rows, supabase } from '../../lib/supabase';

const KEY = 'dokil.running.v1';
/** The network and the server refuse it after `expiresAt`. The rest is for a phone clock that is off. */
const LATE_S = 120;

/** A payment this phone sent, kept until its result was shown. `amount` is USDC, `expiresAt` is in unix seconds. */
export type RunningPayment = Pick<Payment, 'session_id' | 'to_name' | 'amount' | 'tx_hash' | 'status'> & {
  label: string; expiresAt: number;
};

export const useRunningStore = create<{ list: RunningPayment[] }>(() => ({ list: [] }));
const others = (sessionId: string) => useRunningStore.getState().list.filter((r) => r.session_id !== sessionId);

async function put(list: RunningPayment[]) {
  useRunningStore.setState({ list });
  await AsyncStorage.setItem(KEY, JSON.stringify(list));
}
let loading: Promise<void> | null = null;
/** Anything that changes the list waits for this, so a payment from the last launch is never overwritten. */
export const loadRunning = () => (loading ??= AsyncStorage.getItem(KEY).then(
  (saved) => { if (saved) useRunningStore.setState({ list: JSON.parse(saved) }); },
));

export async function keepRunning(payment: RunningPayment) {
  await loadRunning();
  await put([...others(payment.session_id), payment]);
}
export async function dropRunning(sessionId: string) {
  await loadRunning();
  await put(others(sessionId));
}
export const forgetRunning = () => useRunningStore.setState({ list: [] });

const readRow = (sessionId: string): Promise<Payment | null> =>
  rows(supabase.from('payments').select('*').eq('session_id', sessionId).maybeSingle());

/** What became of a payment, or null while nobody can tell. Never sends anything. */
export async function findPayment(sessionId: string): Promise<Payment | null> {
  const row = await readRow(sessionId);
  if (row?.status !== 'pending') return row;
  await api('GET /me'); // makes the server look the payment up on the network
  return await readRow(sessionId);
}

/** Looks a running payment up and keeps what it found. */
export async function settleRunning(payment: RunningPayment) {
  const row = await findPayment(payment.session_id);
  // The server saves a payment before it sends it. No row after the expiry means nothing was or can be sent.
  const status = row?.status ?? (Date.now() / 1000 > payment.expiresAt + LATE_S ? 'failed' : 'pending');
  if (status === 'pending' || !useRunningStore.getState().list.includes(payment)) return;
  await keepRunning({ ...payment, status });
  refreshMoney();
}

/** After money moved: the balance and the history. */
export function refreshMoney() {
  void queryClient.invalidateQueries({ queryKey: ['me'] });
  void queryClient.invalidateQueries({ queryKey: ['activity'] });
}
