// BandSprint app-icon generator.
//
// The logo is three flat polygons (see docs/LOGO.md), so the PWA /
// apple-touch PNGs can be rasterised at build time with no image
// library and no binary files in git. vite.config.ts calls
// generateIcons(distDir) on every build; run it by hand with
// `node scripts/generateIcons.mjs [outDir]` to refresh public/.
//
// Geometry is defined once, in a 256x256 space, and must stay in step
// with public/favicon.svg and src/components/common/BandSprintMark.tsx.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const EMERALD = [15, 76, 69, 255]; // #0F4C45
const AMBER = [244, 166, 42, 255]; // #F4A62A
const IVORY = [247, 249, 248, 255]; // #F7F9F8
const CLEAR = [0, 0, 0, 0];

// The mark, in 256-space. Each entry is a list of sub-polygons filled
// with the even-odd rule (outer bowl + its counter).
const STEM_UPPER = [[[48, 44], [88, 44], [88, 124], [48, 124]]];
const STEM_LOWER = [[[48, 132], [88, 132], [88, 212], [48, 212]]];
const UPPER_BOWL = [
  [[88, 44], [150, 44], [198, 84], [150, 124], [88, 124]],
  [[106, 72], [138, 72], [160, 84], [138, 96], [106, 96]],
];
const LOWER_BOWL = [
  [[88, 132], [158, 132], [208, 172], [158, 212], [88, 212]],
  [[106, 160], [146, 160], [170, 172], [146, 184], [106, 184]],
];

function roundedRectPolygon(x, y, w, h, r, steps = 24) {
  const pts = [];
  const corners = [
    [x + w - r, y + r, -Math.PI / 2],
    [x + w - r, y + h - r, 0],
    [x + r, y + h - r, Math.PI / 2],
    [x + r, y + r, Math.PI],
  ];
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = start + (i / steps) * (Math.PI / 2);
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return [pts];
}

/** Shapes for one icon mode, back to front. */
function shapesFor(mode) {
  if (mode === 'maskable') {
    // Full-bleed emerald; mark shrunk into the maskable safe zone.
    return [
      { polys: [[[0, 0], [256, 0], [256, 256], [0, 256]]], fill: EMERALD },
      { polys: STEM_UPPER, fill: IVORY, scale: 0.78, offset: 28 },
      { polys: STEM_LOWER, fill: AMBER, scale: 0.78, offset: 28 },
      { polys: UPPER_BOWL, fill: IVORY, scale: 0.78, offset: 28 },
      { polys: LOWER_BOWL, fill: AMBER, scale: 0.78, offset: 28 },
    ];
  }
  if (mode === 'apple') {
    // iOS rounds the corners itself: full-bleed, no transparency.
    return [
      { polys: [[[0, 0], [256, 0], [256, 256], [0, 256]]], fill: EMERALD },
      { polys: STEM_UPPER, fill: IVORY, scale: 0.92, offset: 10 },
      { polys: STEM_LOWER, fill: AMBER, scale: 0.92, offset: 10 },
      { polys: UPPER_BOWL, fill: IVORY, scale: 0.92, offset: 10 },
      { polys: LOWER_BOWL, fill: AMBER, scale: 0.92, offset: 10 },
    ];
  }
  // 'tile': rounded emerald tile on transparency (favicon / PWA "any").
  return [
    { polys: roundedRectPolygon(8, 8, 240, 240, 56), fill: EMERALD },
    { polys: STEM_UPPER, fill: IVORY },
    { polys: STEM_LOWER, fill: AMBER },
    { polys: UPPER_BOWL, fill: IVORY },
    { polys: LOWER_BOWL, fill: AMBER },
  ];
}

/** Scanline even-odd fill of transformed polygons into an RGBA buffer. */
function fillPolys(buf, w, h, polys, fill, scale, offset) {
  const edges = [];
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      edges.push([
        (offset + x1 * scale) * (w / 256),
        (offset + y1 * scale) * (h / 256),
        (offset + x2 * scale) * (w / 256),
        (offset + y2 * scale) * (h / 256),
      ]);
    }
  }
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    const xs = [];
    for (const [x1, y1, x2, y2] of edges) {
      if ((y1 <= yc && y2 > yc) || (y2 <= yc && y1 > yc)) {
        xs.push(x1 + ((yc - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.round(xs[i]));
      const to = Math.min(w, Math.round(xs[i + 1]));
      for (let x = from; x < to; x++) {
        const o = (y * w + x) * 4;
        buf[o] = fill[0];
        buf[o + 1] = fill[1];
        buf[o + 2] = fill[2];
        buf[o + 3] = fill[3];
      }
    }
  }
}

/** Render one icon to an RGBA buffer (3x supersampled, box-downsampled). */
export function renderIcon(size, mode = 'tile') {
  const SS = 3;
  const W = size * SS;
  const hi = new Uint8Array(W * W * 4);
  for (const shape of shapesFor(mode)) {
    fillPolys(hi, W, W, shape.polys, shape.fill, shape.scale ?? 1, shape.offset ?? 0);
  }
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const o = ((y * SS + dy) * W + (x * SS + dx)) * 4;
          const alpha = hi[o + 3] / 255;
          r += hi[o] * alpha;
          g += hi[o + 1] * alpha;
          b += hi[o + 2] * alpha;
          a += hi[o + 3];
        }
      }
      const n = SS * SS;
      const o = (y * size + x) * 4;
      const avgA = a / n;
      out[o + 3] = Math.round(avgA);
      if (avgA > 0) {
        out[o] = Math.round(r / n / (avgA / 255));
        out[o + 1] = Math.round(g / n / (avgA / 255));
        out[o + 2] = Math.round(b / n / (avgA / 255));
      }
    }
  }
  return out;
}

// --- Minimal PNG encoder (RGBA, filter 0) -------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

export function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * size * 4, size * 4).copy(
      raw,
      y * (size * 4 + 1) + 1
    );
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function iconPng(size, mode = 'tile') {
  return encodePng(renderIcon(size, mode), size);
}

// Versioned filenames (…-v3.png): Chrome/Android only refresh an
// installed PWA's home-screen icon when the manifest icon URL
// changes, so a new logo MUST ship under new URLs or installed
// apps keep the old mark forever. Bump the version on logo change.
export const ICON_VERSION = 3;
export const ICON_FILES = [
  ['bandsprint-192-v3.png', 192, 'tile'],
  ['bandsprint-512-v3.png', 512, 'tile'],
  ['bandsprint-maskable-512-v3.png', 512, 'maskable'],
  ['apple-touch-icon-v3.png', 180, 'apple'],
  // Legacy names kept for notifications / favicon.ico route.
  ['pwa-192x192.png', 192, 'tile'],
  ['pwa-512x512.png', 512, 'tile'],
  ['pwa-maskable-512x512.png', 512, 'maskable'],
  ['apple-touch-icon.png', 180, 'apple'],
  ['icon-192.png', 192, 'tile'],
  ['icon-512.png', 512, 'tile'],
];

export function generateIcons(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const [name, size, mode] of ICON_FILES) {
    fs.writeFileSync(path.join(outDir, name), iconPng(size, mode));
    written.push(name);
  }
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2] || 'public';
  const written = generateIcons(outDir);
  console.log(`Wrote ${written.length} icons to ${outDir}: ${written.join(', ')}`);
}
