import AsyncStorage from '@react-native-async-storage/async-storage';
import bundled from '../catalog.json';

/**
 * Item types:
 *  - nava-radio: Nemzeti Archívum rádió epizód, a hivatalos beágyazott lejátszóval
 *                (FairPlay DRM miatt saját lejátszó nem lehetséges egyszerűen).
 *  - youtube:    YouTube videó (youtube-nocookie beágyazás), `videoId` kell.
 *  - embed:      tetszőleges beágyazható oldal (`url`), opcionális `allowedHosts`.
 */
export type ItemType = 'nava-radio' | 'youtube' | 'embed';

export type Item = {
  id: string;
  title: string;
  duration?: string;
  type: ItemType;
  naId?: string;
  videoId?: string;
  url?: string;
  allowedHosts?: string[];
  cover?: string;
};

export type Collection = {
  id: string;
  title: string;
  subtitle?: string;
  color?: string;
  cover?: string;
  items: Item[];
};

export type Catalog = { version: number; collections: Collection[] };

export const CATALOG_URL =
  'https://raw.githubusercontent.com/nbrt-t/mesedoboz/main/catalog.json';
const CACHE_KEY = 'catalog-cache-v1';

function isCatalog(x: unknown): x is Catalog {
  const c = x as Catalog;
  return !!c && Array.isArray(c.collections) && c.collections.every((col) => Array.isArray(col.items));
}

export const bundledCatalog = bundled as Catalog;

export async function loadCachedCatalog(): Promise<Catalog> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Never let an older cached copy shadow a newer catalog shipped in the app.
      if (isCatalog(parsed) && (parsed.version ?? 0) >= (bundledCatalog.version ?? 0)) return parsed;
    }
  } catch {}
  return bundledCatalog;
}

/** Fetch the latest catalog from GitHub; returns null on any failure. */
export async function fetchRemoteCatalog(): Promise<Catalog | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(`${CATALOG_URL}?t=${Date.now()}`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) {
      if (__DEV__) console.log('[catalog] remote HTTP', res.status);
      return null;
    }
    const json = await res.json();
    if (!isCatalog(json)) return null;
    if (__DEV__) console.log('[catalog] remote ok, collections:', json.collections.length, 'version:', json.version);
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(json));
    return json;
  } catch (e) {
    if (__DEV__) console.log('[catalog] remote failed', String(e));
    return null;
  }
}

export type PlayTarget = { url: string; allowedHosts: string[] };

export function playTarget(item: Item): PlayTarget | null {
  switch (item.type) {
    case 'nava-radio':
      if (!item.naId) return null;
      return {
        url: `https://nemzetiarchivum.hu/radio/embed?id=${encodeURIComponent(item.naId)}`,
        allowedHosts: ['nemzetiarchivum.hu', 'nava.hu', 'keyos.com'],
      };
    case 'youtube':
      if (!item.videoId) return null;
      return {
        url: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(item.videoId)}?playsinline=1&rel=0&modestbranding=1&autoplay=1`,
        allowedHosts: ['youtube-nocookie.com', 'youtube.com', 'ytimg.com', 'googlevideo.com', 'google.com', 'gstatic.com'],
      };
    case 'embed':
      if (!item.url) return null;
      try {
        const host = new URL(item.url).hostname;
        return { url: item.url, allowedHosts: item.allowedHosts ?? [host] };
      } catch {
        return null;
      }
  }
  return null;
}

/** Every current item type streams from the web; future local/downloaded audio won't. */
export function needsNetwork(item: Item): boolean {
  return item.type === 'nava-radio' || item.type === 'youtube' || item.type === 'embed';
}

export function hostAllowed(url: string, allowedHosts: string[]): boolean {
  if (url.startsWith('about:') || url.startsWith('data:') || url.startsWith('blob:')) return true;
  try {
    const host = new URL(url).hostname;
    return allowedHosts.some((h) => host === h || host.endsWith('.' + h));
  } catch {
    return false;
  }
}
