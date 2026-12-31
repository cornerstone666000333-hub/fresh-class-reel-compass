import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';
import { z } from 'zod';

export const Route = createFileRoute('/api/public/reelplexi-sync')({
  staticData: { sitemap: false },
  server: { handlers: { POST: async ({ request }) => {
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    const body = z.object({ kind: z.literal('movie'), latest: z.boolean().optional() }).safeParse(await request.json().catch(() => null));
    if (!body.success) return Response.json({ error: 'Invalid import request.' }, { status: 400 });
    const { syncReelplexiPage } = await import('@/lib/freshflix/reelplexi-sync.server');
    try { return Response.json(await syncReelplexiPage(body.data.latest)); }
    catch { return Response.json({ error: 'Import temporarily unavailable.' }, { status: 503 }); }
  } } },
});