import firebaseConfig from '../../firebase-applet-config.json';

/**
 * Firebase/Google OAuth *configuration values only* — no firebase SDK
 * imports. Wave 1 speed: authService (in the entry chunk) needs these
 * values, but importing them from lib/firebase dragged the whole
 * firebase-vendor chunk (~571 KB) into the signed-out landing. Anything
 * that needs the actual SDK imports lib/firebase lazily.
 */

// Use explicit VITE_FIREBASE_AUTH_DOMAIN if configured; otherwise use the provisioned Firebase authDomain
const envAuthDomain =
  typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_FIREBASE_AUTH_DOMAIN
    ? String((import.meta as any).env.VITE_FIREBASE_AUTH_DOMAIN).trim()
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
