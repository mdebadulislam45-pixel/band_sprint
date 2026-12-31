# BandSprint full-mission audit — 2026-12-31

Scope audited: security/auth/API/data/AI/deployment, IELTS scoring +
dashboard/Daily Sprint/Mistake Vault/vocab consistency, UI/mobile/a11y/
PWA/performance. Live checked: `/` 200, `/api/health` ok (Gemini TTS
still quota-backoff, `everServed:false`, Edge serving). Lint clean,
build passes (precache 13). This is NOT a 10/10 claim.

## Fixed in this commit
- Firebase auth proxy no longer forwards cookies (session credential
  leak to upstream); 64 KB request / 2 MB response caps.
- Promo/payment period stacking only on paid plans (free 365-day
  period no longer grants ~a year of paid plan).
- Writing overall band requires Task 1 ≥150 + Task 2 ≥250 words.
- Post-test diagnostic uses module/edition-correct conversion tables,
  never scales non-40 drills into bands, CEFR from objective band.
- Band Calculator uses canonical converters (no Band 3.5 floor).
- Stored overall band recomputed from skill bands; disagreement rejected.
- Practice-paper band only for complete fully-checked 40-Q papers.
- Pomodoro manual finish logs actual elapsed minutes; block only at
  ≥90% of preset. "Mark All Reviewed" bulk mastery removed.
- Daily Mastery Exam: blank submission is not completion; near-blank
  score is not assessed (no Band 5.0 floor).
- C1/C2 quiz: skipped cards count in denominator, zero attempts is
  not assessed (no default 100% / Band 8.5–9.0, no 6.5 floor).
- Mistake Vault drill: exact normalized match only (no substring pass);
  workout no longer skips the item after a rated one.
- Offline copy honest (already-opened pages only); blur route/reveal
  transitions removed; route change instant-scroll + focus to main.
- Practice library renamed Vol/years → Rotation sets (internal IDs kept
  for saved-data compatibility).

## Known remaining (not fixed here, honest gaps)
- Audio: Gemini TTS quota exhausted (`everServed:false`); Edge
  rate-limits; degraded fallback still occurs. Render free disk is
  ephemeral — persistent cache needs owner-paid disk.
- AI endpoints lack per-user daily quota (global cap only); provider-
  token mint lacks rate limit; WS X-Forwarded-For spoofing; push
  endpoint SSRF/hijack (latent until VAPID); whole-store last-writer-
  wins sync; exam deadline token client-controlled; Gemini interaction
  ownership fails open; drill qualityScore floors / hardcoded PASSED.
- Speaking complete with 1 assessed turn per part; analytics counts
  one full mock as four sessions; score predictor drops older skill
  evidence; Daily Sprint today-counts/readiness compensation; cross-
  device Pomodoro merge undercounts; vault dedupe by title+module.
- Duplicate Back buttons; Barnaby occlusion on full-screen routes;
  several modals lack dialog semantics/focus trap; header clips
  320–359px; Barnaby base64 payload + 25 MB public assets; Bangla
  `lang="bn"` tagging absent; duplicate manifest source; dead
  "Official"-claim components unrouted.
- Owner gates: domain, Render persistent disk, Gemini quota/billing,
  Cambridge licence (no official material hosted), support mailbox.

## NOT TESTED
Live deploy of this commit, ear/OPPO/iOS, signed-in flows, screen
reader, full 247-file test suite (targeted suites only).
