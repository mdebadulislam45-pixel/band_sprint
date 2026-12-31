# Impeccable scan — 2026-12-31

Command: `npx -y impeccable detect src --json`

Before: 40 findings — bounce-easing 24, ai-color-palette 10,
border-accent-on-rounded 3, overused-font 2, side-tab 1.
After: 21 findings, exit 0 — all advisory bounce-easing from the
spring/overshoot motion Imran explicitly requested from the reels
(press scale, spring settle, stagger). Kept deliberately; removing it
would undo his reel brief.

Fixed beyond the detector's static reach:
- 19 decorative `blur-3xl` glow blobs removed (auth, onboarding,
  diagnostic, calendar, vocab, writing, listening, hero, guide).
  The examiner avatar halo stays: it encodes speaking state.
- Purple/indigo display headings/numbers → brand emerald.
- Side-tab accent stripe on evidence quote → full hairline border.
- Transcript token `border-b-2` on rounded chips → underline decoration.
- `animate-bounce` icons removed (3).
- Standalone export font Plus Jakarta Sans → brand Hind Siliguri /
  Bricolage Grotesque.
- Redundant hero eyebrow label ("BandSprint Education / Reach your
  band.") removed; heading carries the message.
- No stock-photo URLs (unsplash/picsum/placeholder) anywhere in src;
  no gradient text found. Remaining gradients are functional:
  camera-booth scrims, shimmer sweeps, highlight sweeps, Barnaby art.

Not claimed: live visual feel, OPPO/iOS. Detector is static analysis;
it cannot judge layout taste on real pages.
