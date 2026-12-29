/**
 * Canonical site URL — one knob for the domain switch.
 *
 * Today BandSprint lives at https://band-sprint.onrender.com and
 * bandsprint.app is NOT bought. Every canonical/OG/sitemap/robots/
 * manifest URL must keep pointing at the live host until the owner
 * buys a domain and flips the env vars (docs/DOMAIN-READINESS.md).
 *
 * Precedence (build time, vite.config.ts): VITE_SITE_URL, then
 * APP_URL, then DEFAULT_SITE_URL. Server side, APP_URL feeds
 * seoShell (canonical/OG/sitemap). Client side, vite.config defines
 * import.meta.env.VITE_SITE_URL from the same resolved value, so a
 * single APP_URL change + redeploy moves every surface together.
 *
 * Dependency-free and side-effect-free: imported by the client
 * bundle, the server (seoShell) and vite.config.ts. Never read
 * import.meta.env or process.env in here — callers pass the value.
 */

export const DEFAULT_SITE_URL = 'https://band-sprint.onrender.com';

/**
 * Normalise a candidate site URL to a bare origin, or null when it
 * is not safe to publish as canonical. Accepts https anywhere and
 * http only for localhost (local dev). Rejects credentials, paths
 * other than "/", query strings and fragments — a canonical origin
 * must never carry them, and a malformed APP_URL must fall back to
 * the live default instead of poisoning every canonical tag.
 */
export function normalizeSiteUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  const isLocalhost =
    url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(isLocalhost && url.protocol === 'http:')) {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  if (url.search || url.hash) return null;
  return url.origin;
}

/** First valid candidate wins; otherwise the live default host. */
export function resolveSiteUrl(
  ...candidates: Array<string | undefined | null>
): string {
  for (const candidate of candidates) {
    const normalized = normalizeSiteUrl(candidate);
    if (normalized) return normalized;
  }
  return DEFAULT_SITE_URL;
}

/** Absolute canonical URL for an app path on the resolved origin. */
export function canonicalUrl(
  path: string,
  ...candidates: Array<string | undefined | null>
): string {
  const base = resolveSiteUrl(...candidates);
  const clean = path.startsWith('/') ? path : `/${path}`;
  return clean === '/' ? `${base}/` : `${base}${clean}`;
}

/** Bare host (no scheme) for honest copy that names the live site. */
export function siteHost(
  ...candidates: Array<string | undefined | null>
): string {
  return new URL(resolveSiteUrl(...candidates)).host;
}
