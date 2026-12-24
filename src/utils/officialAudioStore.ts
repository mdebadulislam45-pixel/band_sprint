import { zeroRepetitionEngine } from '../services/ZeroRepetitionEngine';

export interface OfficialAudioEntry {
  url: string;
  label: string;
  source: 'file' | 'url';
}

const STORAGE_KEY = 'bandsprint_official_audio_urls_v1';
const sessionEntries = new Map<string, OfficialAudioEntry>();

function readPersistedUrls(): Record<string, OfficialAudioEntry> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePersistedUrls(map: Record<string, OfficialAudioEntry>): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

export function isValidExternalAudioUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getOfficialAudio(key: string): OfficialAudioEntry | null {
  if (!key) return null;
  const session = sessionEntries.get(key);
  if (session) return session;

  const engineHit = zeroRepetitionEngine.getAuthorizedOfficialAudio(key);
  if (engineHit?.url) {
    return {
      url: engineHit.url,
      label: engineHit.licenseNote || 'Your own audio (not verified as official)',
      source: engineHit.url.startsWith('blob:') ? 'file' : 'url',
    };
  }

  const persisted = readPersistedUrls()[key];
  if (persisted && persisted.url && isValidExternalAudioUrl(persisted.url)) {
    return persisted;
  }
  return null;
}

export function setOfficialAudioFile(key: string, file: File): OfficialAudioEntry {
  const prev = sessionEntries.get(key);
  if (prev?.source === 'file' && prev.url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(prev.url);
    } catch {}
  }
  const objUrl = URL.createObjectURL(file);
  const entry: OfficialAudioEntry = {
    url: objUrl,
    label: file.name,
    source: 'file',
  };
  sessionEntries.set(key, entry);
  zeroRepetitionEngine.registerAuthorizedOfficialAudio(
    key,
    objUrl,
    `Your audio file: ${file.name} (not verified as official)`
  );
  return entry;
}

export function setOfficialAudioUrl(
  key: string,
  url: string,
  label?: string
): OfficialAudioEntry | null {
  const trimmed = url.trim();
  if (!isValidExternalAudioUrl(trimmed)) return null;

  let derivedLabel = label?.trim() || '';
  if (!derivedLabel) {
    try {
      const parsed = new URL(trimmed);
      const lastSegment = parsed.pathname.split('/').filter(Boolean).pop();
      derivedLabel = lastSegment ? decodeURIComponent(lastSegment) : parsed.hostname;
    } catch {
      derivedLabel = 'Your audio link';
    }
  }

  const prev = sessionEntries.get(key);
  if (prev?.source === 'file' && prev.url.startsWith('blob:')) {
    try { URL.revokeObjectURL(prev.url); } catch {}
  }
  const entry: OfficialAudioEntry = {
    url: trimmed,
    label: derivedLabel.slice(0, 80),
    source: 'url',
  };

  sessionEntries.set(key, entry);
  const persisted = readPersistedUrls();
  persisted[key] = entry;
  writePersistedUrls(persisted);
  zeroRepetitionEngine.registerAuthorizedOfficialAudio(
    key,
    trimmed,
    `Your audio link: ${entry.label} (not verified as official)`
  );
  return entry;
}

export function clearOfficialAudio(key: string): void {
  const prev = sessionEntries.get(key);
  if (prev?.source === 'file' && prev.url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(prev.url);
    } catch {}
  }
  sessionEntries.delete(key);
  // Unregister from the engine too, or getOfficialAudio resurrects it.
  zeroRepetitionEngine.unregisterAuthorizedOfficialAudio(key);

  const persisted = readPersistedUrls();
  if (persisted[key]) {
    delete persisted[key];
    writePersistedUrls(persisted);
  }
}
