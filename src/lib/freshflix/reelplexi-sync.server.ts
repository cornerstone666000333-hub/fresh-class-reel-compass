import { prepareReelplexiPage } from './reelplexi-import';
import { providerObject, requestReelplexi } from './reelplexi-api.server';

/** One leased page per invocation; retries upsert the same IDs before advancing. */
export async function syncReelplexiPage(latest = false) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const now = new Date().toISOString();
  const { data: job, error } = await supabaseAdmin.from('reelplexi_imports').select('*').eq('kind', 'movie').maybeSingle();
  if (error) throw new Error('Import progress is unavailable.');
  if (!job || job.attempts >= 3 || (job.locked_until && job.locked_until > now)) return { status: 'idle', imported: 0 };
  const lease = new Date(Date.now() + 120_000).toISOString();
  let claim = supabaseAdmin.from('reelplexi_imports').update({ locked_until: lease, attempts: job.attempts + 1, status: 'running' })
    .eq('kind', 'movie').eq('next_page', job.next_page).eq('attempts', job.attempts);
  claim = job.locked_until ? claim.eq('locked_until', job.locked_until) : claim.is('locked_until', null);
  const { data: claimed, error: claimError } = await claim.select('kind');
  if (claimError) throw new Error('Could not start the import.');
  if (!claimed?.length) return { status: 'idle', imported: 0 };
  try {
    const payload = providerObject(await requestReelplexi(`/v1/movies?page=${latest ? 1 : job.next_page}&per_page=25`));
    const page = prepareReelplexiPage(payload['data'], 'movie');
    if (page.rows.length) {
      // Publish newly imported titles, but never undo an owner's later visibility change.
      const inserted = await supabaseAdmin.from('reelplexi_titles').upsert(page.rows.map(row => ({ ...row, visible: true, synced_at: now })),
        { onConflict: 'kind,provider_id', ignoreDuplicates: true });
      if (inserted.error) throw new Error('Could not publish the movie batch.');
      const saved = await supabaseAdmin.from('reelplexi_titles').upsert(page.rows.map(row => ({ ...row, synced_at: now })), { onConflict: 'kind,provider_id' });
      if (saved.error) throw new Error('Could not save the movie batch.');
    }
    const pagination = providerObject(payload['pagination']);
    const totalPages = Number(pagination['total_pages']);
    const complete = latest || page.complete || (Number.isInteger(totalPages) && totalPages > 0 && job.next_page >= totalPages);
    const saved = await supabaseAdmin.from('reelplexi_imports').update({ next_page: latest ? job.next_page : complete ? 1 : job.next_page + 1,
      status: complete ? 'completed' : 'ready', imported: latest ? job.imported : job.imported + page.rows.length,
      locked_until: null, attempts: 0, last_error: '', updated_at: now }).eq('kind', 'movie').eq('locked_until', lease);
    if (saved.error) throw new Error('Could not save import progress.');
    return { status: complete ? 'completed' : 'ready', imported: page.rows.length };
  } catch (failure) {
    const message = failure instanceof Error && /^Reelplexi request failed \(\d+\)\.$/.test(failure.message)
      ? failure.message : 'The movie batch could not be imported.';
    await supabaseAdmin.from('reelplexi_imports').update({ status: 'error', locked_until: null, last_error: message, updated_at: now })
      .eq('kind', 'movie').eq('locked_until', lease);
    throw new Error(message);
  }
}