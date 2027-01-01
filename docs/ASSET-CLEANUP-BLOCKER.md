# Binary asset cleanup — blocked on a real git push (2027-01-01)

Status: **documented, not done.** Nothing below has been deleted, and
no code pretends otherwise. The snapshot-push path used to ship this
repo cannot carry file deletions, so removing these binaries needs a
real `git rm` + push from a full clone. Until then they ship in every
deploy (`public/` is copied verbatim into `dist/`).

Measured 2027-01-01 on HEAD `0dc15d1`:
`public/` = 25,752,772 bytes (44 files); Barnaby art is ~25.3MB of it.
None of it is precached by the service worker (`globIgnores` covers
`assets/barnaby/**` and `assets/barnaby-3d/**`), and the primary pose
art already loads as 512px WebP data URIs from lazy chunks
(`src/components/barnabyPoses/`), so this weight is deploy/repo size
and a slow fallback path — not first-paint payload.

## Delete outright (zero code references, verified by grep 2027-01-01)

| File | Bytes | Evidence |
|---|---:|---|
| `public/assets/barnaby/0e0a5621c4b5394f8791f56e713c3f69.glb` | 11,166,212 | No `.glb` reference in `src/`, `server.ts`, `index.html`, `vite.config.ts` (only a cache-policy test path string) |
| `public/assets/barnaby/floating.png` | 873,217 | 0 references |
| `public/assets/barnaby/groom.jpg` | 564,017 | 0 references |
| `public/assets/barnaby/idle.jpg` | 534,204 | 0 references |
| `public/assets/barnaby/sleep.jpg` | 465,850 | 0 references |
| `public/assets/barnaby/walk_profile.jpg` | 16,525 | 0 references |
| `public/assets/barnaby/hover.mp4` | 35,459 | Only a comment in `barnabyPhysics.css` |
| `public/assets/barnaby/idle.mp4` | 35,459 | 0 references |
| `public/assets/barnaby/stand.mp4` | 32,183 | Only a comment in `barnabyPhysics.css` |
| `public/assets/barnaby/walk.mp4` | 39,564 | Only a comment in `barnabyPhysics.css` |

Subtotal: **13,762,690 bytes (~13.1 MiB)** with no behaviour change.

## Delete after removing two dead code maps

`BARNABY_POSE_ASSETS` (`src/utils/getBarnabyState.ts`) and
`spritePath` (`src/utils/barnabyStateEngine.ts`, typed in
`src/types/barnaby.ts`) have no consumers. Once those are removed in
the same real-push change, these 1024px PNGs (displayed at 52–84px
when they were used) can go too:

`analyzing.png` 785,258 · `celebrating.png` 1,017,136 ·
`encouraging.png` 888,551 · `greeting.png` 788,355 ·
`studying.png` 860,733 — subtotal **4,340,033 bytes**.

## Replace, then delete (live fallback — do not delete first)

`public/assets/barnaby-3d/*.png` (8 × 1024px, **7,543,168 bytes**
total: stand/idle/think/proud/encourage/hover/walk/sleep) are the
no-WebP / chunk-load-failure fallback in
`BARNABY_POSE_FALLBACK_SRC` (`src/components/BarnabyRig.tsx`).
Safe sequence in a real-push change:

1. Generate 512px WebP (alpha preserved, q≈80) derivatives next to
   them — expected ~25–45KB each, ~0.3MB total vs 7.5MB.
2. Point `BARNABY_POSE_FALLBACK_SRC` at the `.webp` files; keep an
   `onError` path to the transparent pixel (already the pattern).
3. Verify Barnaby renders with WebP data-URI chunks blocked.
4. `git rm` the 8 PNGs in the same push.

## Exact commands for whoever does the real push

```bash
git rm public/assets/barnaby/0e0a5621c4b5394f8791f56e713c3f69.glb \
  public/assets/barnaby/floating.png public/assets/barnaby/groom.jpg \
  public/assets/barnaby/idle.jpg public/assets/barnaby/sleep.jpg \
  public/assets/barnaby/walk_profile.jpg public/assets/barnaby/hover.mp4 \
  public/assets/barnaby/idle.mp4 public/assets/barnaby/stand.mp4 \
  public/assets/barnaby/walk.mp4
# after removing the dead maps above:
git rm public/assets/barnaby/analyzing.png public/assets/barnaby/celebrating.png \
  public/assets/barnaby/encouraging.png public/assets/barnaby/greeting.png \
  public/assets/barnaby/studying.png
npm run build && npm test   # then verify dist/ size drop before pushing
```

Expected result: `public/` 25.8MB → ~7.6MB after step 1+2, → ~0.5MB
after the WebP fallback swap. Re-verify reference counts at push
time; this inventory is only as fresh as 2027-01-01.

Also dead since 2027-01-01: `src/styles/barnabyPhysics.css` (5,152
bytes) is no longer imported anywhere — its only live rule
(`.barnaby-spark-accent`) was inlined into `src/index.css`. Delete it
in the same real push.
