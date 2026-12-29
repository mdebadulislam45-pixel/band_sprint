/**
 * Single source of truth for BandSprint access policy (Phase F).
 *
 * Owner decision (2026-12-23): EVERYTHING IS FREE for now. A subscription
 * may be introduced later; until then no feature is paywalled and no
 * payment is taken. All billing/entitlement code stays in place and is
 * gated behind ALL_FEATURES_FREE — flipping this one flag back to false
 * restores the previous plan limits, checkout, trial and promo paths.
 *
 * This module is imported by both the client bundle and the server
 * (src/server/*), so it must stay dependency-free and side-effect-free.
 */

/** When true, every authenticated user has access to every feature. */
export const ALL_FEATURES_FREE = true;

import { DEFAULT_SITE_URL } from './siteUrl.ts';

/**
 * Canonical live origin (default host; env-driven resolution lives
 * in siteUrl.ts). Use this instead of hard-coding the host.
 */
export const SITE_ORIGIN = DEFAULT_SITE_URL;

/** Short honest message for checkout/trial/promo/payment attempts. */
export const FREE_FOR_NOW_MESSAGE =
  'Everything is free right now — no payment needed.';

/** Longer copy for pricing/legal surfaces. */
export const FREE_FOR_NOW_DETAIL =
  'Everything on BandSprint is free right now: all features are unlocked ' +
  'for every account, with no card and no payment. Paid plans may be ' +
  'introduced later; if that happens, pricing will be announced in the ' +
  'app before anything is charged.';

/** Toast copy when a legacy premium/subscription entry point is tapped. */
export const FREE_FOR_NOW_TOAST =
  'Everything is free right now — all features are unlocked, no payment needed.';
