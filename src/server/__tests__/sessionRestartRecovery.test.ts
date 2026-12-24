import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serverDb, hashSessionToken, type ServerUser } from '../db.ts';
import { issueSignedSessionToken, verifySignedSessionToken } from '../sessionToken.ts';
import { extractAuthUser } from '../../../server.ts';

const mkUser = (id: string): ServerUser => ({
  id,
  email: `${id}@example.org`,
  name: 'Restart Tester',
  emailVerified: true,
  firebaseUid: `fb_${id}`,
  createdAt: Date.now(),
  updatedAt: Date.now()
});

const req = (headers: Record<string, string>): any => ({ headers, ip: '127.0.0.1' });

/** Simulate a Render restart on ephemeral disk: user + session records gone. */
function wipeStore(userId: string, token: string): void {
  delete serverDb.data.users[userId];
  delete serverDb.data.sessions[hashSessionToken(token)];
  delete serverDb.data.sessions[token];
}

function cleanup(userId: string): void {
  delete serverDb.data.users[userId];
  for (const [k, s] of Object.entries(serverDb.data.sessions)) {
    if (s?.userId === userId) delete serverDb.data.sessions[k];
  }
}

test('signed session survives store wipe via cookie AND Bearer (restart-proof)', () => {
  const user = mkUser('usr_restart_cookie');
  try {
    serverDb.saveUser(user);
    const { token, claims } = issueSignedSessionToken(user);
    serverDb.recordSessionToken(token, user.id, claims.exp);
    // Hashed at rest: raw token is never a store key.
    assert.equal(serverDb.data.sessions[token], undefined);
    assert.ok(serverDb.data.sessions[hashSessionToken(token)]);

    wipeStore(user.id, token);
    const viaCookie = extractAuthUser(req({ cookie: `bandsprint_session=${token}` }));
    assert.equal(viaCookie?.user.id, user.id);
    assert.equal(viaCookie?.user.email, user.email);
    assert.equal(viaCookie?.user.firebaseUid, user.firebaseUid);

    wipeStore(user.id, token);
    const viaBearer = extractAuthUser(req({ authorization: `Bearer ${token}` }));
    assert.equal(viaBearer?.user.id, user.id);

    // Stale Bearer must not shadow a valid cookie.
    wipeStore(user.id, token);
    const both = extractAuthUser(req({
      authorization: 'Bearer stale-opaque-token',
      cookie: `bandsprint_session=${token}`
    }));
    assert.equal(both?.user.id, user.id);
  } finally { cleanup(user.id); }
});

test('partial wipe (session record survives, user record gone) still rehydrates from signed claims', () => {
  const user = mkUser('usr_partial_wipe');
  try {
    serverDb.saveUser(user);
    const { token, claims } = issueSignedSessionToken(user);
    serverDb.recordSessionToken(token, user.id, claims.exp);
    // Only the user record is lost; the session record remains. This used
    // to `continue` past signed-claims rehydration and 401 a signed-in user.
    delete serverDb.data.users[user.id];
    const auth = extractAuthUser(req({ cookie: `bandsprint_session=${token}` }));
    assert.equal(auth?.user.id, user.id);
    assert.equal(auth?.user.email, user.email);
  } finally { cleanup(user.id); }
});

test('tampered, expired and revoked signed tokens are rejected after wipe', () => {
  const user = mkUser('usr_restart_reject');
  try {
    serverDb.saveUser(user);
    const { token, claims } = issueSignedSessionToken(user);
    const tampered = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa');
    assert.equal(verifySignedSessionToken(tampered), null);
    wipeStore(user.id, token);
    assert.equal(extractAuthUser(req({ cookie: `bandsprint_session=${tampered}` })), null);

    const expired = issueSignedSessionToken(user, { expiresAt: Date.now() - 1000 });
    assert.equal(verifySignedSessionToken(expired.token), null);
    assert.equal(extractAuthUser(req({ authorization: `Bearer ${expired.token}` })), null);

    // Logout denylist: even with the store wiped of user/session, a
    // revoked jti (denylist persisted) never resurrects.
    serverDb.revokeSessionJti(claims.jti, claims.exp);
    assert.equal(extractAuthUser(req({ cookie: `bandsprint_session=${token}` })), null);
    delete serverDb.data.revokedSessionJtis?.[claims.jti];
  } finally { cleanup(user.id); }
});

test('deleteSessionsForUser epoch bump revokes pre-existing signed tokens', () => {
  const user = mkUser('usr_restart_epoch');
  try {
    serverDb.saveUser(user);
    const { token, claims } = issueSignedSessionToken(user);
    serverDb.recordSessionToken(token, user.id, claims.exp);
    serverDb.deleteSessionsForUser(user.id);
    assert.equal(extractAuthUser(req({ cookie: `bandsprint_session=${token}` })), null);
    // A token issued after the bump (fresh sign-in) works.
    const fresh = issueSignedSessionToken(serverDb.findUserById(user.id)!);
    serverDb.recordSessionToken(fresh.token, user.id, fresh.claims.exp);
    assert.equal(extractAuthUser(req({ cookie: `bandsprint_session=${fresh.token}` }))?.user.id, user.id);
  } finally { cleanup(user.id); }
});

test('legacy opaque session still authenticates (pre-upgrade cookies)', () => {
  const user = mkUser('usr_restart_legacy');
  try {
    serverDb.saveUser(user);
    const session = serverDb.createSession(user.id);
    assert.equal(extractAuthUser(req({ cookie: `bandsprint_session=${session.token}` }))?.user.id, user.id);
    assert.equal(extractAuthUser(req({ authorization: `Bearer ${session.token}` }))?.user.id, user.id);
  } finally { cleanup(user.id); }
});

test('auth routes issue signed cookie, upgrade on /session, never return token in JSON', () => {
  const routes = fs.readFileSync(new URL('../routes/authRoutes.ts', import.meta.url), 'utf8');
  assert.match(routes, /issueSignedSessionToken/);
  assert.match(routes, /Transparent upgrade/);
  assert.match(routes, /revokeSessionJti/);
  assert.ok(!routes.includes('sessionToken: session.token'));
  assert.ok(!routes.includes('createSession('));
  const render = fs.readFileSync(new URL('../../../render.yaml', import.meta.url), 'utf8');
  assert.match(render, /- key: SUPABASE_URL/);
  assert.match(render, /- key: SESSION_SECRET/);
});
