import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('BandSprint logo (2026-12-29)', () => {
  it('favicon/logo/mark are flat brand colour — no gradient, glow or sparkle', () => {
    for (const rel of ['public/favicon.svg', 'public/logo.svg', 'public/logo-mark.svg']) {
      const svg = read(rel);
      assert.doesNotMatch(svg, /linearGradient|radialGradient|filter|#1E40AF|#93C5FD/i, rel);
      assert.match(svg, /#0F4C45/, rel);
      assert.match(svg, /#F4A62A/, rel);
      // The B-arrow geometry, shared with the component and generator.
      assert.match(svg, /M88 44h62l48 40-48 40H88Z/, rel);
      assert.match(svg, /M88 132h70l50 40-50 40H88Z/, rel);
    }
  });

  it('in-app mark uses the same geometry and palette', () => {
    const mark = read('src/components/common/BandSprintMark.tsx');
    assert.match(mark, /M88 44h62l48 40-48 40H88Z/);
    assert.match(mark, /M88 132h70l50 40-50 40H88Z/);
    assert.match(mark, /#0F4C45/);
    assert.match(mark, /#F4A62A/);
    assert.doesNotMatch(mark, /linearGradient|radialGradient/);
  });

  it('manifest offers the SVG icon plus PNG fallbacks', () => {
    const vite = read('vite.config.ts');
    assert.match(vite, /src: '\/favicon\.svg\?v=3'[\s\S]*?type: 'image\/svg\+xml'/);
    assert.match(vite, /bandsprint-maskable-512-v3\.png/);
    // Manifest is generated from vite.config.ts (single source);
    // no hand-written public/manifest.webmanifest duplicate.
    assert.equal(fs.existsSync(path.join(repoRoot, 'public/manifest.webmanifest')), false);
    assert.match(vite, /purpose: 'maskable'/);
    assert.match(vite, /sizes: '512x512'/);
  });

  it('icon generator writes real PNGs at the declared sizes', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-icons-'));
    execFileSync('node', ['scripts/generateIcons.mjs', out], { cwd: repoRoot });
    const expected: Array<[string, number]> = [
      ['pwa-192x192.png', 192],
      ['pwa-512x512.png', 512],
      ['pwa-maskable-512x512.png', 512],
      ['apple-touch-icon.png', 180],
      ['icon-192.png', 192],
      ['icon-512.png', 512],
    ];
    for (const [name, size] of expected) {
      const buf = fs.readFileSync(path.join(out, name));
      assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], name);
      assert.equal(buf.readUInt32BE(16), size, `${name} width`);
      assert.equal(buf.readUInt32BE(20), size, `${name} height`);
      assert.ok(buf.length > 512, `${name} has substance`);
    }
    fs.rmSync(out, { recursive: true, force: true });
  });
});
