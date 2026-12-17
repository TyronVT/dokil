import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Api } from '../../../supabase/functions/api/contract';

const ME = 'dokil.me.v1';
const DRAFT = 'dokil.draft.v1';

export type Me = Api['GET /me']['reply'];
/** What was typed during setup. `ready` means the name step is done, so the next launch opens at the fingerprint. */
export type Draft = { name: string; handle: string; currency: string; ready?: boolean };

const load = async <T>(key: string): Promise<T | null> => JSON.parse(await AsyncStorage.getItem(key) ?? 'null');
export const loadMe = () => load<Me>(ME);
export const saveMe = (me: Me) => AsyncStorage.setItem(ME, JSON.stringify(me));
export const loadDraft = () => load<Draft>(DRAFT);
export const saveDraft = (draft: Draft) => AsyncStorage.setItem(DRAFT, JSON.stringify(draft));
/** The profile is gone from the server, so the next launch has to finish the setup instead of showing it. */
export const forgetMe = () => AsyncStorage.removeItem(ME);
export const forgetDraft = () => AsyncStorage.removeItem(DRAFT);
