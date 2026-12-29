import { logger } from './utils/logger.ts';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
// New sb_secret_… preferred; legacy service_role JWT still accepted.
const SUPABASE_KEY = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
// New secret keys are not JWTs and must go ONLY in the apikey header;
// sending one as Authorization: Bearer fails. Legacy service_role IS a
// JWT and PostgREST expects it as Bearer to assume the service_role.
export function supabaseRestHeaders(key: string = SUPABASE_KEY): Record<string, string> {
  return key.startsWith('sb_')
    ? { apikey: key }
    : { apikey: key, Authorization: `Bearer ${key}` };
}
const STORE_ROW_ID = 'bandsprint_primary_store';

/**
 * Hydrate outcome, fail-closed (takeover security 2026-12-29).
 *
 * The old API returned `null` for BOTH "no remote row yet" and "the
 * read failed", and the caller then released the sync hold and
 * persisted the local store — so a transient Supabase outage at boot
 * could overwrite the real remote store with a fresh/empty local one.
 * Callers must now distinguish:
 * - `found`: remote payload read successfully; merge, then sync.
 * - `not-found`: read succeeded and no row exists; local is the
 *   source of truth and may be uploaded.
 * - `failed`: read did not succeed (network, non-OK, malformed or
 *   corrupt payload, or persistence not configured). The remote state
 *   is UNKNOWN: never persist/overwrite it, keep sync held.
 */
export type HydrateStoreResult =
  | { status: 'found'; payload: Record<string, any> }
  | { status: 'not-found' }
  | { status: 'failed'; reason: string };

export interface SupabaseSync {
  isEnabled(): boolean;
  hydrate(): Promise<HydrateStoreResult>;
  /** Hold syncs until the boot hydrate settles (or forever, on failure). */
  holdForHydrate(): void;
  releaseAfterHydrate(): void;
  isSyncHeld(): boolean;
  /** True while a snapshot newer than the last acknowledged send exists. */
  hasUnsyncedChanges(): boolean;
  sync(payload: Record<string, any>): void;
}

export interface SupabaseSyncDeps {
  url: string;
  key: string;
  fetchImpl?: typeof fetch;
}

function isPlainObject(v: unknown): v is Record<string, any> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function createSupabaseSync(deps: SupabaseSyncDeps): SupabaseSync {
  const url = (deps.url || '').trim().replace(/\/$/, '');
  const key = (deps.key || '').trim();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const enabled = Boolean(url && key);

  let syncHeldForHydrate = false;
  let inFlight = false;
  // Dirty-version tracking: every sync() snapshots the payload (deep
  // clone — callers pass the live store object and keep mutating it)
  // and bumps the version. A write that lands while a send is in
  // flight therefore has a higher version than the in-flight send and
  // is resent afterwards, even when it is the same object reference.
  let versionCounter = 0;
  let lastSentVersion = 0;
  let pending: { version: number; snapshot: Record<string, any> } | null = null;

  async function hydrate(): Promise<HydrateStoreResult> {
    if (!enabled) return { status: 'failed', reason: 'not-configured' };
    try {
      const res = await fetchImpl(
        `${url}/rest/v1/sprint_kv_store?id=eq.${STORE_ROW_ID}&select=payload`,
        {
          headers: { ...supabaseRestHeaders(key), Accept: 'application/json' },
          signal: AbortSignal.timeout(12000)
        }
      );
      if (!res.ok) {
        logger.warn('SupabaseSync', 'Hydrate returned non-OK status', { status: res.status });
        return { status: 'failed', reason: `http-${res.status}` };
      }
      const rows = (await res.json()) as unknown;
      if (!Array.isArray(rows)) {
        logger.warn('SupabaseSync', 'Hydrate returned a non-array body');
        return { status: 'failed', reason: 'malformed-response' };
      }
      if (rows.length === 0) return { status: 'not-found' };
      const payload = (rows[0] as { payload?: unknown })?.payload;
      if (!isPlainObject(payload)) {
        // A row exists but its payload is missing/corrupt: overwriting
        // it with the local store could destroy recoverable data.
        logger.warn('SupabaseSync', 'Hydrate row has a missing or corrupt payload');
        return { status: 'failed', reason: 'corrupt-payload' };
      }
      logger.info('SupabaseSync', 'Hydrated primary store from Supabase Postgres');
      return { status: 'found', payload };
    } catch (err) {
      logger.warn('SupabaseSync', 'Failed to hydrate from Supabase', { err });
      return { status: 'failed', reason: 'request-error' };
    }
  }

  function pump(): void {
    if (!enabled || syncHeldForHydrate || inFlight || !pending) return;
    const { version, snapshot } = pending;
    pending = null;
    inFlight = true;
    void (async () => {
      let ok = false;
      try {
        const res = await fetchImpl(`${url}/rest/v1/sprint_kv_store`, {
          method: 'POST',
          headers: {
            ...supabaseRestHeaders(key),
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates'
          },
          body: JSON.stringify({
            id: STORE_ROW_ID,
            payload: snapshot,
            updated_at: new Date().toISOString()
          }),
          signal: AbortSignal.timeout(12000)
        });
        ok = res.ok;
        if (!res.ok) {
          logger.warn('SupabaseSync', 'Persist returned non-OK status', { status: res.status });
        }
      } catch (err) {
        logger.warn('SupabaseSync', 'Failed to sync store to Supabase', { err });
      } finally {
        inFlight = false;
        if (ok && version > lastSentVersion) lastSentVersion = version;
        if (!ok && !pending) {
          // Keep the failed snapshot dirty (a newer write, the next
          // sync() call, or an explicit release retries it) instead of
          // silently dropping it — but do not hot-loop retrying here.
          pending = { version, snapshot };
        } else if (pending && pending.version > version) {
          // Writes landed during the in-flight send: resend newest.
          pump();
        }
      }
    })();
  }

  return {
    isEnabled: () => enabled,
    hydrate,
    holdForHydrate(): void {
      syncHeldForHydrate = true;
    },
    releaseAfterHydrate(): void {
      syncHeldForHydrate = false;
      pump();
    },
    isSyncHeld: () => syncHeldForHydrate,
    hasUnsyncedChanges: () =>
      inFlight || (pending !== null && pending.version > lastSentVersion),
    sync(payload: Record<string, any>): void {
      if (!enabled) return;
      // Snapshot at call time: the caller mutates the live store, and
      // the wire format is JSON anyway, so clone through JSON.
      let snapshot: Record<string, any>;
      try {
        snapshot = JSON.parse(JSON.stringify(payload)) as Record<string, any>;
      } catch (err) {
        logger.warn('SupabaseSync', 'Store payload is not JSON-serializable; sync skipped', { err });
        return;
      }
      versionCounter += 1;
      pending = { version: versionCounter, snapshot };
      pump();
    }
  };
}

const defaultSync = createSupabaseSync({ url: SUPABASE_URL, key: SUPABASE_KEY });

export function isSupabasePersistenceEnabled(): boolean {
  return defaultSync.isEnabled();
}

export function hydrateStoreFromSupabase(): Promise<HydrateStoreResult> {
  return defaultSync.hydrate();
}

/** Hold syncs until the boot hydrate settles so a fresh empty local store
 *  can never overwrite the remote store before it is read. On hydrate
 *  failure the hold is NEVER released (fail-closed). */
export function holdSupabaseSyncForHydrate(): void {
  defaultSync.holdForHydrate();
}
export function releaseSupabaseSyncAfterHydrate(): void {
  defaultSync.releaseAfterHydrate();
}
export function isSupabaseSyncHeld(): boolean {
  return defaultSync.isSyncHeld();
}
export function hasUnsyncedSupabaseChanges(): boolean {
  return defaultSync.hasUnsyncedChanges();
}

export function syncStoreToSupabase(payload: Record<string, any>): void {
  defaultSync.sync(payload);
}
