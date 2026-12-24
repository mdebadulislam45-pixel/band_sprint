import { logger } from './utils/logger.ts';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const STORE_ROW_ID = 'bandsprint_primary_store';

export function isSupabasePersistenceEnabled(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

export async function hydrateStoreFromSupabase(): Promise<Record<string, any> | null> {
  if (!isSupabasePersistenceEnabled()) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/sprint_kv_store?id=eq.${STORE_ROW_ID}&select=payload`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          Accept: 'application/json'
        },
        signal: AbortSignal.timeout(12000)
      }
    );
    if (!res.ok) {
      logger.warn('SupabaseSync', 'Hydrate returned non-OK status', { status: res.status });
      return null;
    }
    const rows = (await res.json()) as Array<{ payload?: Record<string, any> }>;
    if (Array.isArray(rows) && rows[0]?.payload) {
      logger.info('SupabaseSync', 'Hydrated primary store from Supabase Postgres');
      return rows[0].payload;
    }
  } catch (err) {
    logger.warn('SupabaseSync', 'Failed to hydrate from Supabase', { err });
  }
  return null;
}

let inFlightSync = false;
let latestPendingPayload: Record<string, any> | null = null;
let syncHeldForHydrate = false;

/** Hold syncs until the boot hydrate settles so a fresh empty local store
 *  can never overwrite the remote store before it is read. */
export function holdSupabaseSyncForHydrate(): void { syncHeldForHydrate = true; }
export function releaseSupabaseSyncAfterHydrate(): void {
  syncHeldForHydrate = false;
  if (latestPendingPayload && !inFlightSync) {
    const payload = latestPendingPayload;
    latestPendingPayload = null;
    syncStoreToSupabase(payload);
  }
}

export function syncStoreToSupabase(payload: Record<string, any>): void {
  if (!isSupabasePersistenceEnabled()) return;
  if (syncHeldForHydrate || inFlightSync) {
    // Keep the NEWEST payload; resending the in-flight one dropped writes.
    latestPendingPayload = payload;
    return;
  }
  inFlightSync = true;
  void (async () => {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/sprint_kv_store`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates'
        },
        body: JSON.stringify({
          id: STORE_ROW_ID,
          payload,
          updated_at: new Date().toISOString()
        }),
        signal: AbortSignal.timeout(12000)
      });
      if (!res.ok) {
        logger.warn('SupabaseSync', 'Persist returned non-OK status', { status: res.status });
      }
    } catch (err) {
      logger.warn('SupabaseSync', 'Failed to sync store to Supabase', { err });
    } finally {
      inFlightSync = false;
      if (latestPendingPayload && latestPendingPayload !== payload) {
        const next = latestPendingPayload;
        latestPendingPayload = null;
        syncStoreToSupabase(next);
      } else {
        latestPendingPayload = null;
      }
    }
  })();
}
