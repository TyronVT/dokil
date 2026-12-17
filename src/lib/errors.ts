import type { ErrorCode } from '../../supabase/functions/api/contract';
import { bio } from './biometry';

/** What the app itself can run into. The server's errors come with their own text. */
const TEXTS = {
  OFFLINE: "You're offline. Nothing was sent",
  UNCLEAR: "We're checking whether this went through. Don't send it again yet",
  CANCELLED: `You closed the ${bio('fingerprint', 'Face ID')} prompt. Nothing was sent`,
  FINGERPRINT: bio(
    "Your fingerprint wasn't accepted. Nothing was sent. Wait a moment, then try again",
    // After too many tries an iPhone turns Face ID off until its passcode is typed in.
    "Face ID wasn't accepted. Nothing was sent. Lock your phone, unlock it with your passcode, then try again",
  ),
  WALLET_MISSING: bio(
    "Your fingerprints changed, so this phone can't open your old wallet",
    "Face ID was set up again, so this phone can't open your old wallet",
  ),
  SERVER: 'Something went wrong. Try again in a moment',
};
type AppCode = keyof typeof TEXTS;

/**
 * `message` is written for the person holding the phone. `OFFLINE`: nothing happened. `UNCLEAR`: a request that
 * changes a payment or a deal left the phone and no answer came. `CANCELLED`: the fingerprint or Face ID prompt was closed.
 */
export class ApiError extends Error {
  constructor(public code: ErrorCode | AppCode, message = TEXTS[code as AppCode] ?? TEXTS.SERVER) {
    super(message);
  }
}

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : TEXTS.SERVER);
export const hasCode = (e: unknown, ...codes: ApiError['code'][]): e is ApiError =>
  e instanceof ApiError && codes.includes(e.code);
