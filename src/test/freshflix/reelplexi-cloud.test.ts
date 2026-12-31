import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ responses: [] as unknown[], calls: [] as [string, ...unknown[]][] }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabasePublic: { from: (table: string) => {
  mock.calls.push(['from', table]);
  const response = mock.responses.shift() ?? { data: [], error: null };
  const chain: Record<string, unknown> = { then: (resolve: (v: unknown) => void) => resolve(response) };
  for (const method of ['select', 'eq', 'ilike', 'order', 'limit', 'maybeSingle']) chain[method] = (...args: unknown[]) => { mock.calls.push([method, ...args]); return chain; };
  return chain;
} } }));
import { reelplexiDetail, reelplexiPlayback, reelplexiShelf, reelplexiDownload } from '@/lib/freshflix/reelplexi.server';
const row = { id: 1, provider_id: 'mov_1', kind: 'movie', title: 'Film', year: 2026, minutes: 100, genres: ['Action'], description: 'A film', poster_url: 'https://example.com/poster.jpg', vj: 'VJ Junior', tmdb_id: '99', visible: true, language: 'lg', synced_at: '' };
beforeEach(() => { mock.responses = []; mock.calls = []; });
it('reads a bounded public shelf and preserves archive availability on Cloud errors', async () => {
  mock.responses.push({ data: [row], error: null });
  expect((await reelplexiShelf())[0]?.id).toBe(-30_000_000_001);
  expect(mock.calls).toContainEqual(['eq', 'visible', true]);
  expect(mock.calls).toContainEqual(['limit', 24]);
  mock.responses.push({ data: null, error: { message: 'Unavailable' } });
  expect(await reelplexiShelf()).toEqual([]);
});
it('groups VJ versions only by the genuine shared TMDB identifier', async () => {
  mock.responses.push({ data: row, error: null }, { data: [{ id: 1, vj: 'VJ Junior', provider_id: 'mov_1' }, { id: 2, vj: 'VJ Emmy', provider_id: 'mov_2' }], error: null });
  const detail = await reelplexiDetail(-30_000_000_001);
  expect(detail?.reelplexi?.versions.map(v => v.vj)).toEqual(['VJ Junior', 'VJ Emmy']);
  expect(mock.calls).toContainEqual(['eq', 'tmdb_id', '99']);
  expect(mock.calls).toContainEqual(['eq', 'kind', 'movie']);
  expect(mock.calls).toContainEqual(['limit', 30]);
});
it('does not guess siblings by title when TMDB is missing', async () => {
  mock.responses.push({ data: { ...row, tmdb_id: null }, error: null });
  expect((await reelplexiDetail(-30_000_000_001))?.reelplexi?.versions).toHaveLength(1);
  expect(mock.calls.filter(c => c[0] === 'from')).toHaveLength(1);
});
it('keeps the selected VJ available if the bounded siblings page excludes it', async () => {
  mock.responses.push({ data: row, error: null }, { data: [{ id: 2, vj: 'VJ Emmy', provider_id: 'mov_2' }], error: null });
  expect((await reelplexiDetail(-30_000_000_001))?.reelplexi?.versions.map(v => v.id)).toEqual([-30_000_000_001, -30_000_000_002]);
});
it('fails closed without the saved API key and never requests a video link', async () => {
  vi.stubEnv('REELPLEXI_API_KEY', '');
  const fetch = vi.spyOn(globalThis, 'fetch');
  mock.responses.push({ data: { ...row, tmdb_id: null }, error: null });
  expect((await reelplexiPlayback(-30_000_000_001, 'stream')).status).toBe('pending');
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockRestore();
  vi.unstubAllEnvs();
});
it('rejects hidden or missing titles rather than minting links', async () => {
  mock.responses.push({ data: null, error: null });
  expect((await reelplexiPlayback(-30_000_000_001, 'embed')).status).toBe('unavailable');
  expect(mock.calls).toContainEqual(['eq', 'visible', true]);
});
it('fetches playback and downloads for the selected visible provider release without exposing the key', async () => {
  vi.stubEnv('REELPLEXI_API_KEY', 'test-credential');
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ stream_url: 'https://api.reelplexi.com/v1/stream/proxy?token=temporary' }))
    .mockResolvedValueOnce(Response.json({ download_url: 'https://api.reelplexi.com/v1/download/proxy?token=temporary' }));
  mock.responses.push({ data: { ...row, tmdb_id: null }, error: null });
  expect(await reelplexiPlayback(-30_000_000_001, 'stream')).toMatchObject({ status: 'ready', mode: 'stream' });
  mock.responses.push({ data: { ...row, tmdb_id: null }, error: null });
  expect((await reelplexiDownload(-30_000_000_001)).url).toBe('https://api.reelplexi.com/v1/download/proxy?token=temporary');
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['https://api.reelplexi.com/v1/stream/movie/mov_1', 'https://api.reelplexi.com/v1/download/movie/mov_1']);
  fetch.mockRestore(); vi.unstubAllEnvs();
});
