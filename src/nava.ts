// Resolves a Nemzeti Archívum radio item (the encrypted id from the page URL)
// to the FairPlay HLS stream + certificate + license URLs, the same way the
// official web player does it.

const BASE = 'https://nemzetiarchivum.hu';
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

export type NavaStream = { url: string; certificateUrl: string; licenseUrl: string };

const internalIdCache = new Map<string, string>();

/** "RADIO-cFJs…" (page id) → "RADIO-979107" (internal id used by the stream API). */
async function internalId(naId: string): Promise<string> {
  const cached = internalIdCache.get(naId);
  if (cached) return cached;
  const res = await fetch(`${BASE}/radio/embed?id=${encodeURIComponent(naId)}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`embed HTTP ${res.status}`);
  const html = await res.text();
  const m = html.match(/data-id="(RADIO-\d+)"/);
  if (!m) throw new Error('internal id not found');
  internalIdCache.set(naId, m[1]);
  return m[1];
}

export async function resolveNavaStream(naId: string): Promise<NavaStream> {
  const id = await internalId(naId);
  const res = await fetch(`${BASE}/api/m3/v3/stream?target=${encodeURIComponent(id)}&platform=web&type=radio`, {
    headers: { 'User-Agent': UA },
  });
  if (!res.ok) throw new Error(`stream API HTTP ${res.status}`);
  const j = JSON.parse(await res.text());
  const hls = j?.hls;
  if (!hls?.url || !hls?.certificateUri || !j?.proxy_url) throw new Error('unexpected stream API response');
  const proxy = String(j.proxy_url).startsWith('http') ? j.proxy_url : `${BASE}${j.proxy_url}`;
  return {
    url: hls.url,
    certificateUrl: hls.certificateUri,
    licenseUrl: `${proxy}?drm-type=fairplay&type=${encodeURIComponent(j.type ?? 'radio')}`,
  };
}
