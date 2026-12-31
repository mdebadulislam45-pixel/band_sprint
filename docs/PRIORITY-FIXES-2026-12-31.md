# BandSprint priority fixes — 2026-12-31 (phase 2)

## P1 Security
- Push SSRF allowlist (FCM/Mozilla/Windows/Apple, https, no creds/IP/non-443)
  at subscribe + send, redirect error; endpoint rebinding to another user
  refused (409), 20-device cap.
- Gemini interaction ownership fail-closed (same-user recorded ids only).
- Exam deadline server-controlled: canonical stage caps, idempotent issuance
  per user/session/stage, owner-bound verify, server-clock lateness; CD client
  adopts min(local, server) grant, offline fallback labelled.
- Per-user daily AI quotas (weighted, honest 429 + Retry-After).
- Provider-token mint rate limits; WS XFF trusted-hops only
  (`TRUST_PROXY_HOPS`, default 1 for Render).

## P2 Data integrity
- Whole-store LWW replaced by per-record merge + Firestore transaction +
  revision + anti-entropy; vault per-record merge; Pomodoro session-id union
  with legacy baseline; vault dedupe by module/type/prompt/answer.
- `firestore.rules` updated (deploy rules with code) — also fixes likely
  rejected daily-sprint writes (unwhitelisted fields).

## P3 IELTS accuracy
- Speaking completeness needs evidence depth per part, else partial/no band.
- Analytics: full mock = 1 session. Predictor blends all evidence
  recency-weighted, no floor. Daily Sprint today-counts capped per category,
  no compensation. Quality-score floors/defaults and hardcoded PASSED removed;
  pipeline validation derived from real checks; vocab beginner labels honest.

## P4 UI / accessibility
- Single header Back with destination; modal dialog semantics + focus trap
  on main modals; 320–359px header fits; Barnaby hidden fullscreen, bubble
  suppressed on occluding routes; Bangla `lang="bn"` pattern + key surfaces;
  dead Official-claim copy neutralized.

## P5 Performance
- Barnaby poses per-pose dynamic chunks (385KB inline → 2.5KB loader;
  rig chunk ~413KB → 28.4KB). Manifest single source (vite config;
  `public/manifest.webmanifest` deleted — snapshot push cannot carry the
  deletion, live duplicate remains harmless until a git push).
- Public assets still 25MB binaries (18MB barnaby incl. unreferenced 11MB
  .glb) — binary cleanup/compression is an owner/git operation.

## Evidence
Lint clean (both tsconfigs); build passes (precache 13, 1546 KiB); new
suites prioritySecurity 22 + priority23 18 + uiA11yPerf 9 +
honestScoresDeadline 11 = 60/60 in integration run. Full suite not run.

## Remaining / owner gates
Render persistent disk (paid), Gemini TTS quota, domain, Cambridge licence,
support mailbox, Firestore rules deploy, public-asset binary cleanup,
Bangla lang sweep (~65 files), live/OPPO/ear/screen-reader NOT TESTED.
