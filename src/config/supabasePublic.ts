/**
 * Public Supabase project identity (band sprint, ap-southeast-1).
 * The publishable key is browser-safe by design (RLS-guarded, shipped in
 * every client bundle); it is NOT the secret/service-role key, which
 * stays server-env only. These defaults exist because the Render env
 * group never reached the service (live /api/auth/config reported
 * supabaseAuthConfigured:false and the client bundle had empty VITE_*
 * vars), silently breaking the silent session bridge for signed-in
 * users. Env vars still override when set.
 */
export const SUPABASE_PUBLIC_URL = 'https://xtlbcammykhqftvsiyjl.supabase.co';
export const SUPABASE_PUBLIC_PUBLISHABLE_KEY = 'sb_publishable_cHaUy6VfIGmW8jbBylkUUg_gJYI4PLP';
