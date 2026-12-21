import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const server = fs.readFileSync(path.join(repoRoot, 'server.ts'), 'utf8');

describe('Phase C3 — production security headers', () => {
  it('sets HSTS, nosniff, frame options and referrer policy explicitly', () => {
    assert.match(server, /'Strict-Transport-Security', 'max-age=31536000; includeSubDomains'/);
    assert.match(server, /'X-Content-Type-Options', 'nosniff'/);
    assert.match(server, /'X-Frame-Options', 'SAMEORIGIN'/);
    assert.match(server, /'Referrer-Policy', 'strict-origin-when-cross-origin'/);
  });

  it('Permissions-Policy keeps mic/camera for the app itself, disables the rest', () => {
    assert.match(server, /'Permissions-Policy'/);
    assert.match(server, /microphone=\(self\)/);
    assert.match(server, /camera=\(self\)/);
    assert.match(server, /geolocation=\(\)/);
  });

  it('CSP remains Report-Only by default (enforcing is a separate decision)', () => {
    assert.match(server, /ENFORCE_CSP === 'true'/);
    assert.match(server, /'Content-Security-Policy-Report-Only'/);
    assert.match(server, /frame-ancestors 'self'/);
  });

  it('header middleware runs before routes and static serving', () => {
    const headerIdx = server.indexOf("'Strict-Transport-Security'");
    const healthIdx = server.indexOf("'/healthz'");
    const staticIdx = server.indexOf('express.static');
    assert.ok(headerIdx > -1 && healthIdx > headerIdx);
    assert.ok(staticIdx > headerIdx);
  });
});
