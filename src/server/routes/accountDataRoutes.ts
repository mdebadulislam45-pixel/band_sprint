import express from 'express';
import { serverDb, type ServerUser, type ServerSession } from '../db.ts';
import { verifySignedSessionToken } from '../sessionToken.ts';

/**
 * Authenticated account data export + self-deletion (Phase 4).
 *
 * Honest scope, mirrored in the UI and privacy policy:
 * - Export = everything the BandSprint server store holds about the
 *   signed-in user (never credential material), plus a scope note for
 *   data that lives elsewhere (device storage, Firestore sync).
 * - Delete = erases that server-store account + records and revokes
 *   every session (tombstone stops signed-token resurrection). It does
 *   NOT delete the Google/Firebase/Supabase sign-in identity itself,
 *   AI-provider processing logs, or rotating server backups (they age
 *   out); signing in again with the same provider creates a fresh,
 *   empty BandSprint account. The client additionally clears its
 *   Firestore-synced study data before calling this route.
 */

export const ACCOUNT_DELETE_CONFIRMATION = 'DELETE';

export interface AccountDataRouterDeps {
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
  checkRateLimit: (key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number) => boolean;
  rateLimitMap: Map<string, number[]>;
  /** Purge the user from the in-memory developer analytics state. */
  onAccountDeleted?: (userId: string) => void;
}

const EXPORT_SCOPE_NOTE =
  'Server-store records for your BandSprint account only. Study data kept on this device ' +
  '(drafts, vocab, mistake vault) is in the in-app local backup; Firestore-synced study ' +
  'state is held by Google Firebase under your sign-in identity and is not part of this file. ' +
  'Passwords, password hashes, session tokens and push keys are never exported.';

const DELETE_SCOPE_NOTE =
  'Your BandSprint server account and its records were erased and all sessions revoked. ' +
  'This does not delete your Google/Firebase/Supabase sign-in identity, AI-provider ' +
  'processing logs, or rotating server backups (those age out on rotation). Signing in ' +
  'again with the same provider creates a fresh, empty BandSprint account.';

function presentedTokens(req: express.Request): string[] {
  const tokens: string[] = [];
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) tokens.push(auth.slice(7).trim());
  const cookie = req.headers.cookie || '';
  for (const part of cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq > -1 && part.slice(0, eq).trim() === 'bandsprint_session') {
      try { tokens.push(decodeURIComponent(part.slice(eq + 1).trim())); } catch { /* ignore */ }
    }
  }
  return tokens.filter(Boolean);
}

export function createAccountDataRouter(deps: AccountDataRouterDeps) {
  const router = express.Router();
  const { extractAuthUser, checkRateLimit, rateLimitMap } = deps;

  router.get('/account/export', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) return res.status(401).json({ error: 'Sign in to export your account data.' });
    if (!checkRateLimit(`account_export_${auth.user.id}`, rateLimitMap, 10, 60 * 60_000)) {
      res.setHeader('Retry-After', '3600');
      return res.status(429).json({ error: 'Too many exports. Please wait before exporting again.', retryAfter: 3600 });
    }
    const data = serverDb.exportUserData(auth.user.id);
    if (!data) return res.status(404).json({ error: 'Account not found.' });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="bandsprint-account-export.json"');
    return res.json({
      exportedAt: new Date().toISOString(),
      scope: EXPORT_SCOPE_NOTE,
      ...data
    });
  });

  router.delete('/account', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) return res.status(401).json({ error: 'Sign in to delete your account.' });
    if (!checkRateLimit(`account_delete_${auth.user.id}`, rateLimitMap, 5, 60 * 60_000)) {
      res.setHeader('Retry-After', '3600');
      return res.status(429).json({ error: 'Too many deletion attempts. Please wait and try again.', retryAfter: 3600 });
    }
    const confirmation = String((req.body as any)?.confirmation || '').trim();
    if (confirmation !== ACCOUNT_DELETE_CONFIRMATION) {
      return res.status(400).json({
        error: `Type ${ACCOUNT_DELETE_CONFIRMATION} to confirm permanent account deletion.`,
        code: 'CONFIRMATION_REQUIRED'
      });
    }
    // Revoke presented signed tokens by jti as well as via tombstone.
    for (const token of presentedTokens(req)) {
      const claims = verifySignedSessionToken(token);
      if (claims) serverDb.revokeSessionJti(claims.jti, claims.exp);
    }
    const removed = serverDb.deleteUserAccount(auth.user.id);
    if (!removed) return res.status(404).json({ error: 'Account not found.' });
    try { deps.onAccountDeleted?.(auth.user.id); } catch { /* analytics purge must not fail deletion */ }
    const secure = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https';
    res.clearCookie('bandsprint_session', { path: '/', secure, sameSite: 'lax' });
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ success: true, removed, note: DELETE_SCOPE_NOTE });
  });

  return router;
}
