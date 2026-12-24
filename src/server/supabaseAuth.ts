/**
 * Server-side Supabase Auth verification (2026-12-25 migration).
 * The browser signs in with Supabase Auth, then bridges its access token
 * here; we verify it against Supabase's /auth/v1/user endpoint (never
 * trusting client claims) and mint the existing signed BandSprint session
 * cookie, so TTS/AI auth keeps working unchanged.
 *
 * Env (Render, owner-set, never committed):
 *   SUPABASE_URL               https://xtlbcammykhqftvsiyjl.supabase.co
 *   SUPABASE_ANON_KEY          anon key (apikey header for /auth/v1/user)
 *   SUPABASE_SERVICE_ROLE_KEY  service role (store persistence; existing)
 */
import { serverDb, type ServerUser } from './db.ts';

export interface VerifiedSupabaseIdentity {
  supabaseUid: string;
  email: string;
  name?: string;
  emailVerified: boolean;
  avatarUrl?: string;
}

export function isSupabaseAuthServerConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && (process.env.SUPABASE_ANON_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()));
}

export async function verifySupabaseAccessToken(accessToken: string): Promise<VerifiedSupabaseIdentity> {
  const base = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const apiKey = process.env.SUPABASE_ANON_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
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
  let user = serverDb.findUserBySupabaseUid(verified.supabaseUid) || serverDb.findUserByEmail(verified.email);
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
    user.supabaseUid = verified.supabaseUid;
    if (verified.emailVerified) user.emailVerified = true;
    if (!user.avatarUrl && verified.avatarUrl) user.avatarUrl = verified.avatarUrl;
    user.updatedAt = Date.now();
  }
  serverDb.saveUser(user);
  return user;
}
