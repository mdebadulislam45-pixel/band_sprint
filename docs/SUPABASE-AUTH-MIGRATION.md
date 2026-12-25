# Supabase Auth migration — BandSprint (2026-12-25)

Project: **band sprint** (`xtlbcammykhqftvsiyjl`, ap-southeast-1, ACTIVE_HEALTHY).

## Done in Supabase (verified via Management API)
- Auth `site_url` = https://band-sprint.onrender.com
- Redirect allow-list: `https://band-sprint.onrender.com/**`, localhost 5173/3000
- Email provider enabled, email confirmation ON (`mailer_autoconfirm=false`)
- Custom email templates: **blocked on free tier** with default email provider
  (API 400 `entitlement_required`) — default Supabase confirm/reset emails
  are used until custom SMTP or a paid plan. Honest gate, not faked.
- Schema applied: all app tables + `profiles` + `progress_sync`, RLS enabled
  on all 14 public tables; profiles/progress own-row policies for
  `authenticated`, anon revoked; server tables deny anon/authenticated
  (service_role only); signup trigger auto-creates profile row;
  `public.users.supabase_uid` link column.
- Google provider: **not enabled** — needs owner Google OAuth client id/secret
  in Supabase dashboard → Authentication → Providers → Google, with redirect
  URI `https://xtlbcammykhqftvsiyjl.supabase.co/auth/v1/callback`.
  Until then Google sign-in uses the existing Firebase Google flow (dual-run).

## Code (dual-run, local data preserved)
- `src/lib/supabaseAuth.ts` — REST client: sign-up (confirm-aware), sign-in,
  refresh, reset email, recovery-token capture + password update, Google
  OAuth URL, sign-out. Session in localStorage; nothing else touched.
- `src/server/supabaseAuth.ts` + `POST /api/auth/supabase-session` — verifies
  the Supabase access token against `/auth/v1/user`, links-or-creates the app
  account by verified email (existing Firebase/server account is linked,
  never duplicated), mints the signed BandSprint session cookie → TTS/AI auth.
- `authService`: login/register/reset/reauth try Supabase first, fall back to
  Firebase/server on any miss; session validation refreshes Supabase first.
  Recovery link → Confirm modal new password → Supabase update → sign-in →
  bridge → pending studio voice retries.

## Render env (owner sets values; never commit secrets)
Render dashboard → bandsprint → Environment, add BEFORE deploying
(VITE_* are baked into the bundle at build time):
Supabase dashboard → Settings → API Keys shows the NEW keys first:
**Publishable key** (`sb_publishable_…`, browser-safe) and **Secret key**
(`sb_secret_…`, server-only). Legacy anon/service_role JWTs are under
"View legacy API keys" and still work, but retire in early 2027 — use
the new keys. New keys are not JWTs: code sends them only in the
`apikey` header, never `Authorization: Bearer`.

1. `VITE_SUPABASE_URL` = `https://xtlbcammykhqftvsiyjl.supabase.co`
2. `VITE_SUPABASE_PUBLISHABLE_KEY` = Publishable key (`sb_publishable_…`)
3. `SUPABASE_URL` = same URL
4. `SUPABASE_PUBLISHABLE_KEY` = same Publishable key
5. `SUPABASE_SECRET_KEY` = Secret key (`sb_secret_…`, server-only secret)

Legacy alternative (set these INSTEAD, not as well): `VITE_SUPABASE_ANON_KEY`
+ `SUPABASE_ANON_KEY` = legacy anon key, `SUPABASE_SERVICE_ROLE_KEY` =
legacy service_role key.
Then Manual Deploy → Deploy latest commit. Verify: sign up with a fresh
email → confirm email arrives → sign in → Hear Barnaby plays studio voice.
