const enc = new TextEncoder();
export const fromHex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));
export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

async function hmac(key: Uint8Array, ...parts: Uint8Array[]): Promise<Uint8Array> {
  const data = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { data.set(p, at); at += p.length; }
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/** The per-session key is derived, so nothing secret is stored in the database. */
export const sessionKey = (master: Uint8Array, sessionId: string) =>
  hmac(master, enc.encode('dokil-session-key-v1'), fromHex(sessionId));

/** For the QR fallback on direct payments. Works only while the session is armed. */
export const qrCode = async (master: Uint8Array, sessionId: string) =>
  toHex((await hmac(master, enc.encode('dokil-qr-v1'), fromHex(sessionId))).slice(0, 12));

export async function verifyTouch(
  master: Uint8Array, p: { sessionId: string; challenge: string; mac: string },
): Promise<boolean> {
  if (!/^[0-9a-f]{32}$/.test(p.sessionId) || !/^[0-9a-f]{64}$/.test(p.challenge) || !/^[0-9a-f]{64}$/.test(p.mac)) return false;
  const key = await sessionKey(master, p.sessionId);
  const want = await hmac(key, enc.encode('dokil-touch-v1'), fromHex(p.sessionId), fromHex(p.challenge));
  const got = fromHex(p.mac);
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= want[i] ^ got[i];
  return diff === 0;
}
