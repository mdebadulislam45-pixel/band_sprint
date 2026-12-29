# Proof checklist — what code cannot prove

Honest status board for the trust/infra gaps. A row is only "done"
with dated evidence attached (screenshot, log line, link); a green
CI run, a health check, or a maker's self-score is not proof of the
student-facing claim. Copy the table per release candidate and fill
`Evidence` + `Date / build` — leave `NOT TESTED` until then.

## Owner / device / human gates (cannot be done from the repo)

| # | Claim to prove | How (owner action) | Pass bar | Status | Evidence | Date / build |
|---|---|---|---|---|---|---|
| 1 | Works on the owner's OPPO A5 | Install PWA from the live site, sign in once, run one CD Listening section + one Speaking partner call | Install shows Installed; no re-login for audio; audio audible first Play | NOT TESTED | | |
| 2 | Voices distinct + studio quality by ear | Preview every partner/examiner voice in Settings, then hear the same voices in Practice + CD mock | Each voice recognisably different; preview = actual; no silent/robotic start | NOT TESTED | | |
| 3 | 5-student mock | 5 real students each complete one full CD mock on their own devices; collect completion + where they got stuck | 5/5 finish without owner rescue; blockers logged as feedback references | NOT TESTED | | |
| 4 | Custom domain live | Buy bandsprint.app, then `docs/DOMAIN-READINESS.md` checklist in one sitting | Canonical/OG/sitemap/robots + Google chooser all show bandsprint.app; old host still loads | NOT BOUGHT | | |
| 5 | Support mailbox | Create + monitor a real mailbox, list it on /support, send a test message and reply | Test message received and answered from the published address | NO MAILBOX (form only, no reply guaranteed) | | |
| 6 | Google chooser branding | `docs/GOOGLE-CHOOSER-DOMAIN.md` owner steps (OAuth redirect URI, Firebase authorized domain, env flip, redeploy) | Private-window chooser reads "to continue to band-sprint.onrender.com" (later bandsprint.app); sign-in completes | NOT TESTED | | |
| 7 | No cold-start / persistent audio cache | Upgrade Render to Starter+, uncomment `disk:` + `LISTENING_AUDIO_CACHE_DIR` in `render.yaml`, redeploy | Startup log shows `cacheDir=/var/data/listening-library`; cache survives a redeploy; first load after idle is not slow | FREE PLAN (spin-down + ephemeral cache) | | |
| 8 | Cambridge licence | Licence enquiry reply on file before any official test/audio is hosted | Written licence, or stay original-practice-only | AWAITING REPLY | | |

## Repo-side gates (run per release candidate)

| # | Check | Command / where | Pass bar | Status |
|---|---|---|---|---|
| 9 | Typecheck | `npm run lint` (CI job: Typecheck) | Exit 0, client + server | CI |
| 10 | Full test suite, bounded | CI test shards 1-4 (`npm run test:shard -- --shard N --total 4` reproduces one locally) | All 4 shards green; a red shard names its files, never silently skipped | CI (sharded 2026-12-29; suite green only when all shards pass on the same commit) |
| 11 | Production build | `npm run build` (CI job: Production build) | Exit 0; canonical/OG in `dist/index.html` match `APP_URL` | CI |
| 12 | Health check meaning | Render `healthCheckPath: /healthz` | Green = process up only; never quoted as audio/auth proof | BY DESIGN |
| 13 | Support honesty | /support + Contact modal + legal section 1 | No invented mailbox; feedback expectations (stored, reference ID, no guaranteed reply) stated before sending | IN CODE + TEST |
| 14 | Domain readiness | `src/config/siteUrl.ts` + tests | Unset/malformed `APP_URL` falls back to live host; valid domain moves canonical/OG/images/sitemap together | IN CODE + TEST |

## Rules

- Never upgrade a row on the basis of code reading alone: rows 1-8
  need a device, an ear, a student, a purchase, or a console.
- Record the exact build/commit next to every pass; a pass on an
  old build does not cover a new deploy.
- If a row fails, write what failed in Evidence — a failed proof
  recorded honestly is worth more than a claimed pass.
