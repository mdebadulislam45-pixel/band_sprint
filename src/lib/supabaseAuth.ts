/**
 * Supabase Auth client (REST, no SDK weight) — primary identity provider
 * since the 2026-12-25 migration to project "band sprint"
 * (xtlbcammykhqftvsiyjl, ap-southeast-1). Firebase remains a dual-run
 * fallback in authService until a Supabase session is proven; local
 * device data is never touched by this module.
 *
 * Env (Render, owner-set, never committed):
 *   VITE_SUPABASE_URL       https://xtlbcammykhqftvsiyjl.supabase.co
 *   VITE_SUPABASE_PUBLISHABLE_KEY  sb_publishable_… (preferred, public)
 *   VITE_SUPABASE_ANON_KEY         legacy anon JWT (still accepted)
 * New publishable/secret keys are NOT JWTs: they go ONLY in the apikey
 * header, never Authorization: Bearer (that header is the user JWT).
 * Google provider additionally needs GOOGLE client id/secret configured
 * in the Supabase dashboard (owner gate) — until then Google falls back
 * to the existing Firebase Google flow, honestly.
 */
import { fetchWithAuthTimeout, AUTH_TIMEOUTS } from './authTimeout';
import { SUPABASE_PUBLIC_URL, SUPABASE_PUBLIC_PUBLISHABLE_KEY } from '../config/supabasePublic';
const SUPABASE_URL = String((import.meta as any).env?.VITE_SUPABASE_URL || SUPABASE_PUBLIC_URL).replace(/\/$/, '');
const rawPublishableKey = String(
  (import.meta as any).env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
  (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || SUPABASE_PUBLIC_PUBLISHABLE_KEY
).trim();
// A secret key must never ship in the browser bundle; if one is pasted
// into a VITE_* var by mistake, refuse to use it (Supabase also 401s it).
const SUPABASE_ANON_KEY = rawPublishableKey.startsWith('sb_secret_') ? '' : rawPublishableKey;
const SESSION_KEY = 'bandsprint_supabase_session_v1';

export function isSupabaseAuthConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export interface SupabaseSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  user: { id: string; email?: string; name?: string; emailVerified: boolean };
}

function storeSession(s: SupabaseSession | null): void {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
}
export function getStoredSupabaseSession(): SupabaseSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as SupabaseSession) : null;
  } catch { return null; }
}

async function authFetch(path: string, init: RequestInit = {}, accessToken?: string): Promise<any> {
  const res = await fetchWithAuthTimeout(`${SUPABASE_URL}/auth/v1${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(init.headers || {})
    }
  }, AUTH_TIMEOUTS.supabaseMs, 'Supabase sign-in');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data?.msg || data?.message || data?.error_description || `Supabase auth failed (${res.status})`);
    err.code = data?.error_code || data?.code || String(res.status);
    err.status = res.status;
    throw err;
  }
  return data;
}

function toSession(data: any): SupabaseSession {
  const u = data.user || {};
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    user: {
      id: u.id,
      email: u.email,
      name: u.user_metadata?.name || u.user_metadata?.full_name,
      emailVerified: Boolean(u.email_confirmed_at || u.confirmed_at)
    }
  };
}

export async function supabaseSignUp(
  email: string,
  password: string,
  name?: string,
  termsAcceptedAt?: string
): Promise<{ session: SupabaseSession | null; needsEmailConfirm: boolean; alreadyRegistered?: boolean }> {
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/?emailConfirmed=1` : undefined;
  const data = await authFetch(`/signup${redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : ''}`, {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      data: { ...(name ? { name } : {}), ...(termsAcceptedAt ? { terms_accepted_at: termsAcceptedAt, terms_version: '2026-12-27' } : {}) }
    })
  });
  if (data.access_token) {
    const session = toSession(data);
    storeSession(session);
    return { session, needsEmailConfirm: false };
  }
  // Supabase anti-enumeration: an already-registered email returns a user
  // with EMPTY identities and sends no email. That is not confirm-pending.
  const identities = data?.identities ?? data?.user?.identities;
  if (Array.isArray(identities) && identities.length === 0) {
    return { session: null, needsEmailConfirm: false, alreadyRegistered: true };
  }
  // Email confirmation enabled: account created, no session until confirmed.
  return { session: null, needsEmailConfirm: true };
}

export async function supabaseResendConfirmation(email: string): Promise<void> {
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/?emailConfirmed=1` : undefined;
  await authFetch('/resend', {
    method: 'POST',
    body: JSON.stringify({ type: 'signup', email, ...(redirectTo ? { redirect_to: redirectTo } : {}) })
  });
}

export async function supabaseSignIn(email: string, password: string): Promise<SupabaseSession> {
  const data = await authFetch('/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  });
  const session = toSession(data);
  storeSession(session);
  return session;
}

export async function supabaseRefreshSession(): Promise<SupabaseSession | null> {
  const stored = getStoredSupabaseSession();
  if (!stored?.refreshToken) return null;
  if (stored.expiresAt > Date.now() + 60_000) return stored;
  try {
    const data = await authFetch('/token?grant_type=refresh_token', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: stored.refreshToken })
    });
    const session = toSession(data);
    storeSession(session);
    return session;
  } catch {
    storeSession(null);
    return null;
  }
}

/** Real reset email via Supabase. Supabase deliberately returns success
 *  even for unknown emails (anti-enumeration) — copy must say "if an
 *  account exists", never claim delivery to a specific mailbox. */
export async function supabaseRequestPasswordReset(email: string): Promise<void> {
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/?passwordReset=done` : undefined;
  await authFetch(`/recover${redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : ''}`, {
    method: 'POST',
    body: JSON.stringify({ email })
  });
}

/** After clicking the recovery link Supabase returns tokens in the URL
 *  hash (#access_token=…&type=recovery). Capture + set the new password. */
export function captureSupabaseRecoveryTokens(): { accessToken: string; refreshToken: string } | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash.includes('access_token=')) return null;
  const params = new URLSearchParams(hash);
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token') || '';
  if (!accessToken) return null;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  // Only a recovery link opens the set-new-password flow. A signup-confirm
  // return (type=signup) is a normal signed-in session: store it so the
  // bridge can mint the server session, never treat it as a reset.
  if (params.get('type') !== 'recovery') {
    storeSession({
      accessToken,
      refreshToken,
      expiresAt: Date.now() + Number(params.get('expires_in') || 3600) * 1000,
      user: { id: '', emailVerified: true }
    });
    return null;
  }
  return { accessToken, refreshToken };
}

export async function supabaseUpdatePassword(accessToken: string, newPassword: string): Promise<void> {
  await authFetch('/user', { method: 'PUT', body: JSON.stringify({ password: newPassword }) }, accessToken);
}

/** Google via Supabase OAuth redirect. Requires the Google provider to be
 *  enabled in the Supabase dashboard with owner-supplied client id/secret;
 *  callers must fall back to Firebase Google when this is not enabled. */
export function supabaseGoogleOAuthUrl(): string | null {
  if (!isSupabaseAuthConfigured() || typeof window === 'undefined') return null;
  const redirectTo = `${window.location.origin}/?authProvider=supabase`;
  return `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`;
}

export async function supabaseSignOut(): Promise<void> {
  const stored = getStoredSupabaseSession();
  storeSession(null);
  if (stored?.accessToken && isSupabaseAuthConfigured()) {
    await authFetch('/logout', { method: 'POST' }, stored.accessToken).catch(() => {});
  }
}
