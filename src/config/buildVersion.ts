/**
 * Build stamp injected by Vite define at build time (see vite.config.ts:
 * VITE_BUILD_VERSION env, else the build's ISO timestamp).
 *
 * Audit 6.1: the stamp used to live only in a hidden data attribute on
 * Barnaby, so a stale PWA shell was indistinguishable from a fresh one
 * by eye. Headers now render it visibly (formatBuildVersion) and keep
 * the raw value in data-build-version for support/QA.
 */
export const BUILD_VERSION: string =
  (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_BUILD_VERSION || 'dev';

/**
 * Human label for the header chip. ISO build timestamps become a short
 * date + time in the viewer's timezone ("30 Dec 2026 · 15:28"); a
 * non-date stamp (e.g. a git SHA passed via VITE_BUILD_VERSION) is
 * shown trimmed, and 'dev' stays 'dev' so local builds never fake a
 * release date.
 */
export function formatBuildVersion(raw: string = BUILD_VERSION): string {
  const value = (raw || '').trim();
  if (!value || value === 'dev') return 'dev';
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const date = parsed.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    const time = parsed.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${date} · ${time}`;
  }
  return value.length > 18 ? value.slice(0, 18) : value;
}
