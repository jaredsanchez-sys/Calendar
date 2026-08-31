import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// Auto-snapshot endpoint. Hit by Vercel Cron every 30 min, but also safe to hit manually
// (it dedupes — won't write a new snapshot if one was taken within the last 5 min).
// Reads all data tables, writes a single jsonb payload to `snapshots`, prunes entries older
// than 7 days.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return NextResponse.json({ error: 'missing env vars' }, { status: 500 });
  }
  const sb = createClient(url, key, { auth: { persistSession: false } });

  // Dedupe: skip if we already took a snapshot in the last 5 minutes.
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const recent = await sb
    .from('snapshots')
    .select('id, created_at')
    .gt('created_at', fiveMinAgo)
    .limit(1);
  if (recent.data && recent.data.length > 0) {
    return NextResponse.json({ ok: true, deduped: true, last: recent.data[0] });
  }

  // Read everything in parallel
  const [events, manual, posted, arcPal, completed, appState] = await Promise.all([
    sb.from('events').select('*'),
    sb.from('manual_inbound').select('*'),
    sb.from('posted_rows').select('*'),
    sb.from('arc_pallets').select('*'),
    sb.from('completed_arcs').select('*'),
    sb.from('app_state').select('*').eq('id', 1).maybeSingle(),
  ]);

  const errs = [events.error, manual.error, posted.error, arcPal.error, completed.error, appState.error].filter(Boolean);
  if (errs.length) {
    return NextResponse.json({ error: 'read failed', detail: errs.map(e => e?.message) }, { status: 500 });
  }

  const payload = {
    capturedAt: new Date().toISOString(),
    events: events.data || [],
    manual_inbound: manual.data || [],
    posted_rows: posted.data || [],
    arc_pallets: arcPal.data || [],
    completed_arcs: completed.data || [],
    app_state: appState.data || null,
  };

  const counts = {
    events: (events.data || []).length,
    manual_inbound: (manual.data || []).length,
    posted_rows: (posted.data || []).length,
    arc_pallets: (arcPal.data || []).length,
    completed_arcs: (completed.data || []).length,
  };

  // Safety: if the snapshot is empty AND there are existing non-empty snapshots, refuse.
  // This avoids creating empty snapshots that would be useless to restore from.
  const totalMass = Object.values(counts).reduce((s, n) => s + n, 0);
  if (totalMass === 0) {
    const lastNonEmpty = await sb.from('snapshots').select('id').order('created_at', { ascending: false }).limit(1);
    if (lastNonEmpty.data && lastNonEmpty.data.length > 0) {
      return NextResponse.json({ ok: true, skipped: 'db is empty — keeping last non-empty snapshot' });
    }
  }

  const ins = await sb.from('snapshots').insert({ source: 'cron', payload }).select('id, created_at').single();
  if (ins.error) {
    return NextResponse.json({ error: 'insert failed', detail: ins.error.message }, { status: 500 });
  }

  // Prune > 7 days old
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  await sb.from('snapshots').delete().lt('created_at', sevenDaysAgo);

  return NextResponse.json({ ok: true, id: ins.data?.id, counts });
}
