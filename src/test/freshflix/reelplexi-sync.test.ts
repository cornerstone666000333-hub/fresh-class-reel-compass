import { beforeEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ responses: [] as unknown[], calls: [] as [string, ...unknown[]][], request: vi.fn() }));
vi.mock('@/lib/freshflix/reelplexi-api.server', async importOriginal => ({ ...(await importOriginal<object>()), requestReelplexi: mock.request }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: (table: string) => {
  mock.calls.push(['from', table]); const response = mock.responses.shift();
  const chain: Record<string, unknown> = { then: (resolve: (v: unknown) => void) => resolve(response) };
  for (const method of ['select', 'eq', 'is', 'maybeSingle', 'update', 'upsert']) chain[method] = (...args: unknown[]) => { mock.calls.push([method, ...args]); return chain; };
  return chain;
} } }));
import { syncReelplexiPage } from '@/lib/freshflix/reelplexi-sync.server';
const job = { kind: 'movie', next_page: 2, imported: 25, attempts: 0, locked_until: null };
beforeEach(() => { mock.calls = []; mock.responses = []; mock.request.mockReset(); });
it('skips a leased job or one that has exhausted its attempts', async () => {
  for (const data of [{ ...job, locked_until: '2100-01-01T00:00:00Z' }, { ...job, attempts: 3 }]) {
    mock.responses.push({ data }); expect((await syncReelplexiPage()).status).toBe('idle');
  }
  expect(mock.request).not.toHaveBeenCalled();
});
it('does not request the provider when another caller wins the lease', async () => {
  mock.responses.push({ data: job }, { data: [] });
  expect((await syncReelplexiPage()).status).toBe('idle'); expect(mock.request).not.toHaveBeenCalled();
});
it('saves an idempotent metadata batch before advancing its cursor', async () => {
  mock.responses.push({ data: job }, { data: [{ kind: 'movie' }] }, { error: null }, { error: null }, { error: null });
  mock.request.mockResolvedValue({ data: [{ id: 33, title: 'Film' }], pagination: { total_pages: 4 } });
  expect(await syncReelplexiPage()).toEqual({ status: 'ready', imported: 1 });
  expect(mock.request).toHaveBeenCalledWith('/v1/movies?page=2&per_page=25');
  expect(mock.calls).toContainEqual(['upsert', expect.any(Array), { onConflict: 'kind,provider_id' }]);
  expect(mock.calls).toContainEqual(['upsert', [expect.objectContaining({ visible: true })], { onConflict: 'kind,provider_id', ignoreDuplicates: true }]);
  const refresh = mock.calls.find(call => call[0] === 'upsert' && !(call[2] as Record<string, unknown>)['ignoreDuplicates']);
  expect((refresh?.[1] as Record<string, unknown>[])[0]).not.toHaveProperty('visible');
  expect(mock.calls).toContainEqual(['update', expect.objectContaining({ next_page: 3, attempts: 0, locked_until: null })]);
});
it('does not advance the page when saving metadata fails', async () => {
  mock.responses.push({ data: job }, { data: [{ kind: 'movie' }] }, { error: { message: 'failure' } }, {});
  mock.request.mockResolvedValue({ data: [{ id: 33, title: 'Film' }] });
  await expect(syncReelplexiPage()).rejects.toThrow('The movie batch could not be imported.');
  expect(mock.calls.filter(call => call[0] === 'update').some(call => (call[1] as Record<string, unknown>)['next_page'] === 3)).toBe(false);
});