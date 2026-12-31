/**
 * Priority-1 security guards (2026-12-31): shared, pure, testable
 * primitives for push-endpoint SSRF defence, trusted-proxy client-IP
 * resolution, provider-token mint rate limiting, and the per-user
 * daily AI-quota path classifier. No secrets, no I/O.
 */
import net from 'node:net';

// ---------------------------------------------------------------------
// Web Push endpoint allowlist (SSRF defence)
//
// A push subscription endpoint is a URL the SERVER POSTs to. Accepting
// any https URL turns subscribe+test/reminder into an SSRF primitive
// (internal metadata services, LAN hosts, arbitrary third parties)
// and lets one account hijack another's endpoint row. Only the real
// browser push services are legitimate endpoints:
//   - FCM (Chrome/Edge/Android): fcm.googleapis.com
//   - Mozilla autopush (Firefox): *.push.services.mozilla.com
//   - WNS (Windows/Edge legacy): *.notify.windows.com
//   - Apple (Safari): web.push.apple.com / *.push.apple.com
// Operators may add exact hosts or ".suffix" entries via
// PUSH_ENDPOINT_ALLOWED_HOSTS (comma-separated) for other push
// services; that is server config, never client input.
// ---------------------------------------------------------------------

export const PUSH_ALLOWED_HOST_SUFFIXES: readonly string[] = [
  'fcm.googleapis.com',
  '.push.services.mozilla.com',
  '.notify.windows.com',
  'web.push.apple.com',
  '.push.apple.com',
];

function extraPushHosts(env: NodeJS.ProcessEnv): string[] {
  return (env.PUSH_ENDPOINT_ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter((h) => /^[a-z0-9.-]+$/.test(h) && h.includes('.'));
}

function hostMatches(hostname: string, entry: string): boolean {
  if (entry.startsWith('.')) {
    // Suffix entry matches subdomains only, never the bare suffix.
    return hostname.length > entry.length && hostname.endsWith(entry);
  }
  return hostname === entry;
}

/**
 * True only for an https URL on a known push-service host: no embedded
 * credentials, no non-standard port, no IP-literal host (allowlist
 * matching already excludes those, kept explicit for clarity).
 */
export function isAllowedPushEndpoint(
  endpoint: unknown,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > 2048) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname || net.isIP(hostname)) return false;
  const allowed = [...PUSH_ALLOWED_HOST_SUFFIXES, ...extraPushHosts(env)];
  return allowed.some((entry) => hostMatches(hostname, entry));
}

// ---------------------------------------------------------------------
// Trusted-proxy client IP resolution (X-Forwarded-For spoofing)
//
// XFF is client-controlled unless a trusted proxy appended to it.
// With N trusted hops, only the last N entries of the chain
// [xff..., remoteAddress] were written by trusted infrastructure;
// the client is the entry just before them. Taking XFF[0] (the old
// WS behaviour) lets any direct client spoof its rate-limit IP.
//   hops = 0: ignore XFF entirely (direct exposure).
//   hops = 1: one proxy (e.g. Render) — client = last XFF entry.
// Configure with TRUST_PROXY_HOPS. Default 1 preserves the existing
// Express `trust proxy: 1` deployment assumption (Render); set 0
// when the process is directly internet-facing.
// ---------------------------------------------------------------------

export function parseTrustProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.TRUST_PROXY_HOPS;
  if (raw === undefined || raw.trim() === '') return 1;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 1;
  return Math.min(5, Math.floor(parsed));
}

function normalizeIp(value: string): string | null {
  let ip = value.trim().toLowerCase();
  if (ip.startsWith('::ffff:') && net.isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  return net.isIP(ip) ? ip : null;
}

export function resolveTrustedClientIp(opts: {
  remoteAddress?: string | null;
  forwardedFor?: string | string[] | null;
  trustProxyHops: number;
}): string {
  const remote = opts.remoteAddress ? normalizeIp(opts.remoteAddress) : null;
  const hops = Math.max(0, Math.floor(opts.trustProxyHops) || 0);
  if (hops === 0) return remote || 'unknown';
  const header = Array.isArray(opts.forwardedFor)
    ? opts.forwardedFor.join(',')
    : opts.forwardedFor || '';
  const chain = header
    .split(',')
    .map((part) => normalizeIp(part))
    .filter((ip): ip is string => ip !== null);
  if (chain.length === 0) return remote || 'unknown';
  // Full chain as seen by us: [...xffEntries, remoteAddress]. The last
  // `hops` entries are trusted proxies; the client sits before them.
  // If the chain is shorter than the trusted depth, the leftmost
  // entry is the best available (proxy appended fewer than expected).
  const idx = chain.length - hops;
  return chain[Math.max(0, idx)] || remote || 'unknown';
}

// ---------------------------------------------------------------------
// Provider-token mint rate limiting
//
// Silent session minting verifies a Firebase/Supabase token with the
// provider on every unauthenticated request carrying one — an
// unauthenticated caller could flood provider verification (and our
// session issuance) unbounded. Two bounds per IP:
//   - attempts: generous ceiling above legitimate audio traffic
//     (already-authenticated requests never reach the limiter).
//   - failures: strict — repeated invalid tokens lock minting for
//     that IP for the window; downstream handlers then 401 honestly.
// ---------------------------------------------------------------------

export const PROVIDER_MINT_MAX_ATTEMPTS_PER_MINUTE = 300;
export const PROVIDER_MINT_MAX_FAILURES_PER_MINUTE = 20;
export const PROVIDER_MINT_WINDOW_MS = 60_000;

export class ProviderMintRateLimiter {
  private attempts = new Map<string, number[]>();
  private failures = new Map<string, number[]>();
  private readonly maxAttempts: number;
  private readonly maxFailures: number;
  private readonly windowMs: number;

  constructor(
    opts: { maxAttempts?: number; maxFailures?: number; windowMs?: number } = {}
  ) {
    this.maxAttempts = opts.maxAttempts ?? PROVIDER_MINT_MAX_ATTEMPTS_PER_MINUTE;
    this.maxFailures = opts.maxFailures ?? PROVIDER_MINT_MAX_FAILURES_PER_MINUTE;
    this.windowMs = opts.windowMs ?? PROVIDER_MINT_WINDOW_MS;
  }

  private recent(map: Map<string, number[]>, ip: string, now: number): number[] {
    const kept = (map.get(ip) || []).filter((t) => now - t < this.windowMs);
    if (kept.length === 0) map.delete(ip);
    else map.set(ip, kept);
    return kept;
  }

  private prune(now: number): void {
    for (const map of [this.attempts, this.failures]) {
      if (map.size <= 1000) continue;
      for (const ip of [...map.keys()]) this.recent(map, ip, now);
    }
  }

  /** Record + judge one mint attempt. False = do not verify/mint. */
  tryAttempt(ip: string, now: number = Date.now()): boolean {
    if (this.recent(this.failures, ip, now).length >= this.maxFailures) return false;
    const attempts = this.recent(this.attempts, ip, now);
    if (attempts.length >= this.maxAttempts) return false;
    attempts.push(now);
    this.attempts.set(ip, attempts);
    this.prune(now);
    return true;
  }

  recordFailure(ip: string, now: number = Date.now()): void {
    const failures = this.recent(this.failures, ip, now);
    failures.push(now);
    this.failures.set(ip, failures);
    this.prune(now);
  }

  /** Test/diagnostic hook. */
  failureCount(ip: string, now: number = Date.now()): number {
    return this.recent(this.failures, ip, now).length;
  }
}

// ---------------------------------------------------------------------
// Per-user daily AI quota: which POST endpoints consume 'ai' quota
// units. Endpoints that already call enforceQuota themselves
// (interactions-chat, decisions/evaluate, /api/questions/*) and the
// TTS bucket (/api/tts/*, listening-audio) are deliberately absent so
// nothing is double-charged. Returns null for non-AI paths.
// ---------------------------------------------------------------------

const AI_QUOTA_EXACT: Record<string, number> = {
  '/api/evaluate-speaking-turn': 2,
  '/api/evaluate-writing': 2,
  '/api/grammar-feedback/speaking': 2,
  '/api/grammar-feedback/writing': 2,
  '/api/evaluate-pronunciation': 2,
  '/api/tutor/chat': 1,
  '/api/ai/chat': 1,
  '/api/mentor/explain': 1,
  '/api/ai/transcribe': 2,
  '/api/ai/live-voice': 2,
  '/api/ai/smart-coach': 1,
  '/api/writing/deep-evaluate': 2,
  '/api/writing/sentence-upgrade': 1,
  '/api/ai/generate-speaking-pilot': 5,
  '/api/did/streams': 5,
  '/api/admin/pipeline/generate': 5,
  '/api/admin/pipeline/run-pilot': 5,
};

const AI_QUOTA_PATTERNS: Array<{ re: RegExp; units: number }> = [
  // AI exam factories (reading/listening/writing/speaking generate).
  { re: /^\/api\/ai\/(reading|listening|writing|speaking)\/generate$/, units: 5 },
  { re: /^\/api\/ai\/(reading|listening|writing|speaking)\/revalidate\/[^/]+$/, units: 2 },
  // D-ID talk turns burn provider credits per call.
  { re: /^\/api\/did\/streams\/[^/]+\/talk$/, units: 2 },
];

export function aiQuotaUnitsForPath(method: string, path: string): number | null {
  if (method.toUpperCase() !== 'POST') return null;
  const clean = path.split('?')[0].replace(/\/+$/, '') || '/';
  if (Object.prototype.hasOwnProperty.call(AI_QUOTA_EXACT, clean)) {
    return AI_QUOTA_EXACT[clean];
  }
  for (const { re, units } of AI_QUOTA_PATTERNS) {
    if (re.test(clean)) return units;
  }
  return null;
}
