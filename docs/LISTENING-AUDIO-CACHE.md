# Listening-audio cache: ffmpeg, persistence, and prewarm quota

Status: implemented in code (cache-dir env, startup log, daily prewarm
budget, ffmpeg in the Docker image). Persistent storage itself is an
**owner action** (paid Render disk or object storage) — until then the
cache is ephemeral and this doc says exactly what that costs.

## The library in numbers

Measured from `buildListeningAudioPlans(MOCK_EXAM_SETS)`:

| Quantity | Value |
|---|---|
| Sections | 20 (5 sets × 4) |
| Segments (synthesis requests, 1 per segment, before retries/fallback) | **287** |
| Spoken characters | 100,431 |
| Estimated audio length | ~130 minutes total |
| Mastered MP3 size at 128 kbps | ~125 MB total (~6 MB/section avg) + tiny `.meta.json` files |

Segment counts per section, in prewarm order:
`27,6,20,3,29,6,16,3,31,6,21,3,32,6,22,3,27,6,17,3`.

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
  so the Dockerfile is **not used** and ffmpeg's presence in Render's
  native Node environment is **unverified**. The server now logs one
  startup line that settles it:

  ```
  [ListeningAudio] cacheDir=... source=... sections=20 segments=287 prewarmBudget=100 segments/day ffmpeg=available (ffmpeg version ...)
  ```
  or `ffmpeg=MISSING — dialogue stitch will fall back to UNMASTERED ...`.

  Owner step: after the next deploy, search the Render logs for
  `[ListeningAudio]`. If `MISSING`, pick one:
  1. Switch the Render service to Docker runtime (uses this repo's
     Dockerfile, ffmpeg included). This changes the deploy path —
     test on a preview/branch deploy first; build time and image size
     grow (ffmpeg + libs).
  2. Keep native Node and accept unmastered-concat audio until object
     storage (below) lets pre-generated mastered files be served
     regardless of host ffmpeg.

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
`listeningLibrary.cachePersistent` / `audioCachePersistent`.

If the configured dir is not writable (probe-written at startup, so a
read-only mount is caught — e.g. env set before the disk is attached),
the server logs a `WARNING ... falling back` line and uses the
ephemeral dir instead of crashing.

Readiness counts are separated everywhere (health, manifest,
prewarm): `readyClean` = studio/Edge sections, `degraded` =
formant-fallback sections awaiting auto-upgrade, `ready`/`playable`
= both. Never headline `ready` alone. Degraded sections auto-upgrade
after 6h via background prewarm or on learner access (status/Play),
whichever comes first; the client offline pack labels degraded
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
   1 GB is ~8× the ~125 MB library) **and** the
   `LISTENING_AUDIO_CACHE_DIR=/var/data/listening-library` env var.
3. Redeploy; verify the startup log shows
   `cacheDir=/var/data/listening-library source=LISTENING_AUDIO_CACHE_DIR`
   and that `GET /api/listening-audio/manifest` keeps `ready` counts
   across a subsequent deploy.

Note: a persistent disk pins the service to a single instance and is
attached to that service only; it does not help Cloud Run or local dev.

### Option B (planned, not implemented): Supabase Storage bucket

The durable, host-independent path. The project already uses Supabase,
so no new vendor. Migration plan:

1. Create a **private** bucket, e.g. `listening-audio`. Keys mirror the
   disk filenames: `listening_<setId>_s<section>_<planHash>.mp3` plus
   the `.meta.json` beside it. Content-hash keys mean a script/voice
   change produces new keys; old objects are garbage-collectable by
   listing keys not in the current manifest.
2. Server-only access with the existing secret/service-role key
   (never the publishable/anon key, never from the browser). Learners
   keep using `GET /api/listening-audio/:setId/:section.mp3`; the
   server streams from storage (or 302s to a short-lived signed URL).
3. Read path becomes: local cache → bucket head/get → generate.
   Write path: generate → upload MP3 + meta → write local cache.
   Manifest `ready` = meta exists in bucket or locally.
4. Backfill: run prewarm once with the bucket enabled (budget-capped,
   see below); or upload an existing warm `.audio_cache` directory
   with a one-off script using the same key names.
5. Keep the local disk as a read-through cache; ephemeral loss then
   costs a bucket download, not re-synthesis.

Sizing: ~125 MB for the current library — check the Supabase plan's
included storage/egress before enabling; egress is one ~6 MB download
per learner-section unless the server caches locally after first fetch
(it does, per instance). No code for this exists yet; it needs its own
change touching `listeningAudioLibrary.ts` storage calls only (the
synthesizer/stitcher injection points stay as they are).

## Problem 3: prewarm vs Gemini quota

Prewarm synthesizes segment-by-segment: warming a cold library costs
**287 segment requests / 100,431 characters** (plus any retries, and
Edge fallback segments if Gemini fails — mixed-provider sections are
rejected and retried later, which can re-spend). Doing that in one
boot can exhaust a day's TTS quota and starve live learner requests.

`LISTENING_AUDIO_PREWARM_BUDGET` caps **prewarm** synthesis per UTC
day, in segments:

- Default (unset/invalid): **100 segments/day**. `0` disables prewarm
  synthesis. `unlimited` removes the cap (paid quota).
- Cached sections cost nothing. An uncached section is charged its
  full segment count before synthesis (conservative: a mid-section
  failure already spent quota) and is skipped whole if it no longer
  fits; smaller later sections may still fit. A section larger than
  the whole budget (largest: 32 segments) may exceed it once on a
  fresh day, so a small budget can never strand it forever. Every skip is logged
  (`prewarm SKIP ... daily prewarm budget exhausted`) and counted in
  the prewarm result; the manifest reports `ready`, `pending`, and
  `prewarmBudget {date, budget, usedToday, remainingToday}`.
- The daily counter persists in `.prewarm-budget.json` inside the
  cache dir: on a persistent disk a restart cannot reset and re-spend
  the cap; on ephemeral disk counter and cache reset together.
- **On-demand generation is never capped** — a learner pressing play
  on a pending section generates it immediately regardless of budget.

Days to warm a cold 287-segment library (section granularity included):

| Budget/day | Days | Notes |
|---|---|---|
| 30 | ~10 | very conservative free-quota sharing |
| 60 | ~5 | |
| 100 (default) | ~3 | day 1 warms 8 sections (100 segments exactly) |
| 287 / unlimited | 1 | only if the day's quota comfortably exceeds 287 requests + live traffic |

Quota math for the owner: if the Gemini project's TTS limit is
`Q` requests/day and live traffic needs `L`, set the budget to at most
`Q − L`; days to warm ≈ `ceil(287 / budget)` (plus a day if section
sizes strand remainder). Character cost per full warm is 100,431
chars — multiply by the current per-character/per-request TTS price
from the Gemini pricing page (not quoted here; prices change). With a
persistent cache this is a **one-time** cost per content version
(plan-hash change), not a per-deploy cost — that is the whole point of
Option A/B.

Prewarm triggers (unchanged): `LISTENING_AUDIO_PREWARM=1` at boot, or
authenticated `POST /api/listening-audio/prewarm`. Note the POST
response still says `generating` even when the budget skips sections —
the manifest's `pending` count and the server log are the truth.

## Env vars summary

| Var | Default | Meaning |
|---|---|---|
| `LISTENING_AUDIO_CACHE_DIR` | unset | Cache dir (persistent mount). Wins over `DATA_DIR`. |
| `DATA_DIR` | unset | Cache becomes `$DATA_DIR/listening-library`. |
| `LISTENING_AUDIO_PREWARM_BUDGET` | `100` | Prewarm segment cap per UTC day; `0` off, `unlimited` uncapped. Set to `100` in `render.yaml`. |
| `LISTENING_AUDIO_PREWARM` | unset | `1` = prewarm 5s after boot (existing behavior). |
| `GEMINI_TTS_MODEL` | `gemini-2.5-flash-preview-tts` | Gemini TTS model (v1beta); sibling fallback `gemini-2.5-pro-preview-tts`. |
| `GEMINI_TTS_MIN_INTERVAL_MS` | `250` | Min gap between Gemini TTS requests, clamped 100–5000. Free tier is RPM-capped; 429 `retryDelay` (JSON or "Please retry in 4h44m25s") is honoured, capped at 6h. |
| `ENABLE_TRANSLATE_TTS_FALLBACK` | `false` | Opt-in only. Translate serves one female base voice per locale (all personas same); off = honest 503 + Retry when Gemini+Edge are down. |

## Owner checklist

1. Deploy; read the `[ListeningAudio]` startup line — record
   `ffmpeg=available|MISSING` and `cacheDir/source`.
2. If ffmpeg is MISSING on Render: decide Docker runtime vs waiting
   for object storage (Problem 1).
3. Decide persistence: upgrade to Starter+ and uncomment the disk
   block + env var (Option A), or schedule the Supabase Storage
   migration (Option B). Until then, expect cache loss per deploy.
4. Set `LISTENING_AUDIO_PREWARM_BUDGET` to fit the real Gemini quota
   minus live-traffic headroom; enable `LISTENING_AUDIO_PREWARM=1`
   only once persistence exists (otherwise every deploy re-spends).
5. Verify via manifest: `ready` climbs to 20 and stays there across
   a redeploy.
