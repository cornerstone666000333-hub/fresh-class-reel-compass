import { expect, it } from 'vitest';
import { normalizeReelplexiTitle, prepareReelplexiPage } from '@/lib/freshflix/reelplexi-import';

it('preserves genuine VJ identity and only stores public metadata', () => {
  const row = normalizeReelplexiTitle({ id: 'mov_1', title: 'Film', year: 2026, vj: { name: 'VJ Junior' }, tmdb_id: 99,
    genres: [{ name: 'Action' }], poster_url: 'https://example.com/cover.jpg', api_key: 'private', stream_url: 'private' }, 'movie');
  expect(row).toMatchObject({ provider_id: 'mov_1', vj: 'VJ Junior', tmdb_id: '99', genres: ['Action'], year: 2026 });
  expect(row).not.toHaveProperty('api_key');
  expect(row).not.toHaveProperty('stream_url');
});
it('rejects unsafe artwork, invalid identifiers and fabricated grouping identifiers', () => {
  expect(normalizeReelplexiTitle({ id: '../movie', title: 'Film' }, 'movie')).toBeNull();
  expect(normalizeReelplexiTitle({ id: 'mov_1', title: 'Film', poster_url: 'javascript:alert(1)', tmdb_id: 'Film' }, 'movie'))
    .toMatchObject({ poster_url: '', tmdb_id: null });
});
it('bounds each page, deduplicates provider IDs and keeps movie/series kinds separate', () => {
  expect(() => prepareReelplexiPage(Array.from({ length: 26 }, (_, i) => ({ id: i, title: 'Film' })), 'movie')).toThrow();
  expect(prepareReelplexiPage([{ id: '1', title: 'Series' }, { id: '1', title: 'Series updated' }], 'tv').rows)
    .toMatchObject([{ provider_id: '1', kind: 'tv', title: 'Series updated' }]);
});
it('does not mark a short page complete or silently skip an invalid title', () => {
  expect(prepareReelplexiPage([{ id: '1', title: 'Film' }], 'movie').complete).toBe(false);
  expect(prepareReelplexiPage([], 'movie').complete).toBe(true);
  expect(() => prepareReelplexiPage([{}], 'movie')).toThrow();
});