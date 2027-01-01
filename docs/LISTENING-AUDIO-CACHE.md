# Listening-audio cache: ffmpeg, persistence, and prewarm quota

Status: implemented in code (cache-dir env, startup log, daily prewarm
budget, bundled ffmpeg-static + Docker ffmpeg, **and Supabase Storage
cache-through — Option B below, implemented 2027-01-01**). With
`SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`) set on
Render, generated-once audio persists in the private
`bandsprint-audio` bucket and survives ephemeral-disk restarts;
without it the cache is ephemeral exactly as before.

## The library in numbers

Measured from `buildListeningAudioPlans(MOCK_EXAM_SETS)`:

| Quantity | Value |
|---|---|
| Sections | 24 (6 sets × 4) |
| Segments (synthesis requests, 1 per segment, before retries/fallback) | **345** |
| Spoken characters | 115,373 |
| Estimated audio length | ~150 minutes total |
| Mastered MP3 size at 128 kbps | ~145 MB total (~6 MB/section avg) + tiny `.meta.json` files |

Segment counts per section, in prewarm order (Sets 16-18 Section 1,
then every Section 1, then Sections 2/3/4, smallest first per tier):
`27,31,32, 27,27,27, 6,6,6,6,6,6, 16,17,20,21,22,24, 3,3,3,3,3,3`.

## Problem 1: ffmpeg may not exist where the server runs

The dialogue stitcher (`stitchDialogueMp3Segments` in `server.ts`) shells
out to `ffmpeg` for calibrated pauses + loudnorm mastering
(I=-16, TP=-1.5). If ffmpeg is absent, stitching **falls back to
unmastered segment concat** — audio still plays, but pauses/levels are
not the mastered exam recording, and that fallback file is what gets
cached as canonical.

- **Docker / Cloud Run**: fixed. The `Dockerfile` run stage now installs
  `ffmpeg` (`--no-install-recommends`, apt lists cleaned) and runs
  `ffmpeg -version` at image-build time, so an image without a working
  ffmpeg fails to build instead of shipping.
- **Render (current production)**: `render.yaml` uses `runtime: node`,
  so the Dockerfile is **not used** and Render's native Node
  environment has no system ffmpeg. The stitcher therefore resolves
  `FFMPEG_PATH` env → the bundled `ffmpeg-static` binary → PATH
  `ffmpeg`, and the startup probe checks the same candidates in the
  same order (it previously probed PATH only and could log a false
  `ffmpeg=MISSING` while the bundled binary stitched fine):

  ```
  [ListeningAudio] cacheDir=... source=... sections=24 segments=345 prewarmBudget=100 segments/day ffmpeg=available (ffmpeg version ...)
  ```
  or `ffmpeg=MISSING — no FFMPEG_PATH, bundled ffmpeg-static, or PATH ffmpeg worked; ...`.

  Owner step: after the next deploy, search the Render logs for
  `[ListeningAudio]` and record the `ffmpeg=` value. `available`
  needs no action. If `MISSING`, the bundled binary failed on that
  host: set `FFMPEG_PATH` to a working binary, or switch the service
  to Docker runtime (test on a preview deploy first). Until then
  sections cache as unmastered concat — playable, not mastered.

## Problem 2: the cache lives on ephemeral disk

Cache-dir resolution (`resolveListeningCacheDir`, in
`src/server/listeningAudioLibrary.ts`):

1. `LISTENING_AUDIO_CACHE_DIR` if set (use this for a persistent mount).
2. Sibling of `AUDIO_CACHE_DIR` (same mount as the general cache).
3. `$DATA_DIR/listening-library` if `DATA_DIR` is set.
4. `$RENDER_DISK_PATH/listening-library` if set.
5. Fallback passed by `server.ts`: `.audio_cache/listening-library`
   (ephemeral — lost on every deploy/restart on Render free / Cloud Run).

The general/preview cache (`resolveAudioCacheDir`) mirrors this, so
any single persistent root persists both caches. Health reports
`listeningLibrary.cachePersistent` / `audioCachePersistent` plus
`prewarmBudgetStatus {date, budget, usedToday, remainingToday}`.
Honesty limit: `cachePersistent=true` only means an env root was
configured and writable — code cannot prove that path is really a
mounted persistent disk. Pointing the env at an ordinary ephemeral
directory still loses the cache per deploy; only the redeploy check
in the owner checklist proves persistence.

If the configured dir is not writable (probe-written at startup, so a
read-only mount is caught — e.g. env set before the disk is attached),
the server logs a `WARNING ... falling back` line and uses the
ephemeral dir instead of crashing.

Readiness counts are separated everywhere (health, manifest,
prewarm): `readyClean` = studio/Edge sections, `degraded` =
formant-fallback sections awaiting auto-upgrade, `ready`/`playable`
= both. Never headline `ready` alone. Degraded sections auto-upgrade
after 30min via background prewarm or on learner access (status/Play),
or sooner when a clean Edge success signals recovery (budget-gated);
the client offline pack labels degraded
entries, re-downloads them once the server copy upgrades, and the
service worker never caches a degraded section response.

Consequence of ephemeral: after each deploy the manifest returns to
`pending-generation`, the first learner per section pays full
synthesis latency (or the live-dialogue fallback), and prewarm
re-spends Gemini quota re-creating identical files.

### Option A (implemented-ready): Render Persistent Disk

Requires a paid instance (Starter or above) — adding `disk:` on the
free plan would break the deploy, so `render.yaml` carries it
**commented out** with the exact steps:

1. Upgrade the `bandsprint` service to Starter+ in the Render dashboard.
2. In `render.yaml`, uncomment the `disk:` block
   (`name: listening-audio`, `mountPath: /var/data`, `sizeGB: 1` —
   1 GB is ~7× the ~145 MB library) **and** the
   `LISTENING_AUDIO_CACHE_DIR=/var/data/listening-library` env var
   (the general/preview cache then persists as its sibling
   `/var/data/audio-cache` automatically).
3. Redeploy; verify the startup log shows
   `cacheDir=/var/data/listening-library source=LISTENING_AUDIO_CACHE_DIR`,
   health shows `listeningLibrary.cachePersistent=true`, and — the
   only real proof — `readyClean` in
   `GET /api/listening-audio/manifest` survives a subsequent redeploy
   instead of returning to pending.

Note: a persistent disk pins the service to a single instance and is
attached to that service only; it does not help Cloud Run or local dev.

### Option B (implemented 2027-01-01): Supabase Storage bucket

The durable, host-independent path — no new vendor, no paid disk.
`src/server/supabaseAudioStorage.ts` + cache-through in
`listeningAudioLibrary.ts` and `getOrGenerateAudio` (server.ts):

1. **Private** bucket `bandsprint-audio` (override
   `SUPABASE_AUDIO_BUCKET`), auto-created server-side on first use
   when the secret key is present. Server-only access with
   `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` (never the
   publishable key, never from the browser). Learners keep using the
   existing authenticated routes; the server proxies bytes, so
   range/headers/labels are unchanged. `SUPABASE_AUDIO_CACHE=0`
   disables it entirely.
2. Keys are content-hash deterministic: sections
   `listening/listening_<setId>_s<section>_<planHash>.mp3` (+
   `.meta.json`), short clips `clips/<category>/<hash>.mp3` (+ meta)
   where hash carries text+voice+mastering+profile+version and
   category is vocab/idiom/phrase/collocation/spelling/grammar/
   model/partner/barnaby/question/preview/lexical/feedback/general
   (explicit `audioCategory` on the TTS request wins; otherwise the
   delivery profile derives it). A script/voice/mastering change
   produces new keys; old objects are garbage-collectable by listing
   keys not in the current manifest.
3. Read path: memory → local disk → **bucket** → generate. Write
   path: generate clean → upload MP3 + meta → local cache. Manifest/
   health `readyClean` includes remote-clean sections on a cold
   disk; Play downloads once into local/memory. Prewarm counts
   remote-ready sections as ready (no synthesis, no budget charge)
   and never eagerly downloads the library.
4. **Degraded audio never uploads** and a degraded/legacy remote
   meta is refused on read, so storage can never archive fallback
   quality as clean. Listening segments stay out of the clip cache
   (the mastered section file is canonical).
5. Short clips are **cache-on-first-play** — vocab/idiom/phrase/etc.
   persist after their first clean play; thousands of lexical clips
   are never prewarmed eagerly. The 12 voice samples persist the
   same way via their boot pre-generation.
6. Health: `voice.audioStorage` (configured/reachable, hit/upload
   counters, per-category remote counts) and
   `listeningLibrary.audioStorage` (remoteReadyClean/24). Counts
   only — no keys or object names.

Sizing: ~145 MB sections + small clips — inside the free plan's
1 GB. Egress is one download per section/clip per cold instance;
local+memory caching serves repeats. Owner step: ensure
`SUPABASE_SECRET_KEY` is set on Render (it already is for auth/sync
if those work), deploy, then verify health
`listeningLibrary.audioStorage.configured=true` and that
`remoteReadyClean` climbs and survives a redeploy.

## Problem 3: prewarm vs Gemini quota

Prewarm synthesizes segment-by-segment: warming a cold library costs
**345 segment requests / 115,373 characters** (plus any retries, and
Edge fallback segments if Gemini fails — mixed-provider sections are
converted segment-by-segment, which can re-spend). Doing that in one
boot can exhaust a day's TTS quota and starve live learner requests.
With Gemini quota-dead (`everServed=false` live) Edge is the only
clean provider, so the same budget also bounds background Edge load:
Edge runs serially, prewarm probes at most 3 candidate voices per
segment attempt, and a 429 pauses prewarm admission with escalating
backoff instead of storming the shared egress.

`LISTENING_AUDIO_PREWARM_BUDGET` caps **prewarm** synthesis per UTC
day, in segments:

- Default (unset/invalid): **100 segments/day**. `0` disables prewarm
  synthesis (a fully segment-cached section may still stitch).
  `unlimited` removes the cap (paid quota).
- Cached sections and cached segments cost nothing. Admission needs
  the section's **missing** segment count to fit the remaining
  budget, or the section is skipped whole (smaller later sections
  may still fit). Charging afterwards is progress-based
  (`planPrewarmCharge`): newly synthesized **clean** segments plus a
  1-segment toll per failed generation. A failed pass in a 429
  window, a resume from cached segments, and a degraded publish
  therefore no longer burn the full section size — the audit 6.9
  live state (97/100 used, 1/24 ready) came from exactly that.
  Degraded segments charge nothing scarce, leaving budget for the
  section's clean upgrade; degraded never counts as `readyClean`.
  A section larger than the whole budget (largest: 32 segments) may
  exceed it once on a fresh day, so a small budget can never strand
  it forever. Every skip is logged
  (`prewarm SKIP ... daily prewarm budget exhausted`) and counted in
  the prewarm result; the manifest and health report
  `prewarmBudget {date, budget, usedToday, remainingToday}`.
- The daily counter persists in `.prewarm-budget.json` inside the
  cache dir: on a persistent disk a restart cannot reset and re-spend
  the cap; on ephemeral disk counter and cache reset together.
- **On-demand generation is never capped** — a learner pressing play
  on a pending section generates it immediately regardless of budget.

Days to warm a cold 345-segment library if every generation succeeds
first try (section granularity included; failures add tolls/days):

| Budget/day | Days | Notes |
|---|---|---|
| 30 | ~13 | very conservative free-quota sharing |
| 60 | ~6 | |
| 100 (default) | ~4 | day 1 warms 5 sections (99 segments) |
| 345 / unlimited | 1 | only if the day's quota comfortably exceeds 345 requests + live traffic |

Quota math for the owner: if the Gemini project's TTS limit is
`Q` requests/day and live traffic needs `L`, set the budget to at most
`Q − L`; days to warm ≈ `ceil(345 / budget)` (plus a day if section
sizes strand remainder). Character cost per full warm is 115,373
chars — multiply by the current per-character/per-request TTS price
from the Gemini pricing page (not quoted here; prices change). With a
persistent cache this is a **one-time** cost per content version
(plan-hash change), not a per-deploy cost — that is the whole point of
Option A/B.

Prewarm triggers: production boot by default (90s after start, so
voice-sample pre-generation and first learners get Edge first;
`LISTENING_AUDIO_PREWARM=0` opts out, `=1` forces it outside
production), or authenticated `POST /api/listening-audio/prewarm`.
The background loop retries failed passes with backoff (60s doubling
to 10min) and rechecks budget-skipped passes every 30min. Note the
POST response still says `generating` even when the budget skips
sections — the manifest's `pending`/`readyClean` counts, health
`prewarmBudgetStatus`, and the server log are the truth.

## Env vars summary

| Var | Default | Meaning |
|---|---|---|
| `LISTENING_AUDIO_CACHE_DIR` | unset | Cache dir (persistent mount). Wins over `DATA_DIR`. |
| `DATA_DIR` | unset | Cache becomes `$DATA_DIR/listening-library`. |
| `LISTENING_AUDIO_PREWARM_BUDGET` | `100` | Prewarm segment cap per UTC day; `0` off, `unlimited` uncapped. Set to `100` in `render.yaml`. |
| `LISTENING_AUDIO_PREWARM` | unset | Production: on by default 90s after boot; `0` opts out. Outside production `1` forces it. |
| `GEMINI_TTS_MODEL` | `gemini-2.5-flash-preview-tts` | Gemini TTS model (v1beta); sibling fallback `gemini-2.5-pro-preview-tts`. |
| `GEMINI_TTS_MIN_INTERVAL_MS` | `250` | Min gap between Gemini TTS requests, clamped 100–5000. Free tier is RPM-capped; 429 `retryDelay` (JSON or "Please retry in 4h44m25s") is honoured, capped at 6h. |
| `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | unset | Enables the Supabase Storage audio cache (private `bandsprint-audio` bucket). Without it: local-disk only. |
| `SUPABASE_AUDIO_BUCKET` | `bandsprint-audio` | Bucket name override. |
| `SUPABASE_AUDIO_CACHE` | unset | `0`/`false`/`off` disables the remote audio cache. |
| `ENABLE_TRANSLATE_TTS_FALLBACK` | `true` | Delayed, labelled degraded rescue for listening sections only — never one-line preview/partner/Barnaby/sample clips. Translate serves one female base voice per locale (formant-distinct per persona, still degraded). `false` disables it everywhere (honest 503 + Retry when Gemini+Edge are down). |

## Owner checklist

1. Deploy; read the `[ListeningAudio]` startup line — record
   `ffmpeg=available|MISSING` and `cacheDir/source`.
2. If ffmpeg is MISSING: set `FFMPEG_PATH` or switch to Docker
   runtime (Problem 1); `available` needs no action.
3. Persistence is Option B (Supabase Storage, implemented): confirm
   `SUPABASE_SECRET_KEY` is set on Render and health shows
   `listeningLibrary.audioStorage.configured=true`. Option A (paid
   disk) is now optional belt-and-braces, not required.
4. Set `LISTENING_AUDIO_PREWARM_BUDGET` to fit the real Gemini quota
   minus live-traffic headroom (100/day in `render.yaml` warms a cold
   library in ~4 successful days). On ephemeral disk prewarm still
   runs each boot — that is the cold-cache defence, and the budget
   counter resets together with the cache — but every deploy
   re-spends synthesis until persistence exists.
5. Verify via manifest/health: `readyClean` climbs toward 24
   (`degraded` reported beside it, never inside it), and after
   Option A it stays there across a redeploy.
