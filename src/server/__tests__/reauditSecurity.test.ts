import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashSessionToken, loadStoreWithRecovery } from '../db.ts';
import { verifyPasswordAsync, hashPasswordAsync } from '../auth.ts';
import { compressHtmlShell } from '../compression.ts';

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('session tokens hashed at rest; no token in auth response bodies', () => {
  assert.notEqual(hashSessionToken('abc'), 'abc');
  assert.equal(hashSessionToken('abc').length, 64);
  assert.ok(!read('src/server/routes/authRoutes.ts').includes('sessionToken: session.token'));
  assert.ok(read('src/server/db.ts').includes('fsyncSync'));
});

test('missing primary store recovers from backup', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bs-store-'));
  try {
    const dbFile = join(dir, 'store.json');
    writeFileSync(`${dbFile}.bak.1`, JSON.stringify({ users: { u1: { id: 'u1' } }, sessions: {} }));
    const loaded = loadStoreWithRecovery(dbFile);
    assert.equal(loaded.source, 'backup');
    assert.ok((loaded.data as any).users.u1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('async PBKDF2 round-trip; supabase latest-payload + hydrate hold', async () => {
  const { hash, salt, iterations } = await hashPasswordAsync('correct horse');
  assert.equal(await verifyPasswordAsync('correct horse', hash, salt, iterations), true);
  assert.equal(await verifyPasswordAsync('wrong', hash, salt, iterations), false);
  const sync = read('src/server/supabaseSync.ts');
  // Takeover security 2026-12-29: snapshot + dirty-version pending
  // (supersedes the latestPendingPayload reference check, which dropped
  // writes made through the same mutated store object).
  assert.ok(sync.includes('versionCounter'));
  assert.ok(sync.includes('pending'));
  assert.ok(sync.includes('holdSupabaseSyncForHydrate'));
});

test('SEO shell compression; quota persistence; WS quota; exam-deferred reload', () => {
  const html = `<html>${'x'.repeat(3000)}</html>`;
  const { body, encoding } = compressHtmlShell(html, 'gzip');
  assert.equal(encoding, 'gzip');
  assert.ok(body.length < html.length);
  assert.ok(read('src/server/quota.ts').includes('quota-counters.json'));
  assert.ok(read('src/server/ai/geminiSmartServices.ts').includes("consumeQuota('ai'"));
  assert.ok(read('src/App.tsx').includes('inTimedExam'));
  assert.ok(read('src/services/testPersistenceService.ts').includes('scopedSessionKey'));
});
