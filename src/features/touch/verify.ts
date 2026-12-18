import type { Api } from '../../../supabase/functions/api/contract';
import { api } from '../../lib/api';
import { hasCode } from '../../lib/errors';

/** Tells the other phone that no answer is coming. If this gets lost, that phone gives up by itself after a while. */
export const declineTouch = (sessionId: string) => {
  api('POST /touch/decline', { body: { sessionId } }).catch(() => {});
};

type Verify = Api['POST /touch/verify'];
/** A session lives 2 minutes, so a later answer could only be that it is too old. */
const KEEP_MS = 100_000;

/** Keeps the proof and asks again while the server cannot be reached, so nobody has to touch twice. */
export async function verifyTouch(read: Verify['body']): Promise<Verify['reply']> {
  for (const until = Date.now() + KEEP_MS; ; ) {
    try {
      return await api('POST /touch/verify', { body: read });
    } catch (e) {
      if (!hasCode(e, 'OFFLINE', 'SERVER') || Date.now() > until) throw e;
      await new Promise((done) => setTimeout(done, 2000));
    }
  }
}
