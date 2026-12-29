import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  cacheControlForStaticPath,
  createStaticCompressionMiddleware,
  isCompressiblePath,
  pickContentEncoding
} from '../compression.ts';

describe('Wave 1 — static compression middleware', () => {
  let distDir: string;
  const jsBody = `console.log("${'bandsprint '.repeat(400)}");\n`;

  before(() => {
    distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bandsprint-dist-'));
    fs.mkdirSync(path.join(distDir, 'assets', 'barnaby-3d'), { recursive: true });
    fs.writeFileSync(path.join(distDir, 'assets', 'index-AbCd1234.js'), jsBody);
    fs.writeFileSync(path.join(distDir, 'assets', 'small.js'), 'x=1;');
    fs.writeFileSync(path.join(distDir, 'assets', 'barnaby-3d', 'stand.png'), Buffer.alloc(4096, 7));
    fs.writeFileSync(path.join(distDir, 'index.html'), `<html>${'shell '.repeat(400)}</html>`);
  });

  after(() => {
    fs.rmSync(distDir, { recursive: true, force: true });
  });

  function mockExchange(
    urlPath: string,
    headers: Record<string, string> = {},
    method = 'GET'
  ) {
    const resHeaders = new Map<string, string>();
    const exchange: any = {
      statusCode: 0,
      body: null as Buffer | null,
      nextCalled: false,
      req: { method, path: urlPath, headers },
      res: {
        setHeader: (name: string, value: string) => resHeaders.set(name.toLowerCase(), value),
        status: (code: number) => {
          exchange.statusCode = code;
          return exchange.res;
        },
        end: (body?: Buffer) => {
          exchange.body = body ?? null;
        }
      },
      headers: resHeaders
    };
    exchange.next = () => {
      exchange.nextCalled = true;
    };
    return exchange;
  }

  it('picks brotli over gzip and honours q=0 refusals', () => {
    assert.equal(pickContentEncoding('gzip, deflate, br'), 'br');
    assert.equal(pickContentEncoding('gzip'), 'gzip');
    assert.equal(pickContentEncoding('br;q=0, gzip'), 'gzip');
    assert.equal(pickContentEncoding('identity'), null);
    assert.equal(pickContentEncoding(undefined), null);
  });

  it('only treats text-like assets as compressible', () => {
    assert.equal(isCompressiblePath('/assets/index-abc.js'), true);
    assert.equal(isCompressiblePath('/assets/app.css'), true);
    assert.equal(isCompressiblePath('/assets/pose-v2.webp'), false);
    assert.equal(isCompressiblePath('/assets/barnaby-3d/stand.png'), false);
    assert.equal(isCompressiblePath('/audio.mp3'), false);
    assert.equal(isCompressiblePath('/font.woff2'), false);
  });

  it('serves gzip with correct headers and round-trips the body', async () => {
    const middleware = createStaticCompressionMiddleware(distDir);
    const ex = mockExchange('/assets/index-AbCd1234.js', { 'accept-encoding': 'gzip' });
    await middleware(ex.req, ex.res, ex.next);
    assert.equal(ex.nextCalled, false);
    assert.equal(ex.statusCode, 200);
    assert.equal(ex.headers.get('content-encoding'), 'gzip');
    assert.equal(ex.headers.get('vary'), 'Accept-Encoding');
    assert.match(ex.headers.get('content-type') || '', /javascript/);
    assert.equal(ex.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(zlib.gunzipSync(ex.body).toString(), jsBody);
    assert.ok(ex.body.length < Buffer.byteLength(jsBody));
  });

  it('serves brotli when offered and 304s on a matching ETag', async () => {
    const middleware = createStaticCompressionMiddleware(distDir);
    const ex = mockExchange('/assets/index-AbCd1234.js', { 'accept-encoding': 'br, gzip' });
    await middleware(ex.req, ex.res, ex.next);
    assert.equal(ex.headers.get('content-encoding'), 'br');
    assert.equal(zlib.brotliDecompressSync(ex.body).toString(), jsBody);

    const etag = ex.headers.get('etag');
    assert.ok(etag);
    const cached = mockExchange('/assets/index-AbCd1234.js', {
      'accept-encoding': 'br, gzip',
      'if-none-match': etag
    });
    await middleware(cached.req, cached.res, cached.next);
    assert.equal(cached.statusCode, 304);
    assert.equal(cached.body, null);
  });

  it('falls through for media, small files, API paths, ranges and no-encoding', async () => {
    const middleware = createStaticCompressionMiddleware(distDir);
    const cases: Array<[string, Record<string, string>, string?]> = [
      ['/assets/barnaby-3d/stand.png', { 'accept-encoding': 'gzip' }],
      ['/assets/small.js', { 'accept-encoding': 'gzip' }],
      ['/api/auth/session', { 'accept-encoding': 'gzip' }],
      ['/assets/index-AbCd1234.js', { 'accept-encoding': 'gzip', range: 'bytes=0-10' }],
      ['/assets/index-AbCd1234.js', {}],
      ['/assets/index-AbCd1234.js', { 'accept-encoding': 'gzip' }, 'POST'],
      ['/assets/missing-AbCd1234.js', { 'accept-encoding': 'gzip' }],
      ['/../server.ts', { 'accept-encoding': 'gzip' }]
    ];
    for (const [urlPath, headers, method] of cases) {
      const ex = mockExchange(urlPath, headers, method || 'GET');
      await middleware(ex.req, ex.res, ex.next);
      assert.equal(ex.nextCalled, true, `expected fall-through for ${urlPath}`);
      assert.equal(ex.body, null);
    }
  });

  it('HEAD returns headers without a body; shell HTML is no-cache', async () => {
    const middleware = createStaticCompressionMiddleware(distDir);
    const ex = mockExchange('/index.html', { 'accept-encoding': 'gzip' }, 'HEAD');
    await middleware(ex.req, ex.res, ex.next);
    assert.equal(ex.statusCode, 200);
    assert.equal(ex.body, null);
    assert.equal(ex.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
    assert.ok(Number(ex.headers.get('content-length')) > 0);
  });

  it('never synthesizes index.html for extensionless routes (real 404/SEO preserved)', async () => {
    // Takeover security 2026-12-29: extensionless paths fall through
    // to express.static / the SPA fallback, which owns the per-route
    // SEO shell and the real 404 status for unknown routes. Answering
    // here with the raw shell made unknown routes soft-404 200s.
    const middleware = createStaticCompressionMiddleware(distDir);
    for (const urlPath of ['/practice', '/definitely-not-a-page', '/']) {
      const ex = mockExchange(urlPath, {
        'accept-encoding': 'gzip',
        accept: 'text/html,application/xhtml+xml'
      });
      await middleware(ex.req, ex.res, ex.next);
      assert.equal(ex.nextCalled, true, `expected fall-through for ${urlPath}`);
      assert.equal(ex.body, null);
    }
    // A literal /index.html request is a real file and still compresses.
    const real = mockExchange('/index.html', { 'accept-encoding': 'gzip' });
    await middleware(real.req, real.res, real.next);
    assert.equal(real.nextCalled, false);
    assert.equal(real.headers.get('content-encoding'), 'gzip');
    assert.match(zlib.gunzipSync(real.body).toString(), /shell/);
  });

  it('immutable caching requires a hashed or versioned name (audit P2)', () => {
    assert.equal(
      cacheControlForStaticPath('/srv/dist/assets/index-AbCd1234.js'),
      'public, max-age=31536000, immutable'
    );
    assert.equal(
      cacheControlForStaticPath('/srv/dist/assets/pose-v2.webp'),
      'public, max-age=31536000, immutable'
    );
    // Unhashed public art must NOT be immutable for a year.
    assert.match(
      cacheControlForStaticPath('/srv/dist/assets/barnaby-3d/stand.png'),
      /max-age=604800/
    );
    assert.match(
      cacheControlForStaticPath('/srv/dist/assets/barnaby/0e0a5621c4b5394f8791f56e713c3f69.glb'),
      /max-age=604800/
    );
    assert.equal(
      cacheControlForStaticPath('/srv/dist/sw.js'),
      'no-cache, no-store, must-revalidate'
    );
  });
});
