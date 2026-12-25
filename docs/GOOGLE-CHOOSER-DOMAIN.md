# Google chooser shows firebaseapp.com — fix

## Why "BandSprint" branding didn't change it

Google's account chooser prints **the host of the OAuth redirect_uri**,
not the OAuth consent-screen app name. Firebase's redirect_uri is
`https://<authDomain>/__/auth/handler`, and our authDomain default is
`my-exam-portal-668a9.firebaseapp.com` — so students see
"to continue to my-exam-portal-668a9.firebaseapp.com". The branding name
(BandSprint, already set) appears on the consent screen, not this line.
Google never prints a free-text app name on the chooser; it prints a
domain. The fix is to make that domain ours.

## What the code now does

`src/server/firebaseAuthProxy.ts` transparently reverse-proxies
`/__/auth/*` (and `/__/firebase/init.json`) from our host to
`my-exam-portal-668a9.firebaseapp.com` (Firebase redirect best-practices
Option 3). A 302 redirect would not work — the browser must stay on our
domain. This is harmless while authDomain is still the default.

## Owner console steps (in this order — flipping early breaks Google sign-in)

1. **Deploy this code first** (proxy live, authDomain unchanged).
   Verify: `https://band-sprint.onrender.com/__/auth/handler` returns the
   Firebase helper page (not our SPA, not a redirect to firebaseapp.com).
2. **Google Cloud console** → project `my-exam-portal-668a9` →
   Google Auth Platform → Clients → the Web client Firebase uses →
   Authorized redirect URIs → add exactly:
   `https://band-sprint.onrender.com/__/auth/handler`
   Keep the existing firebaseapp.com URI (rollback path).
3. **Firebase console** → Authentication → Settings → Authorized
   domains → confirm `band-sprint.onrender.com` is listed (it is).
4. **Render** → band-sprint service → Environment → set
   `VITE_FIREBASE_AUTH_DOMAIN=band-sprint.onrender.com`
   (build-time variable) → Manual Deploy → Deploy latest commit.
5. Test in a private window: Google chooser should now read
   "to continue to band-sprint.onrender.com", and sign-in completes.
   Rollback = delete the env var + redeploy.

## When bandsprint.app is bought

Repeat steps 2–4 with `bandsprint.app`: add
`https://bandsprint.app/__/auth/handler` to redirect URIs, add
`bandsprint.app` to Firebase Authorized domains, connect the domain in
Render, set `VITE_FIREBASE_AUTH_DOMAIN=bandsprint.app`, redeploy.
Chooser then reads "to continue to bandsprint.app" — the closest Google
allows to showing the brand. Also update APP_URL/ALLOWED_ORIGINS and the
Supabase site_url/redirect allow-list at the same time.

## Supabase Google alternative

Supabase Auth Google (`supabaseGoogleOAuthUrl` in src/lib/supabaseAuth.ts)
would show `xtlbcammykhqftvsiyjl.supabase.co` on the chooser — worse
branding, unless a Supabase custom auth domain (paid add-on) is bought.
It also still needs the owner to enable the Google provider in the
Supabase dashboard with an OAuth client id/secret and redirect URI
`https://xtlbcammykhqftvsiyjl.supabase.co/auth/v1/callback`.
Recommendation: keep Firebase Google with the proxy above; Supabase stays
primary for email/password/reset.
