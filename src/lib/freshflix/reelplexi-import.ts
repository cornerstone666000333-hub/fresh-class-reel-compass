import type { Database } from '@/integrations/supabase/types';

type TitleInsert = Database['public']['Tables']['reelplexi_titles']['Insert'];
export const REELPLEXI_IMPORT_PAGE_SIZE = 25;
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, length: number) =>
  (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '').slice(0, length);

/** Only catalog metadata crosses this boundary; stream URLs and credentials are discarded. */
export function normalizeReelplexiTitle(value: unknown, kind: 'movie' | 'tv'): TitleInsert | null {
  const row = record(value);
  const providerId = text(row['id'] ?? row['movie_id'] ?? row['series_id'], 81);
  const title = text(row['title'] ?? row['name'] ?? row['original_name'], 160);
  if (!/^[\w-]{1,80}$/.test(providerId) || !title) return null;
  const year = Number(row['year'] ?? text(row['release_date'] ?? row['first_air_date'], 4));
  const minutes = Number(row['duration_mins'] ?? row['runtime'] ?? row['duration']);
  const rawGenres = row['genres'] ?? row['genre'];
  const genres = (Array.isArray(rawGenres) ? rawGenres.slice(0, 6) : typeof rawGenres === 'string' ? rawGenres.split(',').slice(0, 6) : [])
    .map(g => text(typeof g === 'object' ? record(g)['name'] : g, 60)).filter(Boolean);
  const poster = text(row['poster_url'] ?? row['poster'] ?? row['image'], 800);
  let posterUrl = '';
  try { const url = new URL(poster); if (url.protocol === 'https:' && !url.username && !url.password) posterUrl = url.href; } catch { /* No unsafe or relative artwork. */ }
  const vj = row['vj'];
  const tmdb = text(row['tmdb_id'], 20);
  return { provider_id: providerId, kind, title,
    year: Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null,
    minutes: Number.isFinite(minutes) && minutes > 0 && minutes < 1000 ? Math.round(minutes) : null,
    language: text(row['language'] ?? row['original_language'], 40), genres,
    description: text(row['description'] ?? row['overview'] ?? row['synopsis'], 2000), poster_url: posterUrl,
    vj: text(typeof vj === 'object' ? record(vj)['name'] : vj ?? row['vj_name'], 80),
    tmdb_id: /^[1-9]\d*$/.test(tmdb) ? tmdb : null };
}

/** Prepare exactly one provider page. Oversized/malformed pages fail instead of losing titles. */
export function prepareReelplexiPage(values: unknown, kind: 'movie' | 'tv') {
  if (!Array.isArray(values) || values.length > REELPLEXI_IMPORT_PAGE_SIZE) throw new Error('Invalid Reelplexi catalog page');
  const rows = new Map<string, TitleInsert>();
  for (const value of values) {
    const row = normalizeReelplexiTitle(value, kind);
    if (!row) throw new Error('Invalid Reelplexi catalog title');
    rows.set(row.provider_id, row);
  }
  return { rows: [...rows.values()], complete: values.length === 0 };
}