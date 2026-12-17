import { useEffect } from 'react';
import { create } from 'zustand';
import { queryClient } from '../../lib/query';
import { getPublicKey } from '../../lib/wallet';
import { restoreRate } from '../rates/useRate';
import { loadDraft, loadMe } from './saved';

/** `protect-unfinished`: the name is chosen, the wallet is not ready yet. `lost`: Android cannot open the key any more. */
export type Stage = 'loading' | 'welcome' | 'protect-unfinished' | 'ready' | 'lost';

const useStore = create<{ stage: Stage }>(() => ({ stage: 'loading' }));
export const setStage = (stage: Stage) => useStore.setState({ stage });

/** Works without a connection, so the app opens straight to what it last knew. */
async function readStage(): Promise<Stage> {
  const [key, me, draft] = await Promise.all([getPublicKey(), loadMe(), loadDraft()]);
  if (me?.profile) {
    if (!key) return 'lost';
    queryClient.setQueryData(['me'], me, { updatedAt: 0 });
    await restoreRate(me.profile.currency);
    return 'ready';
  }
  return key || draft?.ready ? 'protect-unfinished' : 'welcome';
}

let started = false;

export function useStage(): Stage {
  useEffect(() => {
    if (started) return;
    started = true;
    readStage().catch(() => 'welcome' as const).then(setStage);
  }, []);
  return useStore((s) => s.stage);
}
