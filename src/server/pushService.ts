/**
 * Real Web Push sending (RFC 8030 + RFC 8291 aes128gcm + RFC 8292 VAPID),
 * implemented with node:crypto only — no extra dependency, stays free.
 *
 * Configured only when env provides:
 *   VAPID_PUBLIC_KEY   base64url uncompressed P-256 point (65 bytes)
 *   VAPID_PRIVATE_KEY  base64url raw P-256 private scalar (32 bytes)
 *   VAPID_SUBJECT      email or https: contact (optional; default is
 *                      the public /support page — BandSprint has no
 *                      support mailbox, so none is invented here)
 * Without them every function reports "not configured" and nothing is sent.
 */
import crypto from 'crypto';
import { isAllowedPushEndpoint } from './securityGuards.ts';

export { isAllowedPushEndpoint };

export interface PushSubscriptionRecord {
  userId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: number;
  updatedAt: number;
}

export function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}
export function fromB64url(s: string): Buffer {
  return Buffer.from(s, 'base64url');
}

export function getVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  try {
    if (fromB64url(publicKey).length !== 65 || fromB64url(privateKey).length !== 32) return null;
  } catch { return null; }
  return {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT?.trim() || 'https://band-sprint.onrender.com/support'
  };
}

export function isPushConfigured(): boolean {
  return getVapidConfig() !== null;
}

function vapidPrivateKeyObject(privateKeyB64: string, publicKeyB64: string): crypto.KeyObject {
  const pub = fromB64url(publicKeyB64);
  return crypto.createPrivateKey({
    key: {
      kty: 'EC', crv: 'P-256',
      d: privateKeyB64,
      x: b64url(pub.subarray(1, 33)),
      y: b64url(pub.subarray(33, 65))
    },
    format: 'jwk'
  });
}

/** Builds the VAPID Authorization header value for a push endpoint origin. */
export function buildVapidAuthorization(endpoint: string, nowMs: number = Date.now()): string | null {
  const cfg = getVapidConfig();
  if (!cfg) return null;
  const aud = new URL(endpoint).origin;
  const header = b64url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64url(Buffer.from(JSON.stringify({
    aud,
    exp: Math.floor(nowMs / 1000) + 12 * 60 * 60,
    sub: cfg.subject
  })));
  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key: vapidPrivateKeyObject(cfg.privateKey, cfg.publicKey),
    dsaEncoding: 'ieee-p1363'
  });
  return `vapid t=${signingInput}.${b64url(signature)}, k=${cfg.publicKey}`;
}

function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  const out: Buffer[] = [];
  let t = Buffer.alloc(0);
  let counter = 1;
  while (Buffer.concat(out).length < length) {
    t = crypto.createHmac('sha256', prk).update(Buffer.concat([t, info, Buffer.from([counter])])).digest();
    out.push(t);
    counter++;
  }
  return Buffer.concat(out).subarray(0, length);
}

/**
 * Encrypts a payload for a subscription per RFC 8291 (aes128gcm content
 * coding, RFC 8188 record format with a single record).
 */
export function encryptPushPayload(
  subscription: { keys: { p256dh: string; auth: string } },
  plaintext: string
): Buffer {
  const uaPublic = fromB64url(subscription.keys.p256dh); // 65-byte point
  const authSecret = fromB64url(subscription.keys.auth); // 16 bytes
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); // 65-byte uncompressed point
  const sharedSecret = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic
  ]);
  const ikm = hkdf(authSecret, sharedSecret, keyInfo, 32);

  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12);

  // Single record: plaintext || 0x02 (final-record delimiter), GCM tag appended.
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(plaintext, 'utf8'), Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag()
  ]);

  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16); // record size
  header.writeUInt8(asPublic.length, 20); // key id length
  return Buffer.concat([header, asPublic, ciphertext]);
}

export interface SendPushResult { ok: boolean; status?: number; gone?: boolean; error?: string }

export async function sendWebPush(
  subscription: PushSubscriptionRecord,
  payload: { title: string; body: string; url?: string; tag?: string },
  fetchImpl: typeof fetch = fetch
): Promise<SendPushResult> {
  // SSRF defence in depth: never POST to a stored endpoint that is not
  // a known push-service host, even if the row predates the allowlist
  // or was written by another path.
  if (!isAllowedPushEndpoint(subscription.endpoint)) {
    return { ok: false, error: 'PUSH_ENDPOINT_NOT_ALLOWED' };
  }
  const authorization = buildVapidAuthorization(subscription.endpoint);
  if (!authorization) return { ok: false, error: 'VAPID_NOT_CONFIGURED' };
  try {
    const body = encryptPushPayload(subscription, JSON.stringify(payload));
    const res = await fetchImpl(subscription.endpoint, {
      method: 'POST',
      // A push service must not redirect us elsewhere (SSRF via 3xx).
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: authorization,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
        Urgency: 'normal'
      },
      body: new Uint8Array(body)
    });
    return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'push delivery failed' };
  }
}

export function isValidPushSubscription(raw: any): raw is { endpoint: string; keys: { p256dh: string; auth: string } } {
  if (!raw || typeof raw !== 'object') return false;
  // Allowlist, not just https: arbitrary https endpoints are an SSRF
  // primitive (server POSTs to a client-chosen URL on test/reminder).
  if (!isAllowedPushEndpoint(raw.endpoint)) return false;
  const keys = raw.keys;
  if (!keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') return false;
  try {
    return fromB64url(keys.p256dh).length === 65 && fromB64url(keys.auth).length >= 16;
  } catch { return false; }
}

export interface ReminderScheduleRecord {
  userId: string;
  enabled: boolean;
  /** Local wall-clock "HH:MM" in `timezone`. */
  time: string;
  /** 0=Sunday … 6=Saturday, in `timezone`. Empty = every day. */
  daysOfWeek: number[];
  timezone: string;
  lastSentDateKey?: string;
  updatedAt: number;
}

export function localDateKeyAndParts(now: Date, timezone: string): { dateKey: string; hhmm: string; weekday: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short'
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    return {
      dateKey: `${get('year')}-${get('month')}-${get('day')}`,
      hhmm: `${get('hour').padStart(2, '0')}:${get('minute').padStart(2, '0')}`,
      weekday
    };
  } catch {
    return { dateKey: now.toISOString().slice(0, 10), hhmm: now.toISOString().slice(11, 16), weekday: now.getUTCDay() };
  }
}

/** Due when enabled, local time reached today, day matches, not sent today. */
export function isReminderDue(schedule: ReminderScheduleRecord, now: Date = new Date()): boolean {
  if (!schedule.enabled || !/^\d{2}:\d{2}$/.test(schedule.time)) return false;
  const local = localDateKeyAndParts(now, schedule.timezone || 'UTC');
  if (schedule.lastSentDateKey === local.dateKey) return false;
  if (schedule.daysOfWeek.length > 0 && !schedule.daysOfWeek.includes(local.weekday)) return false;
  return local.hhmm >= schedule.time;
}
