/**
 * SPA fallback guard (regression fix 2026-12-24).
 *
 * After a deploy, a stale precached shell references hashed chunk files
 * that no longer exist. The production SPA fallback must NOT answer
 * those requests with index.html (200 text/html): dynamic import()
 * then fails with a MIME error and every lazy route lands on the
 * error boundary ("Something went wrong / The this page could not
 * load"), while already-loaded Home keeps working.
 *
 * Asset/file-like paths 404; only extensionless app routes get the shell.
 */
export function isAssetLikePath(pathname: string): boolean {
  return pathname.startsWith('/assets/') || /\.[a-z0-9]{2,12}$/i.test(pathname);
}
