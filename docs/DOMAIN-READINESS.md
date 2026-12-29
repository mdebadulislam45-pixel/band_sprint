# Domain readiness — bandsprint.app switch runbook

Status today: **bandsprint.app is not bought.** The live host is
https://band-sprint.onrender.com and every canonical, OG tag,
sitemap, robots line and manifest URL correctly points there.
Nothing in this doc is done until the owner buys the domain; do not
flip any value early — a canonical pointing at a domain we do not
own yet is worse than an honest onrender URL.

## What code already does (one knob)

`APP_URL` is the single switch. With it set to the new origin and a
redeploy, all of these move together — no code edit needed:

- Server canonical / OG / Twitter tags and social images per route
  (`src/server/seoShell.ts`, validated by `src/config/siteUrl.ts`;
  a malformed `APP_URL` falls back to the live default instead of
  poisoning every tag).
- `/sitemap.xml` (generated from `APP_URL` at serve time).
- Built `index.html` canonical / OG / JSON-LD, `dist/robots.txt`
  Sitemap line, and the PWA manifest related-app URL
  (`vite.config.ts` site-url plugin; no-op while the origin is the
  default, so today's build is unchanged).
- Client-side canonicals on /support, /privacy, /terms and the host
  named in the legal text (`VITE_SITE_URL` is derived from `APP_URL`
  at build time — do not set it separately on Render).

## Owner switch checklist (one sitting, in order)

1. Buy bandsprint.app (owner only; nothing here authorises a
   purchase) and keep the registrar login + renewal date recorded.
2. Render dashboard → band-sprint service → Settings → Custom
   Domains → add `bandsprint.app` (and `www` if wanted); create the
   DNS records Render shows at the registrar; wait for the
   certificate to issue. Optionally uncomment the `domains:` block
   in `render.yaml` afterwards so the blueprint matches reality.
3. Render → Environment: set `APP_URL=https://bandsprint.app` and
   `ALLOWED_ORIGINS=https://bandsprint.app,https://band-sprint.onrender.com`
   (keep the old origin during transition so existing sessions and
   installed PWAs keep working; drop it later deliberately).
4. Supabase dashboard → Auth → URL configuration: Site URL
   `https://bandsprint.app`, add `https://bandsprint.app/**` to
   redirect allow-list (keep the onrender entries during transition).
5. Google sign-in branding: follow `docs/GOOGLE-CHOOSER-DOMAIN.md`
   "When bandsprint.app is bought" (OAuth redirect URI
   `https://bandsprint.app/__/auth/handler`, Firebase authorized
   domain, `VITE_FIREBASE_AUTH_DOMAIN=bandsprint.app`).
6. Redeploy (Manual Deploy → Deploy latest commit). Env changes
   alone do not rebuild the client bundle.
7. Verify before announcing: homepage + /support canonical and
   og:url show bandsprint.app; `/sitemap.xml` and `/robots.txt`
   list bandsprint.app; Google sign-in chooser reads "to continue
   to bandsprint.app" and completes in a private window; email
   sign-in, password reset link, and one Listening section all work
   on the new host; old onrender URL still loads.
8. Google Search Console: add the bandsprint.app property, submit
   `https://bandsprint.app/sitemap.xml`, and use Change of Address
   from the onrender property if available.
9. Only after a stable week: remove the onrender origin from
   `ALLOWED_ORIGINS` / Supabase redirects, and decide whether the
   onrender host redirects or stays as a fallback. Installed PWAs
   keep the old origin until reinstalled — say so honestly if asked.

Rollback at any step: set `APP_URL` back to
`https://band-sprint.onrender.com`, redeploy. DNS and the extra
redirect allow-list entries are harmless to leave in place.

## Still not solved by a domain

- Support mailbox: still none. A domain makes one possible
  (e.g. at the registrar/host), but until a real mailbox is created,
  monitored, and listed on /support, the page must keep saying there
  is no mailbox. Never publish an address nobody reads.
- Render free cold start + ephemeral cache: unchanged by DNS.
  Starter+ removes spin-down and unlocks the persistent disk
  (commented block in `render.yaml`).
