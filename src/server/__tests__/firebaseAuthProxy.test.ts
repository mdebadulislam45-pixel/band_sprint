import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createFirebaseAuthProxy,
  isFirebaseAuthProxyPath,
  sanitizeProxyResponseHeaders,
  FIREBASE_AUTH_UPSTREAM_HOST
} from '../firebaseAuthProxy.ts';

test('proxy paths: only Firebase auth helper paths', () => {
  assert.equal(isFirebaseAuthProxyPath('/__/auth/handler'), true);
  assert.equal(isFirebaseAuthProxyPath('/__/auth/iframe'), true);
  assert.equal(isFirebaseAuthProxyPath('/__/firebase/init.json'), true);
  assert.equal(isFirebaseAuthProxyPath('/'), false);
  assert.equal(isFirebaseAuthProxyPath('/api/auth/config'), false);
  assert.equal(isFirebaseAuthProxyPath('/__/authx'), false);
});

test('proxy forwards transparently to firebaseapp.com, no redirect', async () => {
  let seenUrl = '';
  let seenInit: any;
  const fakeFetch = async (url: any, init: any) => {
    seenUrl = String(url); seenInit = init;
    return new Response('<html>helper</html>', {
      status: 200,
      headers: { 'content-type': 'text/html', 'set-cookie': 'a=b; Domain=my-exam-portal-668a9.firebaseapp.com; Path=/' }
    });
  };
  const mw = createFirebaseAuthProxy(fakeFetch as any);
  const headers: Record<string, any> = {};
  let status = 0; let body: any;
  const req: any = {
    path: '/__/auth/handler',
    originalUrl: '/__/auth/handler?apiKey=x&appName=%5BDEFAULT%5D',
    method: 'GET',
    headers: { host: 'band-sprint.onrender.com', accept: 'text/html' }
  };
  const res: any = {
    setHeader: (k: string, v: any) => { headers[k.toLowerCase()] = v; },
    status: (c: number) => { status = c; return res; },
    send: (b: any) => { body = b; return res; },
    end: () => res,
    json: (b: any) => { body = b; return res; }
  };
  await mw(req, res, () => { throw new Error('next should not be called'); });
  assert.equal(seenUrl, `https://${FIREBASE_AUTH_UPSTREAM_HOST}/__/auth/handler?apiKey=x&appName=%5BDEFAULT%5D`);
  assert.equal(seenInit.redirect, 'manual');
  assert.equal(status, 200);
  assert.match(String(body), /helper/);
  assert.match(String(headers['set-cookie']), /Domain=band-sprint\.onrender\.com/);
});

test('proxy passes through non-auth paths and rejects other methods', async () => {
  const mw = createFirebaseAuthProxy((async () => { throw new Error('no fetch'); }) as any);
  let nexted = false;
  await mw({ path: '/', method: 'GET', headers: {} } as any, {} as any, () => { nexted = true; });
  assert.equal(nexted, true);
  let status = 0;
  const res: any = { status: (c: number) => { status = c; return res; }, json: () => res };
  await mw({ path: '/__/auth/handler', method: 'DELETE', headers: {} } as any, res, () => {});
  assert.equal(status, 405);
});

test('sanitize headers drops hop-by-hop, rewrites cookie domain', () => {
  const h = new Headers({
    'content-type': 'text/html',
    'transfer-encoding': 'chunked',
    'set-cookie': 'x=y; Domain=my-exam-portal-668a9.firebaseapp.com; Secure'
  });
  const out = sanitizeProxyResponseHeaders(h, 'bandsprint.app');
  assert.equal(out['content-type'], 'text/html');
  assert.equal(out['transfer-encoding'], undefined);
  assert.match(String(out['set-cookie']), /Domain=bandsprint\.app/);
});

test('wiring: proxy mounted before CSP/body parsers, env documented', () => {
  const server = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  const proxyAt = server.indexOf('app.use(createFirebaseAuthProxy())');
  assert.ok(proxyAt > 0, 'proxy mounted');
  assert.ok(proxyAt < server.indexOf("app.use(express.json({ limit: '1mb' }))"), 'before body parser');
  const cfg = fs.readFileSync(path.join(process.cwd(), 'src/lib/firebaseConfig.ts'), 'utf-8');
  assert.match(cfg, /normalizeAuthDomain/);
  assert.match(cfg, /VITE_FIREBASE_AUTH_DOMAIN/);
  const render = fs.readFileSync(path.join(process.cwd(), 'render.yaml'), 'utf-8');
  assert.match(render, /VITE_FIREBASE_AUTH_DOMAIN/);
  const doc = fs.readFileSync(path.join(process.cwd(), 'docs/GOOGLE-CHOOSER-DOMAIN.md'), 'utf-8');
  assert.match(doc, /band-sprint\.onrender\.com\/__\/auth\/handler/);
});
