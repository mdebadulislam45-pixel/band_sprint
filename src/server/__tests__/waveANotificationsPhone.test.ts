import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  buildBarnabyReminder,
  defaultNotificationPrefs,
  isQuietHour,
  reminderBlockReason,
  sanitizeNotificationPrefs,
  urlBase64ToUint8Array
} from '../../utils/notificationCenter';
import {
  buildVapidAuthorization,
  encryptPushPayload,
  fromB64url,
  b64url,
  isPushConfigured,
  isValidPushSubscription
} from '../pushService.ts';
import { normalizeBangladeshPhone } from '../auth.ts';

const repoRoot = path.resolve(process.cwd());

describe('Wave A notification prefs', () => {
  it('quiet hours wrap past midnight', () => {
    const prefs = defaultNotificationPrefs(); // 23:00-07:00
    assert.equal(isQuietHour(prefs, new Date(2026, 11, 24, 23, 30)), true);
    assert.equal(isQuietHour(prefs, new Date(2026, 11, 24, 6, 59)), true);
    assert.equal(isQuietHour(prefs, new Date(2026, 11, 24, 12, 0)), false);
    assert.equal(isQuietHour({ ...prefs, quietHoursEnabled: false }, new Date(2026, 11, 24, 23, 30)), false);
  });

  it('category, quiet and cap gates block reminders', () => {
    const noon = new Date(2026, 11, 24, 12, 0);
    const prefs = defaultNotificationPrefs();
    assert.equal(reminderBlockReason(prefs, 'streak', noon), null);
    assert.equal(
      reminderBlockReason({ ...prefs, categories: { ...prefs.categories, streak: false } }, 'streak', noon),
      'category-off'
    );
    assert.equal(reminderBlockReason(prefs, 'streak', new Date(2026, 11, 24, 23, 30)), 'quiet-hours');
    assert.equal(
      reminderBlockReason({ ...prefs, maxPerDay: 2, sentLog: { '2026-12-24': 2 } }, 'streak', noon),
      'daily-cap'
    );
  });

  it('Barnaby reminder uses real facts and honours toggles; null when nothing to say', () => {
    const noon = new Date(2026, 11, 24, 12, 0);
    const prefs = defaultNotificationPrefs();
    const facts = { streakDays: 5, remainingTasks: 2, totalTasks: 4, dueReviewCount: 0, daysUntilExam: null, targetBand: 7.5 };
    const r = buildBarnabyReminder(prefs, facts, noon);
    assert.ok(r && r.category === 'streak' && /5-day streak/.test(r.title));
    const exam = buildBarnabyReminder(prefs, { ...facts, daysUntilExam: 3 }, noon);
    assert.ok(exam && exam.category === 'examCountdown' && /3 days/.test(exam.title));
    const none = buildBarnabyReminder(prefs, { streakDays: 0, remainingTasks: 0, totalTasks: 4, dueReviewCount: 0, daysUntilExam: null }, noon);
    assert.equal(none, null);
    const quiet = buildBarnabyReminder(prefs, facts, new Date(2026, 11, 24, 23, 30));
    assert.equal(quiet, null);
  });

  it('sanitizes hostile prefs', () => {
    const clean = sanitizeNotificationPrefs({ maxPerDay: 999, quietStart: '99:99', sentLog: { '2026-12-24': 3, evil: 5 } });
    assert.equal(clean.maxPerDay, 6);
    assert.equal(clean.quietStart, '23:00');
    assert.deepEqual(clean.sentLog, { '2026-12-24': 3 });
  });

  it('urlBase64ToUint8Array decodes a VAPID key', () => {
    const key = crypto.randomBytes(65).toString('base64url');
    assert.equal(urlBase64ToUint8Array(key).length, 65);
  });
});

describe('Wave A web push crypto', () => {
  it('is honestly unconfigured without VAPID env', () => {
    const savedPub = process.env.VAPID_PUBLIC_KEY;
    const savedPriv = process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    try {
      assert.equal(isPushConfigured(), false);
      assert.equal(buildVapidAuthorization('https://push.example.com/x'), null);
    } finally {
      if (savedPub) process.env.VAPID_PUBLIC_KEY = savedPub;
      if (savedPriv) process.env.VAPID_PRIVATE_KEY = savedPriv;
    }
  });

  it('VAPID JWT verifies against the public key', () => {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const pub = ecdh.getPublicKey();
    const priv = ecdh.getPrivateKey();
    process.env.VAPID_PUBLIC_KEY = b64url(pub);
    process.env.VAPID_PRIVATE_KEY = b64url(priv);
    process.env.VAPID_SUBJECT = 'mailto:test@bandsprint.app';
    try {
      const auth = buildVapidAuthorization('https://fcm.googleapis.com/fcm/send/abc');
      assert.ok(auth && auth.startsWith('vapid t='));
      const jwt = auth!.slice('vapid t='.length).split(',')[0];
      const [h, p, sig] = jwt.split('.');
      const payload = JSON.parse(fromB64url(p).toString());
      assert.equal(payload.aud, 'https://fcm.googleapis.com');
      assert.ok(payload.exp > Math.floor(Date.now() / 1000));
      const keyObj = crypto.createPublicKey({
        key: { kty: 'EC', crv: 'P-256', x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33, 65)) },
        format: 'jwk'
      });
      const ok = crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: keyObj, dsaEncoding: 'ieee-p1363' }, fromB64url(sig));
      assert.equal(ok, true);
    } finally {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      delete process.env.VAPID_SUBJECT;
    }
  });

  it('aes128gcm payload decrypts with the receiver keys (RFC 8291)', () => {
    // Receiver (browser) keys
    const ua = crypto.createECDH('prime256v1');
    ua.generateKeys();
    const uaPublic = ua.getPublicKey();
    const authSecret = crypto.randomBytes(16);
    const subscription = { keys: { p256dh: b64url(uaPublic), auth: b64url(authSecret) } };
    assert.equal(isValidPushSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...subscription }), true);
    // SSRF allowlist (2026-12-31): arbitrary https hosts are rejected.
    assert.equal(isValidPushSubscription({ endpoint: 'https://push.example.com/1', ...subscription }), false);
    assert.equal(isValidPushSubscription({ endpoint: 'http://insecure.example.com', ...subscription }), false);

    const body = encryptPushPayload(subscription, JSON.stringify({ title: 'Barnaby', body: 'Sprint time' }));
    const salt = body.subarray(0, 16);
    const idLen = body[20];
    const asPublic = body.subarray(21, 21 + idLen);
    const ciphertext = body.subarray(21 + idLen);

    const hkdf = (saltB: Buffer, ikm: Buffer, info: Buffer, len: number) => {
      const prk = crypto.createHmac('sha256', saltB).update(ikm).digest();
      const out: Buffer[] = [];
      let t = Buffer.alloc(0);
      let c = 1;
      while (Buffer.concat(out).length < len) {
        t = crypto.createHmac('sha256', prk).update(Buffer.concat([t, info, Buffer.from([c])])).digest();
        out.push(t); c++;
      }
      return Buffer.concat(out).subarray(0, len);
    };
    const shared = ua.computeSecret(asPublic);
    const ikm = hkdf(authSecret, shared, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
    const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
    const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
    const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
    const plain = Buffer.concat([
      decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
      decipher.final()
    ]);
    assert.equal(plain[plain.length - 1], 2); // final-record delimiter
    assert.deepEqual(JSON.parse(plain.subarray(0, plain.length - 1).toString()), { title: 'Barnaby', body: 'Sprint time' });
  });
});

describe('Wave A phone registration', () => {
  it('normalizes BD numbers to +880 and rejects invalid prefixes', () => {
    assert.equal(normalizeBangladeshPhone('01712-345678').e164, '+8801712345678');
    assert.equal(normalizeBangladeshPhone('+880 1912 345678').e164, '+8801912345678');
    assert.equal(normalizeBangladeshPhone('8801712345678').e164, '+8801712345678');
    assert.equal(normalizeBangladeshPhone('01212345678').valid, false);
    assert.equal(normalizeBangladeshPhone('0171234567').valid, false);
  });

  it('register + save endpoints require consent and never fake verification', () => {
    const routes = fs.readFileSync(path.join(repoRoot, 'src/server/routes/authRoutes.ts'), 'utf8');
    assert.match(routes, /PHONE_CONSENT_REQUIRED/);
    assert.match(routes, /router\.post\('\/phone\/save'/);
    assert.match(routes, /router\.delete\('\/phone'/);
    const registerBlock = routes.slice(routes.indexOf("router.post('/register'"), routes.indexOf("router.post('/login'"));
    assert.match(registerBlock, /isPhoneVerified: false/);
    assert.doesNotMatch(registerBlock, /isPhoneVerified: true/);
  });

  it('push handler + settings UI are wired honestly', () => {
    const handler = fs.readFileSync(path.join(repoRoot, 'public/push-handler.js'), 'utf8');
    assert.match(handler, /addEventListener\('push'/);
    assert.match(handler, /notificationclick/);
    const vite = fs.readFileSync(path.join(repoRoot, 'vite.config.ts'), 'utf8');
    assert.match(vite, /importScripts: \['\/push-handler\.js'\]/);
    const panel = fs.readFileSync(path.join(repoRoot, 'src/components/reminders/NotificationSettingsPanel.tsx'), 'utf8');
    assert.match(panel, /Server push is not switched on yet/);
    const profile = fs.readFileSync(path.join(repoRoot, 'src/components/pages/ProfilePage.tsx'), 'utf8');
    assert.match(profile, /NotificationSettingsPanel/);
    assert.match(profile, /PhoneNumberCard/);
  });
});
