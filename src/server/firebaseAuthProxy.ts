import type { Request, Response, NextFunction } from 'express';

/**
 * Transparent reverse proxy for Firebase Auth helper pages.
 *
 * Why: Google's account chooser prints the host of the OAuth
 * redirect_uri — for Firebase that is `https://<authDomain>/__/auth/handler`.
 * With the default authDomain students see
 * "to continue to my-exam-portal-668a9.firebaseapp.com" no matter what the
 * OAuth branding app name says. Serving /__/auth/* from our own domain
 * (Firebase redirect best-practices "Option 3") and setting
 * VITE_FIREBASE_AUTH_DOMAIN=<our domain> makes the chooser print our
 * domain instead (band-sprint.onrender.com today, bandsprint.app later).
 *
 * Requirements (owner console steps, see docs/GOOGLE-CHOOSER-DOMAIN.md):
 *  1. This proxy deployed first (harmless while authDomain is default).
 *  2. https://<our domain>/__/auth/handler added to the OAuth Web
 *     client's Authorized redirect URIs (Google Cloud console).
 *  3. <our domain> in Firebase Authentication → Authorized domains.
 *  4. Only then set VITE_FIREBASE_AUTH_DOMAIN=<our domain> and redeploy
 *     (build-time var). Flipping it before step 2 breaks Google sign-in
 *     with redirect_uri_mismatch.
 *
 * The forwarding must be transparent — a 302 to firebaseapp.com defeats
 * the purpose and breaks third-party-storage partitioning. We therefore
 * fetch upstream server-side and stream the response back under our host.
 */

export const FIREBASE_AUTH_UPSTREAM_HOST = 'my-exam-portal-668a9.firebaseapp.com';

const PROXY_PATHS = ['/__/auth', '/__/firebase/init.json'] as const;

export function isFirebaseAuthProxyPath(pathname: string): boolean {
  return PROXY_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Strip hop-by-hop headers; rewrite Set-Cookie Domain to our host. */
export function sanitizeProxyResponseHeaders(
  headers: Headers,
  requestHost: string | undefined
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  const skip = new Set([
    'connection', 'keep-alive', 'transfer-encoding', 'content-encoding',
    'content-length', 'set-cookie'
  ]);
  headers.forEach((value, key) => {
    if (!skip.has(key.toLowerCase())) out[key] = value;
  });
  const setCookies =
    typeof (headers as any).getSetCookie === 'function'
      ? (headers as any).getSetCookie()
      : headers.get('set-cookie')
        ? [headers.get('set-cookie') as string]
        : [];
  if (setCookies.length) {
    out['set-cookie'] = setCookies.map((cookie: string) =>
      requestHost
        ? cookie.replace(/;\s*Domain=[^;]+/i, `; Domain=${requestHost}`)
        : cookie.replace(/;\s*Domain=[^;]+/i, '')
    );
  }
  return out;
}

type FetchFn = typeof fetch;

export function createFirebaseAuthProxy(fetchFn: FetchFn = fetch) {
  return async function firebaseAuthProxy(req: Request, res: Response, next: NextFunction) {
    if (!isFirebaseAuthProxyPath(req.path)) return next();
    if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'HEAD') {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    const upstreamUrl = `https://${FIREBASE_AUTH_UPSTREAM_HOST}${req.originalUrl}`;
    try {
      const headers: Record<string, string> = {};
      // NEVER forward 'cookie': the browser sends our 180-day
      // bandsprint_session to /__/auth/* on our host; relaying it would
      // leak a session credential to the Firebase upstream. The auth
      // helper needs no BandSprint cookies.
      for (const name of ['accept', 'accept-language', 'content-type', 'user-agent', 'referer', 'origin']) {
        const value = req.headers[name];
        if (typeof value === 'string') headers[name] = value;
      }
      // Upstream must see its own Host (TLS SNI + Firebase routing);
      // fetch derives Host from the URL automatically.
      let body: Buffer | undefined;
      if (req.method === 'POST') {
        const chunks: Buffer[] = [];
        let total = 0;
        for await (const chunk of req as AsyncIterable<Buffer>) {
          total += (chunk as Buffer).length;
          if (total > 64 * 1024) {
            return res.status(413).json({ error: 'Request too large' });
          }
          chunks.push(chunk as Buffer);
        }
        body = Buffer.concat(chunks);
      }
      const upstream = await fetchFn(upstreamUrl, {
        method: req.method,
        headers,
        body: body && body.length ? body : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(15000)
      });
      const requestHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.headers.host;
      for (const [key, value] of Object.entries(sanitizeProxyResponseHeaders(upstream.headers, requestHost))) {
        res.setHeader(key, value as any);
      }
      res.status(upstream.status);
      if (req.method === 'HEAD' || upstream.status === 204 || upstream.status === 304) {
        return res.end();
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.length > 2 * 1024 * 1024) {
        return res.status(502).json({ error: 'Sign-in helper unavailable. Please try again.' });
      }
      return res.send(buffer);
    } catch (err) {
      console.error('[firebase-auth-proxy] upstream failed:', err instanceof Error ? err.message : err);
      return res.status(502).json({ error: 'Sign-in helper unavailable. Please try again.' });
    }
  };
}
