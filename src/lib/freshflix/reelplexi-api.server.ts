/** Provider credentials stay here; HMAC can be added at this request boundary later. */
export async function requestReelplexi(path: string, method: 'GET' | 'POST' = 'GET'): Promise<unknown> {
  const key = process.env['REELPLEXI_API_KEY'];
  if (!key) throw new Error('Reelplexi is not connected yet.');
  const response = await fetch(`https://api.reelplexi.com${path}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${key}`, 'X-API-Key': key, Accept: 'application/json',
      Origin: 'https://freshteachers.technology', Referer: 'https://freshteachers.technology/',
      'User-Agent': 'FreshTeachers-Reelplexi/1.0' },
  });
  // Never return or log raw provider bodies: they can echo credentials and signed URLs.
  if (!response.ok) throw new Error(`Reelplexi request failed (${response.status}).`);
  const body = await response.text();
  if (body.length > 2_000_000) throw new Error('Reelplexi response was too large.');
  return JSON.parse(body) as unknown;
}

export function providerObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Only temporary, provider-hosted URLs can leave the server, never a master key. */
export function safeReelplexiLink(value: unknown, mode: 'stream' | 'embed' | 'download'): string | null {
  if (typeof value !== 'string') return null;
  const key = process.env['REELPLEXI_API_KEY'];
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'api.reelplexi.com' || url.port || url.username || url.password) return null;
    const decoded = decodeURIComponent(value);
    if (key && (value.includes(key) || decoded.includes(key))) return null;
    if ([...url.searchParams.keys()].some(name => /^(key|api_key|authorization)$/i.test(name))) return null;
    if (!url.searchParams.get('token')) return null;
    const path = mode === 'embed' ? /^\/v1\/embed\/movie\/[\w-]+$/ : new RegExp(`^/v1/${mode}/proxy$`);
    return path.test(url.pathname) ? url.href : null;
  } catch { return null; }
}