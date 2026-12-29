# BandSprint logo

## The mark

A **B whose two bowls are forward arrows**.

- **Band** — the IELTS score the student is chasing.
- **Arrows** — the sprint: daily, forward, no standing still.
- The stem splits with the bowls: ivory/emerald above, amber below,
  separated by an 8-unit gap so the two arrows read as two sprints.
  The bigger lower arrow is deliberate: progress is the heavy part.
  Counters are 24 units tall — the first version's 16-unit slits
  vanished at favicon size; these survive 16px.

It replaced a blue gradient shield with a gold sparkle that matched
nothing else in the product. Flat colour only — no gradients, no glow,
no sparkle, no glass. Those are the tells that make a site look
machine-made, and the logo sets the tone for everything under it.

## Colours

| Role | Colour |
| --- | --- |
| Tile / upper bowl on light | Deep Emerald `#0F4C45` |
| Lower bowl | Electric Amber `#F4A62A` |
| Upper bowl on emerald or dark | Warm Ivory `#F7F9F8` |
| Dark background | Midnight Green `#0B2522` |

## Files

| File | Use |
| --- | --- |
| `public/logo.svg` | Primary logo, emerald tile |
| `public/logo-mark.svg` | Standalone mark for light backgrounds |
| `public/favicon.svg` | Browser tab (same tile, reads at 16px) |
| `src/components/common/BandSprintMark.tsx` | In-app mark, light/dark variants |
| `scripts/generateIcons.mjs` | Rasterises the PWA / apple-touch PNGs |

The PNG icons (`pwa-192x192`, `pwa-512x512`, `pwa-maskable-512x512`,
`apple-touch-icon`, `icon-192`, `icon-512`) are generated from the same
geometry at build time by a Vite plugin, so they can never drift from
the SVG and no binary icons need to be committed. Refresh the copies in
`public/` by hand with `node scripts/generateIcons.mjs public`.

## Rules

- Clear space: at least the width of the stem on every side.
- Minimum size: 16px (favicon). Below that, don't use it.
- Don't recolour the amber bowl, rotate the mark, add effects, or put
  the standalone mark on a busy photo — use the tile instead.
- Wordmark sits to the right of the mark: "BandSprint" in the display
  font, tagline "Reach your band." underneath (see `BandSprintLogo`).
- Geometry lives in three places that must stay in step:
  `public/favicon.svg`, `BandSprintMark.tsx`, `scripts/generateIcons.mjs`.
  `logoBrand20261229.test.ts` guards the palette and the generator.
