import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase C2 — favicon.ico and manifest.json resolve', () => {
  it('/favicon.ico serves the existing PNG app icon (no binary .ico in repo)', () => {
    const buf = fs.readFileSync(path.join(repoRoot, 'public/icon-192.png'));
    assert.ok(buf.length > 512, 'icon-192.png has substance');
    // PNG magic bytes
    assert.deepEqual([...buf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    const server = read('server.ts');
    assert.match(server, /icon-192\.png/);
  });

  it('server routes /favicon.ico and /manifest.json before the SPA fallback', () => {
    const server = read('server.ts');
    assert.match(server, /app\.get\('\/favicon\.ico'/);
    assert.match(server, /app\.get\('\/manifest\.json'/);
    assert.match(server, /image\/png/);
    // manifest.json serves the webmanifest (single source, no duplicate)
    assert.match(server, /manifest\.webmanifest/);
    const routeIdx = server.indexOf("app.get('/manifest.json'");
    const fallbackIdx = server.indexOf("app.get('*'");
    assert.ok(routeIdx > -1 && fallbackIdx > routeIdx, 'routes registered before SPA fallback');
  });

  it('index.html still references favicon.svg and manifest.webmanifest', () => {
    const html = read('index.html');
    assert.match(html, /href="\/favicon\.svg"/);
    assert.match(html, /href="\/favicon\.ico"/);
    assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  });
});
