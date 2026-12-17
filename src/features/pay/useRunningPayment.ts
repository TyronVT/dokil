import { useQuery } from '@tanstack/react-query';
import { dropRunning, loadRunning, settleRunning, useRunningStore } from './running';

/** The latest payment whose result was not shown yet, also from before the app was closed. Follows it until it is settled. */
export function useRunningPayment() {
  const list = useRunningStore((s) => s.list);
  const payment = list.at(-1) ?? null;
  useQuery({
    queryKey: ['running'],
    refetchInterval: list.some((r) => r.status === 'pending') ? 3000 : false,
    queryFn: async () => {
      await loadRunning();
      for (const r of useRunningStore.getState().list) if (r.status === 'pending') await settleRunning(r);
      return null;
    },
  });
  return {
    payment,
    /** Call it once the result was seen. A payment that is still pending stays. */
    dismiss: () => { if (payment && payment.status !== 'pending') void dropRunning(payment.session_id); },
  };
}
