/**
 * Server-side Supabase Auth verification (2026-12-25 migration).
 * The browser signs in with Supabase Auth, then bridges its access token
 * here; we verify it against Supabase's /auth/v1/user endpoint (never
 * trusting client claims) and mint the existing signed BandSprint session
 * cookie, so TTS/AI auth keeps working unchanged.
 *
 * Env (Render, owner-set, never committed):
 *   SUPABASE_URL               https://xtlbcammykhqftvsiyjl.supabase.co
 *   SUPABASE_PUBLISHABLE_KEY   sb_publishable_… (preferred) — apikey header
 *   SUPABASE_ANON_KEY          legacy anon JWT (still accepted)
 *   SUPABASE_SECRET_KEY        sb_secret_… (preferred, server-only)
 *   SUPABASE_SERVICE_ROLE_KEY  legacy service_role JWT (still accepted)
 * New keys are not JWTs: apikey header only, never Authorization: Bearer.
 */
import { serverDb, type ServerUser } from './db.ts';
import { isReservedAdminEmail, revokePasswordAndSessionsOnLink } from './auth.ts';
import { SUPABASE_PUBLIC_URL, SUPABASE_PUBLIC_PUBLISHABLE_KEY } from '../config/supabasePublic.ts';

export interface VerifiedSupabaseIdentity {
  supabaseUid: string;
  email: string;
  name?: string;
  emailVerified: boolean;
  avatarUrl?: string;
}

export function supabasePublishableKey(env: NodeJS.ProcessEnv = process.env): string {
  return (env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || SUPABASE_PUBLIC_PUBLISHABLE_KEY).trim();
}
export function supabaseSecretKey(env: NodeJS.ProcessEnv = process.env): string {
  return (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
}
export function supabaseServerUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.SUPABASE_URL?.trim() || SUPABASE_PUBLIC_URL).replace(/\/$/, '');
}
export function isSupabaseAuthServerConfigured(): boolean {
  return Boolean(supabaseServerUrl() && (supabasePublishableKey() || supabaseSecretKey()));
}

export async function verifySupabaseAccessToken(accessToken: string): Promise<VerifiedSupabaseIdentity> {
  const base = supabaseServerUrl();
  const apiKey = supabasePublishableKey() || supabaseSecretKey();
  if (!base || !apiKey) throw new Error('Supabase auth is not configured on the server.');
  if (!accessToken || accessToken.length > 8192) throw new Error('Invalid Supabase access token.');
  const res = await fetch(`${base}/auth/v1/user`, {
    headers: { apikey: apiKey, Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) throw new Error(`Supabase token verification failed (${res.status}).`);
  const u: any = await res.json();
  if (!u?.id || !u?.email) throw new Error('Supabase user payload missing id/email.');
  return {
    supabaseUid: String(u.id),
    email: String(u.email).trim().toLowerCase(),
    name: u.user_metadata?.name || u.user_metadata?.full_name || undefined,
    emailVerified: Boolean(u.email_confirmed_at || u.confirmed_at),
    avatarUrl: u.user_metadata?.avatar_url || undefined
  };
}

/** Link-or-create the app account. Existing Firebase/server accounts with
 *  the same verified email are linked (supabaseUid stamped), never
 *  duplicated, so progress/subscription/local data carry over. */
export function findOrCreateSupabaseUser(
  verified: VerifiedSupabaseIdentity,
  hints?: { name?: string; targetBand?: number; intendedFormat?: 'Academic' | 'General Training'; targetCountry?: string }
): ServerUser {
  // 1. Exact lookup by Supabase UID — a previously linked identity.
  let user = serverDb.findUserBySupabaseUid(verified.supabaseUid);
  let linkedExistingAccount = false;
  // 2. Linking to a pre-existing account by email ONLY when Supabase
  //    verified that email. An unverified signup with someone else's
  //    email must never bridge into their account (mirrors the Firebase
  //    path in auth.ts findOrCreateFirebaseUser).
  if (!user) {
    const existingByEmail = serverDb.findUserByEmail(verified.email);
    if (existingByEmail) {
      if (verified.emailVerified !== true) {
        throw new Error(
          'An account with this email already exists. Please verify your email address before linking providers.'
        );
      }
      if (existingByEmail.supabaseUid && existingByEmail.supabaseUid !== verified.supabaseUid) {
        throw new Error(
          'This account is already linked to a different sign-in identity. Sign in with your original method.'
        );
      }
      user = existingByEmail;
      linkedExistingAccount = true;
    }
  }
  // Reserved admin emails may only be claimed with a verified address.
  if (!user && isReservedAdminEmail(verified.email) && verified.emailVerified !== true) {
    throw new Error('This email is reserved. Sign in with a verified account to continue.');
  }
  if (!user) {
    user = {
      id: `usr_sb_${verified.supabaseUid.replace(/-/g, '').slice(0, 24)}`,
      email: verified.email,
      name: hints?.name || verified.name || verified.email.split('@')[0],
      supabaseUid: verified.supabaseUid,
      emailVerified: verified.emailVerified,
      avatarUrl: verified.avatarUrl,
      targetBand: hints?.targetBand,
      intendedFormat: hints?.intendedFormat || 'Academic',
      targetCountry: hints?.targetCountry || 'United Kingdom',
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  } else {
    // First verified link to a pre-existing account: revoke its password
    // credential + sessions (squatted-registration defence). Repeat
    // sign-ins by the same Supabase UID do not revoke.
    if (linkedExistingAccount && verified.emailVerified === true) {
      revokePasswordAndSessionsOnLink(user);
    }
    user.supabaseUid = verified.supabaseUid;
    if (verified.emailVerified) user.emailVerified = true;
    if (!user.avatarUrl && verified.avatarUrl) user.avatarUrl = verified.avatarUrl;
    user.updatedAt = Date.now();
  }
  serverDb.saveUser(user);
  return user;
}
