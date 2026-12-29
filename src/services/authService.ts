import { UserProfile } from '../types';
import { FIREBASE_GOOGLE_OAUTH_CONFIG } from '../lib/firebaseConfig';
import { fetchWithAuthTimeout, withAuthTimeout, AUTH_TIMEOUTS, AUTH_TIMEOUT_MESSAGE, isAuthTimeout } from '../lib/authTimeout';
import firebaseAppletConfig from '../../firebase-applet-config.json';
import {
  saveUser,
  getActiveUser,
  getAllUsers,
  ACTIVE_USER_KEY,
  clearOwnerlessStudentContext,
  restoreOwnerScopedStudentData,
  createDefaultProgress,
  checkAndUpdateStreak,
  hasLocalCredential,
  verifyLocalPassword
} from '../utils/userStorage';

export const SESSION_TOKEN_KEY = 'ielts_session_token_v2';
export const ACTIVE_SUBSCRIPTION_KEY = 'ielts_user_subscription_v2';
export const LEGACY_AUTH_SESSION_KEY = 'ielts_auth_session';

/**
 * Read a /api response as JSON only when it actually is JSON.
 * On the static Netlify site there is no Express server, so /api/* returns
 * Netlify's HTML 404 page. Calling res.json() on that HTML throws
 * "Unexpected token '<', '<!DOCTYPE '... is not valid JSON" — that raw
 * technical error was surfacing in the sign-in modal. Returns null instead.
 */
async function readJsonSafely(res: Response): Promise<any | null> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export interface ServerSubscriptionInfo {
  userId: string;
  planId: 'free' | 'pro' | 'master';
  status: 'active' | 'trialing' | 'past_due' | 'canceled' | 'expired';
  currentPeriodStart: number;
  currentPeriodEnd: number;
  cancelAtPeriodEnd: boolean;
  trialStart?: number;
  trialEnd?: number;
  trialUsed?: boolean;
  promoCode?: string;
  paymentMethod?: string;
  updatedAt: number;
}

export interface AuthConfigResponse {
  configured: boolean;
  firebaseConfigured: boolean;
  clientId: string | null;
  oAuthClientId: string | null;
  projectId: string;
  authDomain: string;
  redirectUrl: string;
  serverCallbackUrl: string;
  scopes: string[];
  stripeConfigured: boolean;
  smsProviderConfigured?: boolean;
}

export interface AuthResult {
  success: boolean;
  message?: string;
  error?: string;
  /** Machine-readable server error code, e.g. EMAIL_EXISTS (Phase A3). */
  errorCode?: string;
  user?: UserProfile;
  subscription?: ServerSubscriptionInfo;
  sessionToken?: string;
  /** True only when the SERVER session (cookie/Bearer) is verified — local fallback sign-in is false. */
  serverAuthenticated?: boolean;
  /** Supabase signup created but email confirmation still pending. */
  needsEmailConfirm?: boolean;
}

export interface PhoneVerificationStatusResponse {
  smsProviderConfigured: boolean;
  provider: string | null;
  optional: boolean;
}

export interface ClientPhoneNormalization {
  valid: boolean;
  e164?: string;
  national?: string;
  operatorPrefix?: string;
  error?: string;
}

const VALID_BD_PREFIXES = new Set(['013', '014', '015', '016', '017', '018', '019']);

/**
 * Normalizes a Bangladesh mobile phone number on the client before submitting to server.
 */
export function normalizeBangladeshPhoneClient(rawInput: string): ClientPhoneNormalization {
  if (!rawInput || typeof rawInput !== 'string') {
    return { valid: false, error: 'Phone number is required.' };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'Phone number is required.' };
  }
  const compact = trimmed.replace(/[\s\-()]/g, '');
  if (!/^\+?\d+$/.test(compact)) {
    return {
      valid: false,
      error: 'Phone number must contain digits only (e.g., 01712345678 or +8801712345678).'
    };
  }

  let national = '';
  if (compact.startsWith('+880')) {
    const rest = compact.slice(4);
    national = rest.startsWith('0') ? rest : `0${rest}`;
  } else if (compact.startsWith('880') && compact.length >= 13) {
    const rest = compact.slice(3);
    national = rest.startsWith('0') ? rest : `0${rest}`;
  } else if (compact.startsWith('01')) {
    national = compact;
  } else if (/^1[3-9]\d{8}$/.test(compact)) {
    national = `0${compact}`;
  } else {
    return {
      valid: false,
      error: 'Enter a valid 11-digit Bangladesh mobile number starting with 013–019.'
    };
  }

  if (national.length !== 11) {
    return {
      valid: false,
      error: 'Bangladesh mobile numbers must be 11 digits (01XXXXXXXXX) or 10 digits after +880.'
    };
  }

  const operatorPrefix = national.slice(0, 3);
  if (!VALID_BD_PREFIXES.has(operatorPrefix)) {
    return {
      valid: false,
      error: `Invalid mobile operator prefix "${operatorPrefix}". Supported prefixes are 013–019.`
    };
  }

  return {
    valid: true,
    e164: `+88${national}`,
    national,
    operatorPrefix
  };
}

// Wave 10-3 session hardening: the session token lives in memory only.
// The HttpOnly SameSite=Lax cookie + GET /api/auth/session is the durable
// credential; persisting the token in localStorage/IndexedDB negated the
// HttpOnly protection (any XSS could read it). Legacy persisted copies are
// purged on load. The in-memory copy still lets same-session fetches and
// WebSocket first-frame auth attach a Bearer token where they already do.
let memorySessionToken: string | null = null;

function purgeLegacyPersistedSessionToken(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {}
  try {
    if (typeof indexedDB !== 'undefined') {
      const req = indexedDB.open('bandsprint_auth_db_v1');
      req.onsuccess = () => {
        try {
          const db = req.result;
          if (db.objectStoreNames.contains('auth_store')) {
            db.transaction('auth_store', 'readwrite')
              .objectStore('auth_store')
              .delete('sessionToken');
          }
          db.close();
        } catch {}
      };
    }
  } catch {}
}

if (typeof window !== 'undefined') {
  purgeLegacyPersistedSessionToken();
}

/** Current in-memory session token (never read from web storage). */
export function getStoredSessionToken(): string | null {
  return memorySessionToken;
}

/** Keep the token for this page session only; the cookie persists login. */
export function storeSessionToken(token: string): void {
  memorySessionToken = token;
  purgeLegacyPersistedSessionToken();
}

/** Clear the in-memory token and legacy auth markers. */
export function clearSessionToken(): void {
  memorySessionToken = null;
  // D-1: session expiry and logout both land here — drop the previous
  // student's ownerless context so the next account on this device does
  // not inherit it. Per-user scoped data is untouched.
  clearOwnerlessStudentContext();
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(SESSION_TOKEN_KEY);
    localStorage.removeItem(ACTIVE_SUBSCRIPTION_KEY);
    localStorage.removeItem(LEGACY_AUTH_SESSION_KEY);
  }
  purgeLegacyPersistedSessionToken();
}

/**
 * Returns the canonical Firebase & Google OAuth handshake mapping derived from
 * firebase-applet-config.json and the active browser origin.
 */
export function getFirebaseGoogleAuthConfig() {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin.replace(/\/$/, '')
      : '';
  const oAuthClientId =
    FIREBASE_GOOGLE_OAUTH_CONFIG.oAuthClientId ||
    String((firebaseAppletConfig as { oAuthClientId?: string }).oAuthClientId || '').trim() ||
    null;
  const authDomain = FIREBASE_GOOGLE_OAUTH_CONFIG.authDomain || firebaseAppletConfig.authDomain;
  return {
    firebaseConfigured: Boolean(firebaseAppletConfig.apiKey && firebaseAppletConfig.projectId),
    projectId: FIREBASE_GOOGLE_OAUTH_CONFIG.projectId || firebaseAppletConfig.projectId,
    authDomain,
    oAuthClientId,
    redirectUrl: `https://${authDomain}/__/auth/handler`,
    serverCallbackUrl: origin ? `${origin}/api/auth/google/callback` : '/api/auth/google/callback',
    scopes: [...FIREBASE_GOOGLE_OAUTH_CONFIG.scopes]
  };
}

/**
 * Fetch server-side auth configuration merged with Firebase Google OAuth metadata
 */
export async function fetchAuthConfig(): Promise<AuthConfigResponse> {
  const fbAuth = getFirebaseGoogleAuthConfig();
  try {
    const res = await fetch('/api/auth/config', { signal: AbortSignal.timeout(10000) });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return {
        configured: false,
        firebaseConfigured: fbAuth.firebaseConfigured,
        clientId: fbAuth.oAuthClientId,
        oAuthClientId: fbAuth.oAuthClientId,
        projectId: fbAuth.projectId,
        authDomain: fbAuth.authDomain,
        redirectUrl: fbAuth.redirectUrl,
        serverCallbackUrl: fbAuth.serverCallbackUrl,
        scopes: fbAuth.scopes,
        stripeConfigured: false,
        smsProviderConfigured: false
      };
    }
    const serverData = await res.json();
    const resolvedClientId = serverData.clientId || serverData.oAuthClientId || fbAuth.oAuthClientId;
    return {
      configured: Boolean(serverData.configured),
      firebaseConfigured:
        typeof serverData.firebaseConfigured === 'boolean'
          ? serverData.firebaseConfigured
          : fbAuth.firebaseConfigured,
      clientId: resolvedClientId,
      oAuthClientId: serverData.oAuthClientId || fbAuth.oAuthClientId || resolvedClientId,
      projectId: serverData.projectId || fbAuth.projectId,
      authDomain: serverData.authDomain || fbAuth.authDomain,
      redirectUrl: serverData.redirectUrl || fbAuth.redirectUrl,
      serverCallbackUrl: serverData.callbackUrl || fbAuth.serverCallbackUrl,
      scopes: Array.isArray(serverData.scopes) && serverData.scopes.length > 0 ? serverData.scopes : fbAuth.scopes,
      stripeConfigured: Boolean(serverData.stripeConfigured),
      smsProviderConfigured: Boolean(serverData.smsProviderConfigured)
    };
  } catch (err) {
    return {
      configured: false,
      firebaseConfigured: fbAuth.firebaseConfigured,
      clientId: fbAuth.oAuthClientId,
      oAuthClientId: fbAuth.oAuthClientId,
      projectId: fbAuth.projectId,
      authDomain: fbAuth.authDomain,
      redirectUrl: fbAuth.redirectUrl,
      serverCallbackUrl: fbAuth.serverCallbackUrl,
      scopes: fbAuth.scopes,
      stripeConfigured: false,
      smsProviderConfigured: false
    };
  }
}

/**
 * Checks whether a real SMS OTP gateway is configured on the server
 */
export async function fetchPhoneVerificationStatus(): Promise<PhoneVerificationStatusResponse> {
  try {
    const res = await fetch('/api/auth/phone/status', { signal: AbortSignal.timeout(10000) });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return { smsProviderConfigured: false, provider: null, optional: true };
    }
    return await res.json();
  } catch {
    return { smsProviderConfigured: false, provider: null, optional: true };
  }
}

/**
 * Requests a real SMS OTP code from the server for the currently authenticated user
 */
/** Saves an optional mobile number (unverified) with explicit consent. */
export async function savePhoneNumber(phone: string, consent: boolean): Promise<{ success: boolean; error?: string; user?: UserProfile; smsProviderConfigured?: boolean }> {
  try {
    // Logged-in UI != live server session (cookie lost on redeploy/PWA):
    // silently renew/mint like audio does, never tell a signed-in user
    // to sign in. Provider tokens ride along as a second path.
    const ensured = await ensureServerSessionOnce().catch((): null => null);
    const providerHeaders = {
      ...(ensured?.providerTokens?.firebaseIdToken ? { 'x-firebase-id-token': ensured.providerTokens.firebaseIdToken } : {}),
      ...(ensured?.providerTokens?.supabaseAccessToken ? { 'x-supabase-access-token': ensured.providerTokens.supabaseAccessToken } : {})
    };
    const res = await fetch('/api/auth/phone/save', {
      signal: AbortSignal.timeout(20000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...providerHeaders, ...(getStoredSessionToken() ? { Authorization: `Bearer ${getStoredSessionToken()}` } : {}) },
      credentials: 'include',
      body: JSON.stringify({ phone, consent })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) return { success: false, error: data.error || 'Could not save mobile number.' };
    return { success: true, user: syncServerUserToClientProfile(data.user), smsProviderConfigured: Boolean(data.smsProviderConfigured) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error while saving mobile number.' };
  }
}

export async function removePhoneNumber(): Promise<{ success: boolean; error?: string; user?: UserProfile }> {
  try {
    await ensureServerSessionOnce().catch((): null => null);
    const res = await fetch('/api/auth/phone', {
      signal: AbortSignal.timeout(20000),
      method: 'DELETE',
      headers: { ...(getStoredSessionToken() ? { Authorization: `Bearer ${getStoredSessionToken()}` } : {}) },
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) return { success: false, error: data.error || 'Could not remove mobile number.' };
    return { success: true, user: syncServerUserToClientProfile(data.user) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error while removing mobile number.' };
  }
}

export async function requestServerPhoneOtp(phone: string): Promise<{
  success: boolean;
  code?: string;
  error?: string;
  normalizedPhone?: string;
  expiresAt?: number;
  resendAvailableAt?: number;
  retryAfterSeconds?: number;
}> {
  const token = getStoredSessionToken();
  if (!token) {
    return {
      success: false,
      error: 'Please sign in with Google or Email first before verifying a phone number.'
    };
  }

  try {
    const res = await fetch('/api/auth/phone/send-otp', {
      signal: AbortSignal.timeout(20000),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ phone })
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        success: false,
        code: data.code,
        error: data.error || 'Unable to send verification SMS.',
        retryAfterSeconds: data.retryAfterSeconds,
        resendAvailableAt: data.resendAvailableAt
      };
    }
    return {
      success: true,
      normalizedPhone: data.normalizedPhone,
      expiresAt: data.expiresAt,
      resendAvailableAt: data.resendAvailableAt
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Network error while requesting SMS verification code.'
    };
  }
}

/**
 * Verifies a 6-digit SMS OTP code with the server
 */
export async function verifyServerPhoneOtp(
  phone: string,
  code: string
): Promise<{
  success: boolean;
  error?: string;
  remainingAttempts?: number;
  user?: UserProfile;
}> {
  const token = getStoredSessionToken();
  if (!token) {
    return {
      success: false,
      error: 'Your authentication session has expired. Please sign in again.'
    };
  }

  try {
    const res = await fetch('/api/auth/phone/verify-otp', {
      signal: AbortSignal.timeout(20000),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ phone, code })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return {
        success: false,
        error: data.error || 'Verification failed. Please check the code and try again.',
        remainingAttempts: data.remainingAttempts
      };
    }

    const updatedProfile = syncServerUserToClientProfile(data.user);
    return {
      success: true,
      user: updatedProfile
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Network error while verifying SMS code.'
    };
  }
}

/**
 * Exchanges a verified Firebase ID token for an Express server session token,
 * ensuring Firebase UID and server user identity remain unified.
 */
export async function bridgeFirebaseSessionWithServer(
  idToken: string,
  profileHints?: {
    name?: string;
    targetBand?: number;
    intendedFormat?: 'Academic' | 'General Training';
    targetCountry?: string;
    timeoutMs?: number;
  }
): Promise<AuthResult> {
  try {
    // Fail fast: on the static Netlify site there is no Express server, so
    // /api/auth/firebase-session 404s. Without a timeout a slow network
    // could stall sign-in for many seconds waiting on a dead endpoint.
    // One retry on a transient failure (network blip / cold-start 5xx /
    // rate-limit 429): a single failed bridge must not strand a signed-in
    // user without a server session. A 401 (bad token) is never retried.
    let res: Response | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), profileHints?.timeoutMs ?? 15000);
      try {
        res = await fetch('/api/auth/firebase-session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idToken,
            ...profileHints
          }),
          signal: controller.signal
        });
      } catch (fetchErr) {
        if (attempt === 1) throw fetchErr;
        res = null;
      }
      if (res && res.status !== 429 && res.status < 500) break;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 900));
    }
    if (!res) throw new Error('Session bridge unreachable');

    const data = await readJsonSafely(res).finally(() => clearTimeout(timeoutId));
    if (!res.ok || !data) {
      // No server on static hosting: Firebase login still works, the
      // server session is simply skipped. Never surface a JSON parse error.
      return {
        success: false,
        error: 'Server session is not available on this site — signed in with Firebase only.'
      };
    }
    if (!data.success) {
      return {
        success: false,
        error: data.error || 'Failed to establish server session from Firebase token.'
      };
    }

    if (data.sessionToken) {
      storeSessionToken(data.sessionToken);
    }

    if (data.subscription && typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_SUBSCRIPTION_KEY, JSON.stringify(data.subscription));
    }

    const clientUser = syncServerUserToClientProfile(data.user, data.subscription);

    return {
      success: true,
      user: clientUser,
      subscription: data.subscription,
      sessionToken: data.sessionToken,
      serverAuthenticated: true,
      message: `Authenticated as ${clientUser.name}`
    };
  } catch (err: any) {
    return {
      success: false,
      error: 'Server session is not available on this site — signed in with Firebase only.'
    };
  }
}


/** Bridge a Supabase access token to the signed server session cookie. */
export async function bridgeSupabaseSessionWithServer(accessToken: string, hints?: { name?: string; targetBand?: number; intendedFormat?: 'Academic' | 'General Training'; targetCountry?: string }): Promise<AuthResult> {
  try {
    const res = await fetchWithAuthTimeout('/api/auth/supabase-session', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken, ...hints })
    }, AUTH_TIMEOUTS.bridgeMs, 'Session bridge');
    const data = await readJsonSafely(res);
    if (!res.ok || !data?.success) return { success: false, error: data?.error || 'Could not establish server session from Supabase token.', errorCode: data?.code };
    if (data.subscription && typeof localStorage !== 'undefined') localStorage.setItem(ACTIVE_SUBSCRIPTION_KEY, JSON.stringify(data.subscription));
    const clientUser = syncServerUserToClientProfile(data.user, data.subscription);
    return { success: true, user: clientUser, subscription: data.subscription, serverAuthenticated: true, message: `Authenticated as ${clientUser.name}` };
  } catch {
    return { success: false, error: 'Server session is not available on this site.' };
  }
}

/** Supabase-first email sign-in; null = not configured / not a Supabase
 *  account yet, caller falls back to Firebase/server (dual-run). Local
 *  device data is preserved either way — profile sync merges by email. */
export async function trySupabaseSignIn(email: string, password: string): Promise<AuthResult | null> {
  const sb = await withAuthTimeout(import('../lib/supabaseAuth'), 8000, 'Sign-in module');
  if (!sb.isSupabaseAuthConfigured()) return null;
  try {
    const session = await sb.supabaseSignIn(email, password);
    return await bridgeSupabaseSessionWithServer(session.accessToken, { name: session.user.name });
  } catch (err: any) {
    if (String(err?.code || '').includes('invalid_credentials') || err?.status === 400) return null;
    return null; // dual-run: never block legacy sign-in on Supabase errors
  }
}

/**
 * Initiate real Google OAuth 2.0 redirect flow (explicit cross-domain origin binding)
 */
export async function initiateGoogleOAuthRedirect(): Promise<{ success: boolean; error?: string }> {
  try {
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const query = currentOrigin ? `?origin=${encodeURIComponent(currentOrigin)}` : '';
    const res = await fetchWithAuthTimeout(`/api/auth/google/url${query}`, {}, AUTH_TIMEOUTS.serverMs, 'Google sign-in');
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        success: false,
        error: 'Google authentication is powered by Firebase Authentication in the app.'
      };
    }
    const data = await res.json();

    if (!res.ok) {
      return {
        success: false,
        error: data.error || 'Google OAuth is not configured on the server. Please use Firebase Google login.'
      };
    }

    if (data.url) {
      if (data.state && typeof sessionStorage !== 'undefined') {
        try {
          sessionStorage.setItem('bandsprint_oauth_state', String(data.state));
        } catch {}
      }
      window.location.href = data.url;
      return { success: true };
    }

    return { success: false, error: 'No authorization URL returned from server.' };
  } catch (err: any) {
    console.error('[authService] Google OAuth initiation failed:', err);
    return { success: false, error: 'Google authentication is powered by Firebase Authentication.' };
  }
}

/**
 * Verifies a Google ID Token credential (e.g. from Google Identity Services button)
 */
export async function verifyGoogleCredentialToken(credential: string): Promise<AuthResult> {
  try {
    const res = await fetchWithAuthTimeout('/api/auth/google/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential })
    }, AUTH_TIMEOUTS.serverMs, 'Google sign-in');

    const data = await readJsonSafely(res);
    if (!res.ok || !data) {
      return {
        success: false,
        error: 'Google credential could not be verified with the server. Please use Firebase Google login.'
      };
    }

    if (data.sessionToken) {
      storeSessionToken(data.sessionToken);
    }

    if (data.subscription && typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_SUBSCRIPTION_KEY, JSON.stringify(data.subscription));
    }

    const clientUser = syncServerUserToClientProfile(data.user, data.subscription);

    return {
      success: true,
      user: clientUser,
      subscription: data.subscription,
      sessionToken: data.sessionToken,
      serverAuthenticated: true,
      message: `Successfully authenticated with Google as ${clientUser.name}!`
    };
  } catch (err: any) {
    console.error('[authService] verifyGoogleCredentialToken error:', err);
    return {
      success: false,
      error: 'Network failure while verifying Google credential. Please try again.'
    };
  }
}

/**
 * Register candidate account with email & password (server-side verification)
 */
export async function registerCandidateWithServer(details: {
  name: string;
  email: string;
  password?: string;
  targetBand?: number;
  intendedFormat?: 'Academic' | 'General Training';
  targetCountry?: string;
  phone?: string;
  phoneConsent?: boolean;
  termsAcceptedAt?: string;
}): Promise<AuthResult> {
  if (details.password) {
    const sb = await withAuthTimeout(import('../lib/supabaseAuth'), 8000, 'Sign-in module');
    if (sb.isSupabaseAuthConfigured()) {
      try {
        const { session, needsEmailConfirm, alreadyRegistered } = await sb.supabaseSignUp(details.email.trim().toLowerCase(), details.password, details.name, details.termsAcceptedAt);
        if (alreadyRegistered) return { success: false, error: 'This email already has an account — log in instead.', errorCode: 'EMAIL_EXISTS' };
        if (needsEmailConfirm) return { success: true, needsEmailConfirm: true, message: 'Account created — check your email (and spam) to confirm, then sign in.' };
        if (session) {
          const bridged = await bridgeSupabaseSessionWithServer(session.accessToken, { name: details.name, targetBand: details.targetBand, intendedFormat: details.intendedFormat, targetCountry: details.targetCountry });
          if (bridged.success) return bridged;
        }
      } catch (err: any) {
        if (String(err?.message || '').toLowerCase().includes('already registered')) return { success: false, error: 'This email already has an account — log in instead.', errorCode: 'EMAIL_EXISTS' };
        // fall through to legacy server registration (dual-run)
      }
    }
  }
  try {
    const res = await fetchWithAuthTimeout('/api/auth/register', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(details)
    }, AUTH_TIMEOUTS.serverMs, 'Registration');

    const data = await readJsonSafely(res);
    if (!data) {
      return {
        success: false,
        error: 'SERVER_UNAVAILABLE'
      };
    }
    if (!res.ok || data.success === false) {
      return {
        success: false,
        error: data.error || 'Registration failed. Please check your details.',
        errorCode: typeof data.code === 'string' ? data.code : undefined
      };
    }

    if (data.sessionToken) {
      storeSessionToken(data.sessionToken);
    }
    if (data.subscription && typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_SUBSCRIPTION_KEY, JSON.stringify(data.subscription));
    }

    const clientUser = syncServerUserToClientProfile(data.user, data.subscription);

    return {
      success: true,
      user: clientUser,
      subscription: data.subscription,
      sessionToken: data.sessionToken,
      serverAuthenticated: true,
      message: `Account created successfully! Welcome to BandSprint, ${clientUser.name}.`
    };
  } catch (err: any) {
    console.error('[authService] register error:', err);
    return {
      success: false,
      error: isAuthTimeout(err) ? AUTH_TIMEOUT_MESSAGE : 'Network error during registration. Please check your connection and try again.'
    };
  }
}

/**
 * Login candidate with email & password (server-side verification)
 */
export async function loginCandidateWithServer(credentials: {
  email: string;
  password?: string;
}): Promise<AuthResult> {
  if (credentials.password) {
    const sbRes = await trySupabaseSignIn(credentials.email.trim().toLowerCase(), credentials.password);
    if (sbRes?.success && sbRes.serverAuthenticated) return sbRes;
  }
  try {
    // One retry: Render cold start / transient 5xx must not strand the
    // student on a spinner or a false failure. Login is idempotent
    // (mints a session), so retrying after a timeout is safe.
    let res: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        res = await fetchWithAuthTimeout('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(credentials)
        }, AUTH_TIMEOUTS.serverMs, 'Sign-in');
      } catch (fetchErr) {
        if (attempt === 1) throw fetchErr;
        res = null;
      }
      if (res && res.status < 500) break;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
    }
    if (!res) throw new Error('Sign-in unreachable');

    const data = await readJsonSafely(res);
    if (!data) {
      return {
        success: false,
        error: 'SERVER_UNAVAILABLE'
      };
    }
    if (!res.ok || data.success === false) {
      return {
        success: false,
        error: data.error || 'Invalid email or password. Please try again.'
      };
    }

    if (data.sessionToken) {
      storeSessionToken(data.sessionToken);
    }
    if (data.subscription && typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_SUBSCRIPTION_KEY, JSON.stringify(data.subscription));
    }

    const clientUser = syncServerUserToClientProfile(data.user, data.subscription);

    return {
      success: true,
      user: clientUser,
      subscription: data.subscription,
      sessionToken: data.sessionToken,
      serverAuthenticated: true,
      message: `Welcome back, ${clientUser.name}!`
    };
  } catch (err: any) {
    console.error('[authService] login error:', err);
    return {
      success: false,
      error: isAuthTimeout(err) ? AUTH_TIMEOUT_MESSAGE : 'Network error during login. Please check your connection and try again.', errorCode: isAuthTimeout(err) ? 'AUTH_TIMEOUT' : undefined
    };
  }
}


export interface ProviderTokens {
  firebaseIdToken?: string;
  supabaseAccessToken?: string;
}

async function supabaseTokenForAudio(): Promise<string | undefined> {
  try {
    const sb = await withAuthTimeout(import('../lib/supabaseAuth'), 8000, 'Sign-in module');
    if (!sb.isSupabaseAuthConfigured() || !sb.getStoredSupabaseSession()) return undefined;
    // Bounded: a wedged refresh must not block the Firebase branch or
    // the mint — the bridge-validate fallback retries Supabase later.
    const session = await withAuthTimeout(sb.supabaseRefreshSession(), 8000, 'Supabase session refresh');
    return session?.accessToken || undefined;
  } catch {
    return undefined;
  }
}

async function firebaseTokenForAudio(): Promise<string | undefined> {
  try {
    return await withAuthTimeout((async () => {
      const { auth } = await withAuthTimeout(import('../lib/firebase'), 8000, 'Sign-in module');
      await Promise.race([auth.authStateReady(), new Promise((r) => setTimeout(r, 8000))]);
      if (!auth.currentUser) return undefined;
      return await Promise.race([
        auth.currentUser.getIdToken(false),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('id-token timeout')), 8000))
      ]).catch((): string | undefined => undefined);
    })(), 10000, 'Firebase session token');
  } catch {
    return undefined;
  }
}

/** Provider tokens for silent studio-session mint on audio requests.
 *  Supabase refresh and Firebase currentUser are fetched IN PARALLEL
 *  (the old sequential chain could burn 8s+8s+8s before the mint even
 *  started, which is why Call preflight timed out while the settings
 *  Barnaby preview — same tokens, longer recovery — worked).
 *  Returns whichever live provider session exists; empty when neither —
 *  then no prompt is shown to a locally signed-in user, device voice
 *  is the honest fallback. Branch deps are a test hook only. */
export async function getProviderTokensForAudio(deps?: {
  supabaseToken?: () => Promise<string | undefined>;
  firebaseToken?: () => Promise<string | undefined>;
}): Promise<ProviderTokens> {
  const [supabaseAccessToken, firebaseIdToken] = await Promise.all([
    (deps?.supabaseToken ?? supabaseTokenForAudio)().catch((): string | undefined => undefined),
    (deps?.firebaseToken ?? firebaseTokenForAudio)().catch((): string | undefined => undefined)
  ]);
  return {
    ...(firebaseIdToken ? { firebaseIdToken } : {}),
    ...(supabaseAccessToken ? { supabaseAccessToken } : {})
  };
}

/** Total budget for one unified session-ensure (all steps share it). */
export const ENSURE_SERVER_SESSION_TIMEOUT_MS = 20_000;

export interface EnsureServerSessionResult {
  ok: boolean;
  /** How the session was proven. */
  via?: 'session' | 'provider-mint' | 'bridge-validate';
  /**
   * Session token proven by this ensure, safe to send as the WS auth
   * frame if the handshake cookie is blocked. Only set when the token
   * itself was verified (memory token on the session check, or a fresh
   * bridge-minted token) — after a provider mint a stale memory token
   * must never be sent; the minted cookie carries the handshake.
   */
  wsAuthToken?: string;
  /** Exact, user-readable failure reason when ok is false. */
  reason?: string;
  /** Server x-session-mint diagnostic from the last session check. */
  mintDiagnostic?: string;
  /**
   * Provider tokens fetched during this ensure (when any). Callers
   * MUST be able to authenticate without the session cookie: live
   * OPPO PWA evidence showed the minted cookie never returning on
   * later requests, so WS auth frame / TTS retry carry these directly.
   */
  providerTokens?: ProviderTokens;
  /** After a provider mint, did a cookie-only check authenticate? */
  cookieRoundTrip?: boolean;
}

export interface EnsureServerSessionDeps {
  timeoutMs?: number;
  /** Test hooks; production uses fetch + memory token + real providers. */
  fetchFn?: (url: string, init?: any) => Promise<any>;
  memoryToken?: string | null;
  getProviderTokens?: () => Promise<ProviderTokens>;
  validateSession?: (options: { bridgeTimeoutMs: number }) => Promise<AuthResult>;
}

let ensureServerSessionInFlight: Promise<EnsureServerSessionResult> | null = null;

/** Test hook: forget any in-flight ensure (dedupe state). */
export function __resetEnsureServerSessionForTesting(): void {
  ensureServerSessionInFlight = null;
}

/**
 * THE unified server-session ensure — one deduped in-flight promise
 * shared by TTS recovery (Hear Barnaby / studio voices / Listening
 * dialogue), live-call preflight and listening-library preflight, so
 * concurrent callers mint once instead of racing provider mints and
 * bridge validations against each other.
 *
 * Steps, all inside one 20s budget:
 *  1. Cookie/Bearer session check (GET /api/auth/session).
 *  2. Provider tokens fetched in parallel (Supabase + Firebase).
 *  3. Provider mint: same session check carrying provider-token
 *     headers; the server verifies, mints the signed cookie, and
 *     reports the exact outcome in x-session-mint.
 *  4. Bridge-validate fallback (validateCurrentServerSession:
 *     Supabase/Firebase bridge endpoints) when the mint is rejected
 *     or unreachable.
 * Failure reasons keep the server mint diagnostic — never swallowed.
 */
export function ensureServerSessionOnce(
  deps: EnsureServerSessionDeps = {}
): Promise<EnsureServerSessionResult> {
  if (ensureServerSessionInFlight) return ensureServerSessionInFlight;
  const job = runEnsureServerSession(deps).finally(() => {
    if (ensureServerSessionInFlight === job) ensureServerSessionInFlight = null;
  });
  ensureServerSessionInFlight = job;
  return job;
}

async function runEnsureServerSession(
  deps: EnsureServerSessionDeps
): Promise<EnsureServerSessionResult> {
  const timeoutMs = Math.max(1, deps.timeoutMs ?? ENSURE_SERVER_SESSION_TIMEOUT_MS);
  const deadline = Date.now() + timeoutMs;
  const remaining = () => Math.max(0, deadline - Date.now());
  const fetchFn = deps.fetchFn ?? ((url: string, init?: any) => fetch(url, init));
  const memoryToken = deps.memoryToken !== undefined ? deps.memoryToken : getStoredSessionToken();
  const getProviderTokens = deps.getProviderTokens ?? (() => getProviderTokensForAudio());
  const validateSession = deps.validateSession
    ?? ((options: { bridgeTimeoutMs: number }) => validateCurrentServerSession(options));

  // Race every step against its budget slice: an injected/wedged fetch
  // or SDK that ignores AbortSignal must not hang the ensure.
  const raceBudget = async <T,>(job: Promise<T>, capMs: number): Promise<{ value?: T; timedOut: boolean }> => {
    const budget = Math.min(capMs, remaining());
    if (budget <= 0) return { timedOut: true };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const value = await Promise.race([
        job,
        new Promise<never>((_, rej) => {
          timer = setTimeout(() => rej(new Error('ensure-budget-timeout')), budget);
          (timer as any)?.unref?.();
        })
      ]);
      return { value, timedOut: false };
    } catch (err: any) {
      if (err?.message === 'ensure-budget-timeout') return { timedOut: true };
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  type Check = { state: 'yes' | 'no' | 'network'; mintDiagnostic?: string };
  const checkSession = async (headers: Record<string, string>, capMs: number): Promise<Check> => {
    try {
      const { value: res, timedOut } = await raceBudget(
        Promise.resolve().then(() => fetchFn('/api/auth/session', {
          credentials: 'same-origin',
          headers,
          signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
            ? (AbortSignal as any).timeout(Math.max(1, Math.min(capMs, remaining())))
            : undefined
        })),
        capMs
      );
      if (timedOut || !res) return { state: 'network' };
      const mintDiagnostic = res.headers?.get?.('x-session-mint') || undefined;
      if (!res.ok) return { state: res.status >= 500 ? 'network' : 'no', mintDiagnostic };
      const data = await res.json().catch((): any => null);
      return { state: data?.authenticated && data?.user ? 'yes' : 'no', mintDiagnostic };
    } catch {
      return { state: 'network' };
    }
  };

  let mintDiagnostic: string | undefined;
  let sawNetwork = false;
  let providerTimedOut = false;
  let bridgeError: string | undefined;

  // 1) Cookie/Bearer: the fast path when the session is alive. Capped
  // short — a cold server that cannot answer in this slice gets its
  // second chance at the mint step while provider tokens load.
  const first = await checkSession(
    memoryToken ? { Authorization: `Bearer ${memoryToken}` } : {},
    Math.min(4_000, timeoutMs * 0.25)
  );
  mintDiagnostic = first.mintDiagnostic ?? mintDiagnostic;
  if (first.state === 'yes') {
    return {
      ok: true,
      via: 'session',
      ...(memoryToken ? { wsAuthToken: memoryToken } : {}),
      ...(mintDiagnostic ? { mintDiagnostic } : {})
    };
  }
  if (first.state === 'network') sawNetwork = true;

  // 2) Provider tokens in parallel, reserving budget for mint+bridge.
  let tokens: ProviderTokens = {};
  try {
    const raced = await raceBudget(
      Promise.resolve().then(() => getProviderTokens()),
      Math.min(8_000, Math.max(1, remaining() * 0.55))
    );
    providerTimedOut = raced.timedOut;
    tokens = raced.value || {};
  } catch {
    tokens = {};
  }

  // 3) Provider mint on the session endpoint (no Bearer: a stale
  // memory token must not shadow the mint; cookie still rides along).
  if (tokens.firebaseIdToken || tokens.supabaseAccessToken) {
    const minted = await checkSession(
      {
        ...(tokens.firebaseIdToken ? { 'x-firebase-id-token': tokens.firebaseIdToken } : {}),
        ...(tokens.supabaseAccessToken ? { 'x-supabase-access-token': tokens.supabaseAccessToken } : {})
      },
      Math.min(5_000, Math.max(1, remaining() * 0.5))
    );
    mintDiagnostic = minted.mintDiagnostic ?? mintDiagnostic;
    if (minted.state === 'yes') {
      // Exact diagnostic: verify the minted cookie actually returns.
      // If not, callers authenticate with providerTokens directly and
      // the diagnostic says so instead of a generic auth failure.
      const roundTrip = await checkSession({}, Math.min(3_000, Math.max(1, remaining())));
      const cookieRoundTrip = roundTrip.state === 'yes';
      if (!cookieRoundTrip) {
        mintDiagnostic = `${mintDiagnostic || 'minted'}+cookie-not-returned`;
      }
      return {
        ok: true, via: 'provider-mint', cookieRoundTrip,
        providerTokens: tokens,
        ...(mintDiagnostic ? { mintDiagnostic } : {}),
      };
    }
    if (minted.state === 'network') sawNetwork = true;
  }

  // 4) Bridge-validate fallback: bridge endpoints can succeed where
  // the header mint was rejected (and vice versa). Bounded by what
  // is left of the budget; a background completion still mints the
  // cookie for the next attempt.
  if (remaining() > 0) {
    try {
      const raced = await raceBudget(
        Promise.resolve().then(() => validateSession({ bridgeTimeoutMs: Math.max(1, remaining()) })),
        remaining()
      );
      if (raced.timedOut) {
        sawNetwork = true;
      } else if (raced.value?.serverAuthenticated) {
        return {
          ok: true,
          via: 'bridge-validate',
          ...(raced.value.sessionToken ? { wsAuthToken: raced.value.sessionToken } : {}),
          ...((tokens.firebaseIdToken || tokens.supabaseAccessToken) ? { providerTokens: tokens } : {}),
          ...(mintDiagnostic ? { mintDiagnostic } : {})
        };
      } else if (raced.value?.error) {
        bridgeError = raced.value.error;
      }
    } catch (err: any) {
      bridgeError = err?.message || bridgeError;
    }
  }

  const diagnosticSuffix = mintDiagnostic ? ` (session mint: ${mintDiagnostic})` : '';
  let reason: string;
  if (mintDiagnostic?.startsWith('rejected:')) {
    reason = `Your sign-in could not be verified (session mint rejected${diagnosticSuffix}). Sign out and back in once, then try again.`;
  } else if (sawNetwork || providerTimedOut) {
    reason = `Could not verify your sign-in in time (network error or sign-in check timed out)${diagnosticSuffix}. Check your connection and try again.`;
  } else if (!tokens.firebaseIdToken && !tokens.supabaseAccessToken) {
    reason = `You are not signed in on this device${diagnosticSuffix}. Sign in once, then try again.`;
  } else {
    reason = `Your sign-in could not be verified${diagnosticSuffix}${bridgeError ? ` Bridge: ${bridgeError}` : ''} Sign out and back in once, then try again.`;
  }
  return {
    ok: false, reason,
    ...(mintDiagnostic ? { mintDiagnostic } : {}),
    ...((tokens.firebaseIdToken || tokens.supabaseAccessToken) ? { providerTokens: tokens } : {}),
  };
}

/**
 * Validates current session against server and retrieves verified profile & subscription
 */
export async function validateCurrentServerSession(options?: { bridgeTimeoutMs?: number }): Promise<AuthResult> {
  const token = getStoredSessionToken();

  // Wave 1 speed: only download/initialise the Firebase SDK when there is
  // a local hint that a session might exist (server token or a cached
  // active user). A fresh signed-out landing must not pay for the
  // ~571 KB firebase-vendor chunk. Signed-in behaviour is unchanged:
  // every real sign-in flow stores a token and/or the active user locally.
  const cachedActiveUser = getActiveUser();
  try {
    const sb = await withAuthTimeout(import('../lib/supabaseAuth'), 8000, 'Sign-in module');
    if (sb.isSupabaseAuthConfigured() && sb.getStoredSupabaseSession()) {
      const session = await sb.supabaseRefreshSession();
      if (session) {
        const bridged = await bridgeSupabaseSessionWithServer(session.accessToken, { name: session.user.name });
        if (bridged.success && bridged.serverAuthenticated) return bridged;
      }
    }
  } catch {}
  const hasLocalSessionHint = Boolean(
    token ||
      (cachedActiveUser && cachedActiveUser.id && cachedActiveUser.id !== 'default_candidate') ||
      (typeof localStorage !== 'undefined' && localStorage.getItem(ACTIVE_USER_KEY))
  );
  let auth: Awaited<typeof import('../lib/firebase')>['auth'] | null = null;
  if (hasLocalSessionHint) {
    try {
      auth = (await withAuthTimeout(import('../lib/firebase'), 8000, 'Sign-in module')).auth;
      // Wait for Firebase Auth IndexedDB persistence to finish hydrating
      // before checking currentUser — bounded, a wedged IndexedDB must
      // not hang session restore (reload stuck on signed-out landing).
      await Promise.race([
        auth.authStateReady(),
        new Promise((resolve) => setTimeout(resolve, 8000))
      ]);
    } catch {}
  }

  // Force-refresh can fail on a flaky network even while the cached ID
  // token is still valid; fall back to it instead of giving up recovery
  // (which surfaced as a false "sign in for studio voices" prompt).
  const freshOrCachedIdToken = async (): Promise<string | null> => {
    if (!auth?.currentUser) return null;
    try {
      return await Promise.race([auth.currentUser.getIdToken(true), new Promise<never>((_,rej)=>setTimeout(()=>rej(new Error('id-token timeout')),8000))]);
    } catch {
      try {
        return await Promise.race([auth.currentUser.getIdToken(false), new Promise<never>((_,rej)=>setTimeout(()=>rej(new Error('id-token timeout')),8000))]);
      } catch {
        return null;
      }
    }
  };

  if (!token) {
    // Cookie first: the HttpOnly signed session cookie is the credential
    // (server recovers it across restarts). Bridging via Firebase on
    // every boot minted a fresh session each time and burned the
    // bridge rate limit, so recovery itself started failing.
    try {
      const res = await fetch('/api/auth/session', {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(Math.max(10_000, Math.min(options?.bridgeTimeoutMs ?? 10_000, 30_000)))
      });
      const data = res.ok ? await res.json().catch((): null => null) : null;
      if (data?.authenticated && data?.user) {
        const clientUser = syncServerUserToClientProfile(data.user, data.subscription);
        try {
          if (typeof localStorage !== 'undefined' && clientUser) {
            saveUser(clientUser);
            localStorage.setItem(ACTIVE_USER_KEY, clientUser.id);
          }
        } catch {}
        return { success: true, user: clientUser, subscription: data.subscription, serverAuthenticated: true };
      }
    } catch {}
    // Cookie missing/dead: recover from Firebase Auth if signed in there.
    if (auth?.currentUser) {
      try {
        const freshIdToken = await freshOrCachedIdToken();
        if (freshIdToken) {
          const bridgeRes = await bridgeFirebaseSessionWithServer(freshIdToken, {
            name: auth.currentUser.displayName || auth.currentUser.email?.split('@')[0] || 'IELTS Candidate',
            timeoutMs: options?.bridgeTimeoutMs
          });
          if (bridgeRes.success && bridgeRes.user) {
            return {
              success: true,
              user: bridgeRes.user,
              subscription: bridgeRes.subscription,
              sessionToken: bridgeRes.sessionToken,
              serverAuthenticated: true
            };
          }
        }
      } catch (refreshErr) {
        console.warn('[authService] Auto-refresh from Firebase Auth failed:', refreshErr);
      }
    }
    const existing = getActiveUser();
    if (existing && existing.id && existing.id !== 'default_candidate') {
      return { success: true, user: existing, serverAuthenticated: false };
    }
    return { success: false, error: 'No active session', serverAuthenticated: false };
  }

  try {
    const res = await fetch('/api/auth/session', {
      credentials: 'same-origin',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(Math.max(10_000, Math.min(options?.bridgeTimeoutMs ?? 10_000, 30_000)))
    });

    const data = res.ok ? await res.json().catch((): null => null) : null;

    if (!res.ok || !data?.authenticated || !data?.user) {
      // Stale Bearer retry cookie-only; clear it so TTS cannot reuse it.
      try {
        const cookieRes = await fetch('/api/auth/session', { credentials:'same-origin', signal: AbortSignal.timeout(30000) });
        const cookieData = cookieRes.ok ? await cookieRes.json().catch(():null=>null) : null;
        if (cookieData?.authenticated && cookieData?.user) {
          memorySessionToken = null;
          const clientUser = syncServerUserToClientProfile(cookieData.user, cookieData.subscription);
          return { success:true, user:clientUser, subscription:cookieData.subscription, serverAuthenticated:true };
        }
      } catch {}
      memorySessionToken = null;
      // If server session expired or server restarted, attempt token refresh via Firebase Auth if available
      if (auth?.currentUser) {
        try {
          const freshIdToken = await freshOrCachedIdToken();
          if (freshIdToken) {
            const bridgeRes = await bridgeFirebaseSessionWithServer(freshIdToken, { timeoutMs: options?.bridgeTimeoutMs });
            if (bridgeRes.success && bridgeRes.user) {
              return {
                success: true,
                user: bridgeRes.user,
                subscription: bridgeRes.subscription,
                sessionToken: bridgeRes.sessionToken,
                serverAuthenticated: true
              };
            }
          }
        } catch {}
      }

      // Fallback to local active user if available rather than clearing session
      const existing = getActiveUser();
      if (existing && existing.id && existing.id !== 'default_candidate') {
        return { success: true, user: existing, serverAuthenticated: false };
      }

      clearSessionToken();
      return { success: false, error: 'Session expired or invalidated' };
    }

    if (data.subscription && typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_SUBSCRIPTION_KEY, JSON.stringify(data.subscription));
    }

    const clientUser = syncServerUserToClientProfile(data.user, data.subscription);

    try {
      if (typeof localStorage !== 'undefined' && clientUser) {
        saveUser(clientUser);
        localStorage.setItem(ACTIVE_USER_KEY, clientUser.id);
      }
    } catch {}

    return {
      success: true,
      user: clientUser,
      subscription: data.subscription,
      sessionToken: token,
      serverAuthenticated: true
    };
  } catch (err: any) {
    // If network fails temporarily or server restarted, fallback to local active user
    const existing = getActiveUser();
    return {
      success: !!(existing && existing.id !== 'default_candidate'),
      serverAuthenticated: false,
      user: existing || undefined,
      error: err.message
    };
  }
}

/**
 * Sign out and invalidate server session and all local authentication markers
 */
export async function logoutCandidate(): Promise<void> {
  const token = getStoredSessionToken();
  try {
    await fetch('/api/auth/logout', {
      signal: AbortSignal.timeout(20000),
      method: 'POST',
      credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined
    });
  } catch (err) {
    // Local sign-out still proceeds below; surface the failure instead
    // of silently leaving a live server cookie behind.
    console.warn('Server logout request failed; clearing local session anyway.', err);
  }

  // Supabase is the primary provider: its stored refresh token must die
  // here, or validate/ensure-session silently re-authenticates on the
  // next reload or voice preflight and sign-out is cosmetic.
  try {
    const sb = await withAuthTimeout(import('../lib/supabaseAuth'), 8000, 'Sign-in module');
    await sb.supabaseSignOut();
  } catch (err) {
    console.warn('Supabase sign-out failed; removing stored session anyway.', err);
  }

  clearSessionToken();
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(ACTIVE_USER_KEY);
    localStorage.removeItem('ielts_active_user_profile_v1');
    localStorage.removeItem(LEGACY_AUTH_SESSION_KEY);
    localStorage.removeItem('bandsprint_supabase_session_v1');
  }
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem('bandsprint_supabase_recovery');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: null }));
  }
}

/**
 * Preserves existing client user progress (vocabulary, exam history, streaks) while synchronizing server profile
 */
export function syncServerUserToClientProfile(serverUser: any, _subscription?: ServerSubscriptionInfo): UserProfile {
  const active = getActiveUser();
  const serverEmail = String(serverUser.email || '').trim().toLowerCase();
  const allUsers = getAllUsers();
  const matchedSaved =
    allUsers.find((u) => u.id === serverUser.id) ||
    (serverEmail ? allUsers.find((u) => u.email && u.email.toLowerCase() === serverEmail) : undefined) ||
    (active && (active.id === serverUser.id || (serverEmail && active.email?.toLowerCase() === serverEmail))
      ? active
      : undefined);

  const isAccountSwitch = Boolean(
    active &&
    active.id !== 'default_candidate' &&
    active.id !== serverUser.id
  );

  const targetBand = serverUser.targetBand || matchedSaved?.progress?.targetBand || 7.5;
  const intendedFormat = serverUser.intendedFormat || matchedSaved?.progress?.intendedFormat || 'Academic';
  const targetCountry =
    serverUser.targetCountry || matchedSaved?.progress?.targetCountry || 'United Kingdom / Canada / Australia';

  const userProfile: UserProfile = {
    id: serverUser.id,
    name: serverUser.name || matchedSaved?.name || 'Candidate Student',
    email: serverUser.email,
    phone: typeof serverUser.phone === 'string' ? serverUser.phone : matchedSaved?.phone,
    isPhoneVerified: typeof serverUser.isPhoneVerified === 'boolean' ? serverUser.isPhoneVerified : matchedSaved?.isPhoneVerified,
    createdAt: serverUser.createdAt || matchedSaved?.createdAt || Date.now(),
    progress: matchedSaved?.progress
      ? {
          ...matchedSaved.progress,
          targetBand,
          intendedFormat,
          targetCountry
        }
      : {
          ...createDefaultProgress(targetBand, serverUser.name),
          targetCountry,
          intendedFormat
        }
  };

  if (isAccountSwitch) {
    clearOwnerlessStudentContext();
  }

  saveUser(userProfile);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(ACTIVE_USER_KEY, userProfile.id);
    // D-1: restore this account's stashed ownerless data (also under a
    // pre-migration local id for the same email, if that is where the
    // stash was written during the switch above).
    restoreOwnerScopedStudentData([
      userProfile.id,
      matchedSaved?.id,
      isAccountSwitch && active?.email?.toLowerCase() === serverEmail
        ? active.id
        : null
    ]);
    // Remove any legacy unverified mock session object so session restoration relies on verified state
    localStorage.removeItem(LEGACY_AUTH_SESSION_KEY);
  }
  checkAndUpdateStreak(userProfile);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: userProfile }));
  }

  return userProfile;
}

/**
 * Secure in-place reauth when UI profile survives but server cookie died
 * (old SESSION_SECRET). Never trusts client claim: server password,
 * Firebase password (bridged), or local-verifier-proved migration to a
 * new server account. Marker-less local profiles cannot migrate.
 */
export async function reauthForServerSession(email: string, password: string): Promise<AuthResult> {
  const cleanEmail = email.trim().toLowerCase();
  // Supabase recovery: the password typed here is the NEW password —
  // apply it with the recovery token, then sign in + bridge (voice retries).
  try {
    const recRaw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('bandsprint_supabase_recovery') : null;
    if (recRaw) {
      const rec = JSON.parse(recRaw);
      const sb = await withAuthTimeout(import('../lib/supabaseAuth'), 8000, 'Sign-in module');
      await sb.supabaseUpdatePassword(rec.accessToken, password);
      sessionStorage.removeItem('bandsprint_supabase_recovery');
      const sbRes = await trySupabaseSignIn(cleanEmail, password);
      if (sbRes?.success && sbRes.serverAuthenticated) return sbRes;
    }
  } catch (err: any) {
    return { success: false, error: 'That new password could not be set — the reset link may have expired. Request a fresh reset email.' };
  }
  const serverRes = await loginCandidateWithServer({ email: cleanEmail, password });
  if (serverRes.success && serverRes.serverAuthenticated) return serverRes;
  try {
    const { firebaseSyncService } = await withAuthTimeout(import('./firebaseSyncService'), 8000, 'Sign-in module');
    await firebaseSyncService.loginWithEmail(cleanEmail, password);
    const validated = await validateCurrentServerSession({ bridgeTimeoutMs: 15000 });
    if (validated.serverAuthenticated) return validated;
  } catch {}
  const localMatch = getAllUsers().find((u) => u.email?.toLowerCase() === cleanEmail);
  if (localMatch && hasLocalCredential(localMatch) && verifyLocalPassword(localMatch, password)) {
    const migrated = await registerCandidateWithServer({
      name: localMatch.name, email: cleanEmail, password,
      targetBand: localMatch.progress?.targetBand,
      intendedFormat: localMatch.progress?.intendedFormat,
      targetCountry: localMatch.progress?.targetCountry
    });
    if (migrated.success && migrated.serverAuthenticated) return migrated;
    if (migrated.errorCode === 'EMAIL_EXISTS') return { success:false, error:'That password does not match the server account for this email. Try Google sign-in or password reset.' };
    return migrated;
  }
  return { success:false, error: serverRes.error && serverRes.error!=='SERVER_UNAVAILABLE' ? serverRes.error : 'Could not verify that password. Try Google sign-in, or reset your password.' };
}
export async function reauthWithGoogleForServerSession(): Promise<AuthResult> {
  try {
    const { firebaseSyncService } = await withAuthTimeout(import('./firebaseSyncService'), 8000, 'Sign-in module');
    const fbUser = await firebaseSyncService.signInWithGoogle();
    if (!fbUser) return { success:false, error:'Google sign-in did not finish. Try again.' };
    const idToken = await withAuthTimeout(fbUser.getIdToken(true), 8000, 'Session token').catch(() => withAuthTimeout(fbUser.getIdToken(false), 8000, 'Session token'));
    const bridged = await bridgeFirebaseSessionWithServer(idToken, { name: fbUser.displayName || undefined, timeoutMs: 15000 });
    if (bridged.success && bridged.serverAuthenticated) return bridged;
    const validated = await validateCurrentServerSession({ bridgeTimeoutMs: 15000 });
    return validated.serverAuthenticated ? validated : { success:false, error:'Google verified, but server session could not be restored. Try once more.' };
  } catch (err:any) { return { success:false, error: err?.message || 'Google sign-in failed.' }; }
}

/**
 * Forgot-password: sends the REAL Firebase reset email (the only mail
 * sender this app has — there is no server SMTP). Never claims "sent"
 * on failure: user-not-found / rate-limit / network map to honest,
 * actionable copy with the Google alternative. After the student sets
 * a new password on Firebase's page and returns (?passwordReset=done),
 * reauthForServerSession(newPassword) mints the server session and the
 * pending studio voice retries automatically.
 */
export function mapPasswordResetError(code: string): string {
  if (code.includes('user-not-found')) return 'No BandSprint account was found for this email, so no reset email was sent. Check the spelling, or continue with Google if you signed up that way.';
  if (code.includes('invalid-email')) return 'That email address does not look valid. Check it and try again.';
  if (code.includes('too-many-requests')) return 'Too many reset emails requested. Wait a few minutes, check spam/promotions for the last one, then try again.';
  if (code.includes('network')) return 'Network problem — the reset email was not sent. Check your connection and try again.';
  return 'The reset email could not be sent. Try again, or continue with Google instead.';
}
export async function requestPasswordReset(email: string): Promise<{ success: boolean; error?: string }> {
  try { return await withAuthTimeout(requestPasswordResetInner(email), 18000, 'Password reset'); }
  catch (err: any) { return { success: false, error: isAuthTimeout(err) ? 'Reset email timed out — the server may be waking up. Tap try again, or continue with Google.' : mapPasswordResetError(String(err?.code || err?.message || '')) }; }
}
async function requestPasswordResetInner(email: string): Promise<{ success: boolean; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, error: 'Enter a valid email address first.' };
  }
  // Firebase FIRST: it is the only sender that actually delivers today.
  // Supabase default mailer (no custom SMTP) is capped at 2 emails/hour
  // and anti-enumeration "success" hid the fact no email was sent to
  // legacy Firebase accounts — the reset-never-arrives bug.
  let firebaseError: any = null;
  try {
    const { firebaseSyncService } = await withAuthTimeout(import('./firebaseSyncService'), 8000, 'Sign-in module');
    await firebaseSyncService.sendResetPasswordEmail(cleanEmail);
    return { success: true };
  } catch (err: any) { firebaseError = err; }
  // Supabase-only account (or Firebase unavailable): try Supabase reset.
  try {
    const sb = await withAuthTimeout(import('../lib/supabaseAuth'), 8000, 'Sign-in module');
    if (sb.isSupabaseAuthConfigured()) {
      await sb.supabaseRequestPasswordReset(cleanEmail);
      return { success: true };
    }
  } catch (err: any) {
    if (err?.status === 429) return { success: false, error: mapPasswordResetError('too-many-requests') };
  }
  return { success: false, error: mapPasswordResetError(String(firebaseError?.code || firebaseError?.message || '')) };
}
