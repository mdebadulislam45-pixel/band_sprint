import { useCallback, useEffect, useState } from 'react';

export const LEARN_BANGLA_STORAGE_KEY = 'bandsprint_learn_bangla_layer_v1';
export const LEARN_BANGLA_TOGGLED_EVENT = 'bandsprint_learn_bangla_toggled';

export function loadLearnBanglaEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    const raw = localStorage.getItem(LEARN_BANGLA_STORAGE_KEY);
    if (raw === null) return true;
    return raw === 'true' || raw === '1';
  } catch {
    return true;
  }
}

export function saveLearnBanglaEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LEARN_BANGLA_STORAGE_KEY, enabled ? 'true' : 'false');
    }
  } catch {
    // Ignore storage quota / private browsing issues
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ enabled: boolean }>(LEARN_BANGLA_TOGGLED_EVENT, {
        detail: { enabled }
      })
    );
  }
}

export function useLearnBanglaToggle(): [
  boolean,
  (next: boolean) => void,
  () => void
] {
  const [enabled, setEnabledState] = useState<boolean>(() => loadLearnBanglaEnabled());

  useEffect(() => {
    const onSync = (evt: Event) => {
      const custom = evt as CustomEvent<{ enabled?: boolean }>;
      if (typeof custom.detail?.enabled === 'boolean') {
        setEnabledState(custom.detail.enabled);
      } else {
        setEnabledState(loadLearnBanglaEnabled());
      }
    };
    const onStorage = (evt: StorageEvent) => {
      if (evt.key === LEARN_BANGLA_STORAGE_KEY) {
        setEnabledState(loadLearnBanglaEnabled());
      }
    };
    window.addEventListener(LEARN_BANGLA_TOGGLED_EVENT, onSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LEARN_BANGLA_TOGGLED_EVENT, onSync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    saveLearnBanglaEnabled(next);
  }, []);

  const toggle = useCallback(() => {
    setEnabledState((prev) => {
      const next = !prev;
      saveLearnBanglaEnabled(next);
      return next;
    });
  }, []);

  return [enabled, setEnabled, toggle];
}
