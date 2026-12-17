import { router } from 'expo-router';

/** Back to the deal page that is already open, or a new one when there is none. */
export const openDeal = (code: string) => router.dismissTo({ pathname: '/deal/[code]', params: { code } });
