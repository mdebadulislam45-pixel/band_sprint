import firebaseConfig from '../../firebase-applet-config.json';

/**
 * Firebase/Google OAuth *configuration values only* — no firebase SDK
 * imports. Wave 1 speed: authService (in the entry chunk) needs these
 * values, but importing them from lib/firebase dragged the whole
 * firebase-vendor chunk (~571 KB) into the signed-out landing. Anything
 * that needs the actual SDK imports lib/firebase lazily.
 */

// Google's account chooser prints the authDomain host ("to continue to
// <authDomain>"), NOT the OAuth branding app name. Default is
// my-exam-portal-668a9.firebaseapp.com. To show our own domain, the
// /__/auth/* proxy (src/server/firebaseAuthProxy.ts) must be deployed AND
// https://<domain>/__/auth/handler added to the OAuth Web client's
// Authorized redirect URIs first; only then set
// VITE_FIREBASE_AUTH_DOMAIN=<domain> (build-time) and redeploy.
// See docs/GOOGLE-CHOOSER-DOMAIN.md. Accept a bare host or full URL.
export function normalizeAuthDomain(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
}
const envAuthDomain =
  typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_AUTH_DOMAIN
    ? normalizeAuthDomain(String((import.meta as any).env.VITE_FIREBASE_AUTH_DOMAIN))
    : '';

export const resolvedFirebaseAuthDomain = envAuthDomain || firebaseConfig.authDomain;
const resolvedOAuthClientId = String(
  (firebaseConfig as { oAuthClientId?: string }).oAuthClientId || ''
).trim();

export const FIREBASE_GOOGLE_OAUTH_SCOPES = ['openid', 'email', 'profile'] as const;

export const FIREBASE_GOOGLE_OAUTH_CONFIG = {
  projectId: firebaseConfig.projectId,
  authDomain: resolvedFirebaseAuthDomain,
  oAuthClientId: resolvedOAuthClientId,
  redirectUrl: `https://${resolvedFirebaseAuthDomain}/__/auth/handler`,
  scopes: [...FIREBASE_GOOGLE_OAUTH_SCOPES]
} as const;

export { firebaseConfig };
