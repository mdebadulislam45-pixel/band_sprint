/**
 * Static-asset compression (Wave 1 speed).
 *
 * There was no compression in code: express.static served JS/CSS raw
 * (~880 KB gz worth of payload sent uncompressed if the edge did not
 * gzip). No new npm dependency is used — node:zlib gzip/brotli with an
 * in-memory cache, so each file is compressed once per deploy/process.
 *
 * Scope guardrails:
 * - Only GET/HEAD for files that actually exist under the dist dir.
 * - /api/, /__ and /dev/ paths are never touched (API/SSE/WS safe; WS
 *   upgrades do not pass through Express middleware at all).
 * - Already-compressed media (png/jpg/webp/mp3/woff2/…) is skipped and
 *   falls through to express.static untouched.
 * - Small files (< threshold) fall through uncompressed.
 * - Range requests fall through (express.static handles them).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';

const gzipAsync = promisify(zlib.gzip);
const brotliAsync = promisify(zlib.brotliCompress);

export type ContentEncoding = 'br' | 'gzip';

const COMPRESSIBLE_CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

export function isCompressiblePath(filePath: string): boolean {
  return path.extname(filePath).toLowerCase() in COMPRESSIBLE_CONTENT_TYPES;
}

/**
 * Pick an encoding from Accept-Encoding, honouring q=0 refusals.
 * Brotli wins when offered (smaller); gzip otherwise.
 */
export function pickContentEncoding(
  acceptEncoding: string | undefined
): ContentEncoding | null {
  if (!acceptEncoding) return null;
  const offered = new Map<string, number>();
  for (const part of acceptEncoding.split(',')) {
    const [name, ...params] = part.trim().split(';');
    if (!name) continue;
    let q = 1;
    for (const param of params) {
      const match = param.trim().match(/^q=([0-9.]+)$/);
      if (match) q = Number.parseFloat(match[1]);
    }
    offered.set(name.trim().toLowerCase(), q);
  }
  const allows = (encoding: string) =>
    (offered.get(encoding) ?? offered.get('*') ?? 0) > 0;
  if (allows('br')) return 'br';
  if (allows('gzip')) return 'gzip';
  return null;
}

/**
 * Cache policy for a static file, shared by the compression middleware
 * and express.static's setHeaders so the two can never diverge.
 *
 * Wave 1 fix (audit P2): immutable 1y caching used to apply to every
 * /assets/* path, including unhashed public art (Barnaby PNGs/GLB), so a
 * replaced pose never reached returning users. Immutable now requires a
 * content-hashed or explicitly versioned filename; unhashed art gets a
 * week plus stale-while-revalidate.
 */
export function cacheControlForStaticPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const base = normalized.split('/').pop() || '';
  if (
    normalized.endsWith('.html') ||
    normalized.endsWith('/sw.js') ||
    normalized.endsWith('/manifest.webmanifest')
  ) {
    return 'no-cache, no-store, must-revalidate';
  }
  const isVersionedName =
    /-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(base) || /-v\d+\.[a-z0-9]+$/i.test(base);
  // Brand icons: versioned names (bandsprint-192-v3.png) are immutable;
  // unversioned logo/favicon/manifest URLs must revalidate, or an
  // installed PWA / browser keeps the old logo from cache forever.
  if (/^(?:favicon|logo|logo-mark|apple-touch-icon|pwa-|icon-|bandsprint-)/i.test(base)) {
    return isVersionedName
      ? 'public, max-age=31536000, immutable'
      : 'no-cache, must-revalidate';
  }
  if (normalized.includes('/assets/') && isVersionedName) {
    return 'public, max-age=31536000, immutable';
  }
  if (normalized.includes('/assets/')) {
    return 'public, max-age=604800, stale-while-revalidate=86400';
  }
  return 'public, max-age=86400';
}

export interface StaticCompressionOptions {
  /** Minimum file size in bytes worth compressing. Default 1024. */
  thresholdBytes?: number;
  /** Cap on total cached compressed bytes. Default 32 MiB. */
  maxCacheBytes?: number;
}

export function createStaticCompressionMiddleware(
  distPath: string,
  options: StaticCompressionOptions = {}
) {
  const thresholdBytes = options.thresholdBytes ?? 1024;
  const maxCacheBytes = options.maxCacheBytes ?? 32 * 1024 * 1024;
  const root = path.resolve(distPath);
  // key -> compressed body; Map order doubles as eviction order.
  const cache = new Map<string, Buffer>();
  let cacheBytes = 0;

  const cacheGet = (key: string): Buffer | undefined => {
    const hit = cache.get(key);
    if (hit) {
      // Refresh recency.
      cache.delete(key);
      cache.set(key, hit);
    }
    return hit;
  };

  const cacheSet = (key: string, body: Buffer) => {
    if (body.length > maxCacheBytes) return;
    const existing = cache.get(key);
    if (existing) cacheBytes -= existing.length;
    cache.set(key, body);
    cacheBytes += body.length;
    while (cacheBytes > maxCacheBytes && cache.size > 1) {
      const oldestKey = cache.keys().next().value as string;
      const oldest = cache.get(oldestKey);
      if (!oldest) break;
      cache.delete(oldestKey);
      cacheBytes -= oldest.length;
    }
  };

  return async function staticCompression(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const urlPath = (req.path || '/').split('?')[0];
      if (
        urlPath.startsWith('/api/') ||
        urlPath.startsWith('/__') ||
        urlPath.startsWith('/dev/')
      ) {
        return next();
      }
      if (req.headers.range) return next();
      if (/\bno-transform\b/i.test(req.headers['cache-control'] || '')) return next();
      // Serve ONLY real files (takeover security 2026-12-29). This
      // middleware previously synthesized '/index.html' for every
      // extensionless path and answered 200 with the raw shell, which
      // bypassed the SPA fallback entirely: unknown routes became
      // soft-404 200s and known routes lost their per-route SEO shell
      // (title/description/canonical/OG from renderSeoShell, compressed
      // there via compressHtmlShell). Extensionless paths — including
      // '/' and app routes — now fall through to express.static / the
      // SPA fallback, which owns status + SEO. A literal '/index.html'
      // request is a real file and is still compressed here.
      const effectivePath = urlPath;
      if (!isCompressiblePath(effectivePath)) return next();

      let decoded: string;
      try {
        decoded = decodeURIComponent(effectivePath);
      } catch {
        return next();
      }
      const filePath = path.resolve(root, `.${decoded}`);
      if (filePath !== root && !filePath.startsWith(root + path.sep)) return next();

      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(filePath);
      } catch {
        return next();
      }
      if (!stat.isFile() || stat.size < thresholdBytes) return next();

      // The response varies by Accept-Encoding even when we end up
      // serving identity via express.static.
      res.setHeader('Vary', 'Accept-Encoding');

      const encoding = pickContentEncoding(req.headers['accept-encoding']);
      if (!encoding) return next();

      const etag = `W/"${stat.size}-${Math.round(stat.mtimeMs)}-${encoding}"`;
      const cacheControl = cacheControlForStaticPath(filePath);
      res.setHeader('Content-Type', COMPRESSIBLE_CONTENT_TYPES[path.extname(filePath).toLowerCase()]);
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Cache-Control', cacheControl);
      if (cacheControl.startsWith('no-cache')) {
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      res.setHeader('ETag', etag);
      res.setHeader('Last-Modified', stat.mtime.toUTCString());

      if (req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
      }

      const cacheKey = `${filePath}|${stat.size}|${Math.round(stat.mtimeMs)}|${encoding}`;
      let body = cacheGet(cacheKey);
      if (!body) {
        const raw = await fs.promises.readFile(filePath);
        body =
          encoding === 'br'
            ? await brotliAsync(raw, {
                params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 }
              })
            : await gzipAsync(raw, { level: 6 });
        cacheSet(cacheKey, body);
      }

      res.setHeader('Content-Length', String(body.length));
      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }
      res.status(200).end(body);
    } catch (err) {
      next(err as Error);
    }
  };
}

const shellCache = new Map<string, Buffer>();
/** Compress the per-route SEO shell (it bypassed static compression). */
export function compressHtmlShell(html: string, acceptEncoding: string | undefined): { body: Buffer; encoding: ContentEncoding | null } {
  const encoding = pickContentEncoding(acceptEncoding);
  if (!encoding || html.length < 1024) return { body: Buffer.from(html, 'utf8'), encoding: null };
  const key = `${encoding}:${html.length}:${html.slice(0, 128)}:${html.slice(-128)}`;
  const hit = shellCache.get(key);
  if (hit) return { body: hit, encoding };
  const body = encoding === 'br' ? zlib.brotliCompressSync(html) : zlib.gzipSync(html);
  if (shellCache.size > 64) shellCache.clear();
  shellCache.set(key, body);
  return { body, encoding };
}
