import type { Context } from 'npm:hono@4.13.27';
import type { ContentfulStatusCode } from 'npm:hono@4.13.27/utils/http-status';
import type { ErrorCode } from '../contract.ts';

const ERRORS: Record<ErrorCode, [ContentfulStatusCode, string]> = {
  SIGN_IN: [401, 'Open the app again to sign in.'],
  NO_PROFILE: [403, 'Finish setting up your wallet first.'],
  BAD_REQUEST: [400, 'Something in that request was not right. Check it and try again.'],
  NOT_FOUND: [404, "We couldn't find that. Check the code and try again."],
  NOT_YOURS: [403, "This isn't yours to do. Check who is on the deal."],
  SERVER: [500, 'Something went wrong on our side. Try again in a moment.'],
  HANDLE_TAKEN: [409, 'Someone already has that handle. Pick another one.'],
  HANDLE_NOT_FOUND: [404, 'Nobody has that handle. Check the spelling.'],
  WALLET_TAKEN: [409, 'This wallet already belongs to another account.'],
  BAD_SIGNATURE: [400, "We couldn't confirm this wallet is yours. Try again."],
  NONCE_EXPIRED: [409, 'Setup took too long. Try again.'],
  RATE_MISSING: [503, "There's no exchange rate for this currency right now. Try again later."],
  RATE_OLD: [503, 'The exchange rate is over an hour old. Try again later.'],
  RATE_CHANGED: [409, 'The exchange rate changed. Look at the new amount, then lock it again.'],
  TOUCH_INVALID: [400, "That touch didn't check out. Hold the phones together again."],
  TOUCH_USED: [409, 'That touch was already used. Hold the phones together again.'],
  TOUCH_EXPIRED: [409, 'That touch is too old. Hold the phones together again.'],
  WRONG_SIGNER: [400, 'This was confirmed with a different wallet. Nothing was sent.'],
  WRONG_OPERATION: [400, "This isn't what we expected to send. Nothing was sent."],
  WRONG_RECEIVER: [400, "This doesn't go to the person you touched. Nothing was sent."],
  WRONG_ASSET: [400, 'This is the wrong kind of money. Nothing was sent.'],
  WRONG_AMOUNT: [400, "The amount isn't the one that was asked for. Nothing was sent."],
  WRONG_MEMO: [400, "This doesn't belong to that touch. Nothing was sent."],
  UNKNOWN_TX: [400, "We don't recognise this confirmation. Nothing was sent. Try again."],
  TX_EXPIRED: [409, 'That took too long, so nothing was sent. Try again.'],
  TX_FAILED: [409, "The network didn't accept this. Nothing was sent. Try again."],
  TX_UNCLEAR: [503, "We're checking whether this went through. Don't send it again yet."],
  LOW_BALANCE: [409, "You don't have enough money for this. Nothing was sent."],
  DEAL_STATE: [409, 'This deal has moved on. Open it again to see where it is.'],
  LOCK_IN_FLIGHT: [409, 'The money may still be on its way. Try again in two minutes.'],
  TOO_EARLY: [409, "You can take the money back after the meet-by time."],
  ON_HOLD: [409, 'This deal is on hold. A person has to settle it.'],
  ESCROW: [502, "The escrow service didn't answer as expected. Try again in a moment."],
};

export class ApiError extends Error {
  constructor(public code: ErrorCode) {
    super(code);
  }
}
/** Stops the request. The answer is `{ code, message }` with the text above. */
export function fail(code: ErrorCode): never {
  throw new ApiError(code);
}

/** Library code throws plain errors. One whose message is a known code keeps it, the rest are logged. */
export function onError(error: Error, c: Context) {
  let code: ErrorCode = 'SERVER';
  if (Object.hasOwn(ERRORS, error.message)) code = error.message as ErrorCode;
  else {
    if (error.message.startsWith('ESCROW_')) code = 'ESCROW';
    console.error(c.req.method, c.req.path, error.message);
  }
  const [status, message] = ERRORS[code];
  return c.json({ code, message }, status);
}

/** The JSON body with every field still unchecked. */
export async function readBody<T>(c: Context): Promise<{ [K in keyof T]?: unknown }> {
  const body = await c.req.json().catch(() => null);
  return body && typeof body === 'object' ? body : fail('BAD_REQUEST');
}
