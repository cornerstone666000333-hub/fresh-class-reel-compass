import { afterEach, expect, it, vi } from 'vitest';
import { requestReelplexi, safeReelplexiLink } from '@/lib/freshflix/reelplexi-api.server';
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
it('sends the Live key only in server headers with the registered website identity', async () => {
  vi.stubEnv('REELPLEXI_API_KEY', 'test-credential');
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ stream_url: 'https://api.reelplexi.com/v1/stream/proxy?token=temporary' }));
  await requestReelplexi('/v1/stream/movie/1');
  expect(fetch).toHaveBeenCalledWith('https://api.reelplexi.com/v1/stream/movie/1', expect.objectContaining({
    redirect: 'error', headers: expect.objectContaining({ Authorization: 'Bearer test-credential', Origin: 'https://freshteachers.technology' }) }));
});
it('accepts only temporary provider URLs for the requested action', () => {
  vi.stubEnv('REELPLEXI_API_KEY', 'test-credential');
  expect(safeReelplexiLink('https://api.reelplexi.com/v1/stream/proxy?token=temporary', 'stream')).toBeTruthy();
  expect(safeReelplexiLink('https://api.reelplexi.com/v1/download/proxy?token=temporary', 'download')).toBeTruthy();
  expect(safeReelplexiLink('https://api.reelplexi.com/v1/embed/movie/1?token=temporary', 'embed')).toBeTruthy();
  for (const url of ['https://evil.test/v1/stream/proxy?token=temporary', 'https://api.reelplexi.com/v1/stream/proxy?token=test-credential',
    'https://api.reelplexi.com/v1/stream/proxy?token=temporary&key=private', 'http://api.reelplexi.com/v1/stream/proxy?token=temporary',
    'https://api.reelplexi.com/v1/download/proxy?token=temporary']) expect(safeReelplexiLink(url, 'stream')).toBeNull();
});
it('does not leak provider error bodies or follow credential-bearing redirects', async () => {
  vi.stubEnv('REELPLEXI_API_KEY', 'test-credential');
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('test-credential private', { status: 403 }));
  await expect(requestReelplexi('/v1/movies')).rejects.toThrow('Reelplexi request failed (403).');
});