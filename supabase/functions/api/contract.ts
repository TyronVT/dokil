/**
 * What the app and the server say to each other. Types only and no imports, so the app can
 * `import type` it through Metro and the server can load it in Deno.
 */
export type TouchKind = 'pay' | 'release';
export type DealStatus =
  | 'draft' | 'locking' | 'locked' | 'approving' | 'releasing' | 'released'
  | 'refunding' | 'refunded' | 'cancelled';
export type PaymentStatus = 'pending' | 'success' | 'failed';

export type Profile = { id: string; handle: string; name: string; public_key: string; currency: string };
/** `rate` is USD for 1 unit of `currency`. `at` is in unix seconds. */
export type Rate = { currency: string; rate: number; at: number; source: 'Reflector' | 'Fixed' };

/** A row of `deals`, as the database, the live updates and the API all return it. */
export type Deal = {
  id: string; code: string; title: string;
  seller_id: string; payer_id: string | null; collector_id: string | null;
  seller_name: string; payer_name: string | null; collector_name: string | null;
  price_amount: number; price_currency: string;
  usdc_amount: number | null; rate: number | null; rate_at: string | null;
  meet_by: string; status: DealStatus; contract_id: string | null;
  lock_tx: string | null; approve_tx: string | null; release_tx: string | null; refund_tx: string | null;
  /** `ON_HOLD` when a dispute was opened after the approval. Otherwise the last error code, or null. */
  failure: string | null;
  created_at: string; updated_at: string;
};
/** A row of `payments`. Amounts are USDC. */
export type Payment = {
  id: string; session_id: string; from_id: string; to_id: string; from_name: string; to_name: string;
  amount: number; tx_hash: string; status: PaymentStatus; created_at: string;
};
/** What someone sees before they are part of a deal. */
export type DealPreview = Pick<Deal, 'id' | 'code' | 'title' | 'seller_name' | 'price_amount' | 'price_currency' | 'meet_by' | 'status'>;
/** A transaction the server built. It must be signed and sent before `expiresAt` (unix seconds). */
export type Prepared = { unsignedXdr: string; txHash: string; expiresAt: number };
export type TouchProof = { sessionId: string; challenge: string; mac: string };

/** Keys are `METHOD /path`. `:x` marks a path parameter. All ids are in lower-case hex or uuid form. */
export type Api = {
  'GET /handles/:handle': { body: undefined; reply: { available: boolean } };
  'POST /wallet/start': { body: { publicKey: string }; reply: { nonce: string } };
  /** `signature` is hex, over the text `Dokil wallet link\n{nonce}`. */
  'POST /wallet/finish': {
    body: { signature: string; signedTrustlineXdr: string; name: string; handle: string; currency: string };
    reply: { profile: Profile };
  };
  /** `profile` is null until the wallet is finished. `balance` is USDC read from the network. */
  'GET /me': { body: undefined; reply: { profile: Profile | null; balance: number | null; pending: Payment[] } };
  'PATCH /me': { body: { name?: string; currency?: string }; reply: { profile: Profile } };
  'GET /rates/:currency': { body: undefined; reply: Rate };

  /** `amount` is USDC. `code` is only there for `pay`, for the QR fallback. */
  'POST /touch/arm': {
    body: { kind: TouchKind; amount?: number; dealId?: string };
    reply: { sessionId: string; key: string; expiresAt: number; code?: string };
  };
  'POST /touch/verify': {
    body: TouchProof | { sessionId: string; code: string };
    reply:
      | { kind: 'pay'; sessionId: string; to: { name: string; publicKey: string }; amount: number | null }
      | { kind: 'release'; sessionId: string; deal: Deal; approval: Prepared };
  };
  /** The person who touched will not confirm. `declined` is false when there is nothing left to decline. */
  'POST /touch/decline': { body: { sessionId: string }; reply: { declined: boolean } };
  'POST /payments': { body: { sessionId: string; signedXdr: string }; reply: { payment: Payment } };

  'POST /deals': { body: { title: string; price: number; currency: string; meetBy: string }; reply: { deal: Deal } };
  /** `deal` is the full row when the caller is already part of it, otherwise null. */
  'GET /deals/code/:code': {
    body: undefined;
    reply: { preview: DealPreview; deal: Deal | null; quote: { usdc: number; rate: number; at: number } };
  };
  /** `collector` is `me` or a handle. `rateAt` is the `at` of the quote the payer saw. `funding` is null once the money is in. */
  'POST /deals/:id/lock': { body: { collector: string; rateAt: number }; reply: { deal: Deal; funding: Prepared | null } };
  'POST /deals/:id/lock/submit': { body: { signedXdr: string }; reply: { deal: Deal } };
  'POST /deals/:id/release': { body: { sessionId: string; signedXdr: string }; reply: { deal: Deal } };
  'POST /deals/:id/refund': { body: undefined; reply: { deal: Deal } };
  'POST /deals/:id/resume': { body: undefined; reply: { deal: Deal } };
  'POST /deals/:id/cancel': { body: undefined; reply: { deal: Deal } };
};

/** Every error the server answers with, as `{ code, message }`. The message is written for the person holding the phone. */
export type ErrorCode =
  | 'SIGN_IN' | 'NO_PROFILE' | 'BAD_REQUEST' | 'NOT_FOUND' | 'NOT_YOURS' | 'SERVER'
  | 'HANDLE_TAKEN' | 'HANDLE_NOT_FOUND' | 'WALLET_TAKEN' | 'BAD_SIGNATURE' | 'NONCE_EXPIRED'
  | 'RATE_MISSING' | 'RATE_OLD' | 'RATE_CHANGED'
  | 'TOUCH_INVALID' | 'TOUCH_USED' | 'TOUCH_EXPIRED'
  | 'WRONG_SIGNER' | 'WRONG_OPERATION' | 'WRONG_RECEIVER' | 'WRONG_ASSET' | 'WRONG_AMOUNT' | 'WRONG_MEMO'
  | 'UNKNOWN_TX' | 'TX_EXPIRED' | 'TX_FAILED' | 'TX_UNCLEAR' | 'LOW_BALANCE'
  | 'DEAL_STATE' | 'LOCK_IN_FLIGHT' | 'TOO_EARLY' | 'ON_HOLD' | 'ESCROW';
