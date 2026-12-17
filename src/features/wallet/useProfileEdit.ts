import { api } from '../../lib/api';
import { queryClient } from '../../lib/query';
import { type Me, saveMe } from './saved';

export async function updateProfile(change: { name?: string; currency?: string }) {
  const { profile } = await api('PATCH /me', { body: change });
  const me: Me = { balance: null, pending: [], ...queryClient.getQueryData<Me>(['me']), profile };
  queryClient.setQueryData(['me'], me);
  await saveMe(me);
  void queryClient.invalidateQueries({ queryKey: ['me'] }); // an older answer may still be on its way
  return profile;
}
