import { useQuery } from '@tanstack/react-query';
import { api, errorText } from '../../lib/api';
import { queryClient } from '../../lib/query';
import { useRate } from '../rates/useRate';
import { forgetMe, type Me, saveDraft, saveMe } from './saved';
import { setStage, useStage } from './useStage';

async function fetchMe(): Promise<Me> {
  const reply = await api('GET /me');
  const last = queryClient.getQueryData<Me>(['me']);
  if (!reply.profile) {
    // The server does not know this phone any more. The key is still here, so the setup can link it again.
    if (last?.profile) await saveDraft({ name: last.profile.name, handle: last.profile.handle, currency: last.profile.currency, ready: true });
    await forgetMe();
    setStage('protect-unfinished');
    return reply;
  }
  const me = { ...reply, balance: reply.balance ?? last?.balance ?? null }; // null when the network could not be read
  await saveMe(me);
  return me;
}

/** The last known values first, then the current ones. `rate` is USD for 1 unit of the profile's currency. */
export function useMe() {
  const ready = useStage() === 'ready';
  const me = useQuery({
    queryKey: ['me'],
    queryFn: fetchMe,
    enabled: ready,
    refetchInterval: (query) => (query.state.data?.pending.length ? 5000 : false),
  });
  const profile = me.data?.profile ?? null;
  const rate = useRate(profile?.currency);
  return {
    profile,
    balance: me.data?.balance ?? null,
    pending: me.data?.pending ?? [],
    rate: rate.rate,
    loading: me.isLoading || rate.loading,
    error: me.error ? errorText(me.error)
      : profile && me.data?.balance === null && !me.isFetching ? "We can't read your balance right now. Try again in a moment"
      : rate.error,
    /** There is no usable rate for this currency, though the server can be reached. */
    noRate: rate.missing,
    refetch: () => {
      void me.refetch();
      if (profile) rate.refetch();
    },
  };
}
