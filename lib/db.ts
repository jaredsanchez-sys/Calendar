import { getSupabase } from './supabase';
import type { LineHoursItem, Blackout, Line } from './linehours';
import type { TplInboundItem, TplLocation } from './tplinbound';

// ===== Prototype data shapes (camelCase, as the prototype expects in-memory) =====

export interface PrototypeEvent {
  id: number;
  type: string;
  date: string;
  ship?: string;
  po?: string | null;
  l1?: number | null;
  l2?: number | null;
  l3?: number | null;
  pallets?: number | null;
  weight?: number | null;
  bol?: string | null;
  truckArcs?: string[];
  shipped?: boolean;
  shippedAt?: string | null;
  notes?: string | null;
  completed?: boolean;
  linkedFrom?: string | null;
  _bid?: boolean;
  // Tent pole events (type === 'tentpole'): a multi-day retail moment.
  // `date` is the start date; endDate closes the range; cutoffDate is the Amazon cut-off.
  isTentPole?: boolean;
  endDate?: string | null;
  cutoffDate?: string | null;
}

export interface ManualInbound {
  id: number;
  ship?: string;
  po?: string;
  l1?: number;
  l2?: number;
  l3?: number;
  pallets?: number | null;
  weight?: number | null;
  completed?: boolean;
}

export interface PostedRow {
  id: string;
  ship: string;
  arc: string;
  hrs: number;
  done?: boolean;
  // tolerated for legacy rows that still carry pallets — prototype strips on seed-merge
  pallets?: number;
}

export interface CompletedArc {
  ship: string;
  arc: string;
  arcK: string;
  completedAt?: string;
  shipped?: boolean;
  shippedAt?: string | null;
  rows?: Array<{ line: number | string; id: string; ship: string; arc: string; hrs: number }>;
  // DB row id (assigned by Supabase on insert). Used by surgical update/delete.
  _dbId?: number;
}

export interface PrototypeState {
  events: PrototypeEvent[];
  manualInbound: ManualInbound[];
  posted: { 1: PostedRow[]; 2: PostedRow[]; 3: PostedRow[] };
  completed: CompletedArc[];
  arcPallets: Record<string, number>;
  queueCount: number;
  queueUpdated: string | null;
  dockPallets: number;
  dockUpdated: string | null;
  /** Shared across every browser — hides the Posted/Inbound/Pallets/Completed panels when false. */
  showHoursTracker: boolean;
  dataUpdatedAt: string;
}

/**
 * The slice of state the bulk writers (saveAll / resetAll / snapshot restore) own.
 * `showHoursTracker` is deliberately excluded: it's a shared UI preference with its own
 * setter, so an import or a snapshot restore must never flip it for everyone.
 */
export type WritableState = Omit<PrototypeState, 'dataUpdatedAt' | 'showHoursTracker'>;

// ===== Field mapping helpers =====

interface EventRow {
  id: number;
  type: string;
  date: string;
  ship: string | null;
  po: string | null;
  l1: number | null;
  l2: number | null;
  l3: number | null;
  pallets: number | null;
  weight: number | null;
  bol: string | null;
  truck_arcs: string[] | null;
  shipped: boolean | null;
  shipped_at: string | null;
  notes: string | null;
  completed: boolean | null;
  linked_from: string | null;
  is_bid: boolean | null;
  sort_order: number | null;
  // Added by supabase/02_tent_poles.sql. Optional here so rows written before the
  // migration runs simply omit them (see eventToRow).
  is_tent_pole?: boolean | null;
  end_date?: string | null;
  cutoff_date?: string | null;
}

export const TENT_POLE_TYPE = 'tentpole';

/** True for events that are tent poles, whichever way they were loaded. */
export function isTentPoleEvent(e: { type?: string; isTentPole?: boolean }): boolean {
  return e.type === TENT_POLE_TYPE || !!e.isTentPole;
}

function eventToRow(e: PrototypeEvent, idx: number): EventRow {
  const row: EventRow = {
    id: e.id,
    type: e.type,
    date: e.date,
    ship: e.ship ?? '',
    po: e.po ?? null,
    l1: e.l1 ?? null,
    l2: e.l2 ?? null,
    l3: e.l3 ?? null,
    pallets: e.pallets ?? null,
    weight: e.weight ?? null,
    bol: e.bol ?? null,
    truck_arcs: Array.isArray(e.truckArcs) ? e.truckArcs : [],
    shipped: !!e.shipped,
    shipped_at: e.shippedAt ?? null,
    notes: e.notes ?? null,
    completed: !!e.completed,
    linked_from: e.linkedFrom ?? null,
    is_bid: !!e._bid,
    sort_order: idx,
  };
  // Only send the tent-pole columns when this event actually has something to say about
  // them. Ordinary events keep writing the pre-migration column set, so a deploy that
  // lands before 02_tent_poles.sql is run doesn't break every event save.
  if (isTentPoleEvent(e) || e.isTentPole !== undefined) {
    row.is_tent_pole = isTentPoleEvent(e);
    row.end_date = e.endDate ?? null;
    row.cutoff_date = e.cutoffDate ?? null;
  }
  return row;
}

function eventFromRow(r: EventRow): PrototypeEvent {
  const ev: PrototypeEvent = {
    id: Number(r.id),
    type: r.type,
    date: r.date,
    ship: r.ship ?? '',
  };
  if (r.po != null) ev.po = r.po;
  if (r.l1 != null) ev.l1 = Number(r.l1);
  if (r.l2 != null) ev.l2 = Number(r.l2);
  if (r.l3 != null) ev.l3 = Number(r.l3);
  if (r.pallets != null) ev.pallets = Number(r.pallets);
  if (r.weight != null) ev.weight = Number(r.weight);
  if (r.bol != null) ev.bol = r.bol;
  if (Array.isArray(r.truck_arcs) && r.truck_arcs.length) ev.truckArcs = r.truck_arcs;
  if (r.shipped) ev.shipped = true;
  if (r.shipped_at != null) ev.shippedAt = r.shipped_at;
  if (r.notes != null) ev.notes = r.notes;
  if (r.completed) ev.completed = true;
  if (r.linked_from != null) ev.linkedFrom = r.linked_from;
  if (r.is_bid) ev._bid = true;
  if (r.is_tent_pole || r.type === TENT_POLE_TYPE) ev.isTentPole = true;
  if (r.end_date != null) ev.endDate = r.end_date;
  if (r.cutoff_date != null) ev.cutoffDate = r.cutoff_date;
  return ev;
}

interface ManualRow {
  id: number;
  ship: string;
  po: string;
  l1: number;
  l2: number;
  l3: number;
  pallets: number | null;
  weight: number | null;
  completed: boolean;
  sort_order: number;
}

function manualToRow(m: ManualInbound, idx: number): ManualRow {
  return {
    id: m.id,
    ship: m.ship ?? '',
    po: m.po ?? '',
    l1: m.l1 ?? 0,
    l2: m.l2 ?? 0,
    l3: m.l3 ?? 0,
    pallets: m.pallets ?? null,
    weight: m.weight ?? null,
    completed: !!m.completed,
    sort_order: idx,
  };
}

function manualFromRow(r: ManualRow): ManualInbound {
  const m: ManualInbound = {
    id: Number(r.id),
    ship: r.ship ?? '',
    po: r.po ?? '',
    l1: Number(r.l1 ?? 0),
    l2: Number(r.l2 ?? 0),
    l3: Number(r.l3 ?? 0),
  };
  if (r.pallets != null) m.pallets = Number(r.pallets);
  if (r.weight != null) m.weight = Number(r.weight);
  if (r.completed) m.completed = true;
  return m;
}

interface PostedDbRow {
  id: string;
  line: number;
  ship: string;
  arc: string;
  hrs: number;
  done: boolean;
  sort_order: number;
}

function postedToRows(posted: PrototypeState['posted']): PostedDbRow[] {
  const out: PostedDbRow[] = [];
  ([1, 2, 3] as const).forEach((line) => {
    (posted[line] || []).forEach((r, i) => {
      out.push({
        id: String(r.id),
        line,
        ship: r.ship,
        arc: r.arc,
        hrs: Number(r.hrs ?? 0),
        done: !!r.done,
        sort_order: i,
      });
    });
  });
  return out;
}

function postedFromRows(rows: PostedDbRow[]): PrototypeState['posted'] {
  const out: PrototypeState['posted'] = { 1: [], 2: [], 3: [] };
  rows
    .slice()
    .sort((a, b) => a.line - b.line || a.sort_order - b.sort_order)
    .forEach((r) => {
      const line = r.line as 1 | 2 | 3;
      if (line !== 1 && line !== 2 && line !== 3) return;
      const pr: PostedRow = { id: String(r.id), ship: r.ship, arc: r.arc, hrs: Number(r.hrs) };
      if (r.done) pr.done = true;
      out[line].push(pr);
    });
  return out;
}

interface ArcPalRow {
  arc_key: string;
  pallets: number;
}

interface CompletedRow {
  id?: number;
  ship: string;
  arc: string;
  arc_k: string;
  completed_at: string | null;
  shipped: boolean;
  shipped_at: string | null;
  rows_snapshot: CompletedArc['rows'] | null;
  sort_order: number;
}

function completedToRow(c: CompletedArc, idx: number): CompletedRow {
  return {
    ship: c.ship,
    arc: c.arc,
    arc_k: c.arcK || `${(c.ship || '').trim()}|${(c.arc || '').trim()}`,
    completed_at: c.completedAt ?? null,
    shipped: !!c.shipped,
    shipped_at: c.shippedAt ?? null,
    rows_snapshot: Array.isArray(c.rows) ? c.rows : null,
    sort_order: idx,
  };
}

function completedFromRow(r: CompletedRow): CompletedArc {
  const c: CompletedArc = {
    ship: r.ship,
    arc: r.arc,
    arcK: r.arc_k,
  };
  if (r.id != null) c._dbId = Number(r.id);
  if (r.completed_at) c.completedAt = r.completed_at;
  if (r.shipped) c.shipped = true;
  if (r.shipped_at) c.shippedAt = r.shipped_at;
  if (Array.isArray(r.rows_snapshot)) c.rows = r.rows_snapshot;
  return c;
}

// ===== Public API =====

export async function loadAll(): Promise<PrototypeState> {
  const sb = getSupabase();
  const [appState, events, manual, posted, arcPal, completed] = await Promise.all([
    sb.from('app_state').select('*').eq('id', 1).maybeSingle(),
    sb.from('events').select('*').order('sort_order', { ascending: true, nullsFirst: false }),
    sb.from('manual_inbound').select('*').order('sort_order', { ascending: true, nullsFirst: false }),
    sb.from('posted_rows').select('*'),
    sb.from('arc_pallets').select('*'),
    sb.from('completed_arcs').select('*').order('sort_order', { ascending: true, nullsFirst: false }),
  ]);

  if (appState.error) throw appState.error;
  if (events.error) throw events.error;
  if (manual.error) throw manual.error;
  if (posted.error) throw posted.error;
  if (arcPal.error) throw arcPal.error;
  if (completed.error) throw completed.error;

  const arcPallets: Record<string, number> = {};
  (arcPal.data as ArcPalRow[] | null)?.forEach((r) => {
    arcPallets[r.arc_key] = Number(r.pallets);
  });

  const result = {
    events: ((events.data as EventRow[] | null) || []).map(eventFromRow),
    manualInbound: ((manual.data as ManualRow[] | null) || []).map(manualFromRow),
    posted: postedFromRows((posted.data as PostedDbRow[] | null) || []),
    completed: ((completed.data as CompletedRow[] | null) || []).map(completedFromRow),
    arcPallets,
    queueCount: Number(appState.data?.queue_count ?? 0),
    queueUpdated: appState.data?.queue_updated ?? null,
    dockPallets: Number(appState.data?.dock_pallets ?? 0),
    dockUpdated: appState.data?.dock_updated ?? null,
    // Missing column (migration 03 not run yet) or missing row → default OFF.
    showHoursTracker: appState.data?.show_hours_tracker === true,
    dataUpdatedAt: appState.data?.data_updated_at ?? new Date(0).toISOString(),
  };
  markLoadSucceeded();  // we successfully read everything — persist is now allowed
  return result;
}


// Trailing-edge debounce: rapid calls coalesce into one ~500ms write.
// Serialized queue: writeAll calls run STRICTLY sequentially via _writeQueue.
// Without this, two bursts separated by >500ms could overlap their truncate+insert,
// causing primary-key collisions and partial data loss.
let _pending: WritableState | null = null;
let _timer: ReturnType<typeof setTimeout> | null = null;
let _inflight: Promise<void> | null = null;
let _writeQueue: Promise<unknown> = Promise.resolve();
let _queueDepth = 0;
let _saveInFlight = false;
let _lastSaveFinishedAt = 0;

// True while a save is debounced, queued, running, or just completed (3s grace).
// Use to block refresh-from-db sync that would otherwise race with a truncate-then-insert save.
export function isSyncBusy(): boolean {
  return _saveInFlight || _timer !== null || _queueDepth > 0 || (Date.now() - _lastSaveFinishedAt < 3000);
}

// True once we have successfully read from Supabase at least once.
// Persist() must check this before writing to avoid stomping live data with stale defaults
// when the initial load fails (network blip, Supabase hiccup, etc).
let _loadSucceeded = false;
export function isReadyToWrite(): boolean {
  return _loadSucceeded;
}
export function markLoadSucceeded(): void {
  _loadSucceeded = true;
}

// Chain writeAll calls onto a serial queue. Even if multiple bursts fire close together,
// only one writeAll runs at a time — no truncate-vs-insert race.
function _enqueueWrite(payload: WritableState): Promise<void> {
  _queueDepth += 1;
  const task = _writeQueue
    .catch(() => {}) // prior errors don't block subsequent writes
    .then(() => writeAll(payload))
    .catch((err) => {
      // eslint-disable-next-line no-console
      console.error('saveAll error', err);
    })
    .finally(() => {
      _queueDepth -= 1;
    });
  _writeQueue = task;
  _inflight = task as Promise<void>;
  return task as Promise<void>;
}

export async function saveAll(state: WritableState): Promise<void> {
  _pending = state;
  if (_timer) clearTimeout(_timer);
  _timer = setTimeout(() => {
    _timer = null;
    const payload = _pending;
    _pending = null;
    if (payload) {
      _enqueueWrite(payload);
    }
  }, 500);
}

export async function flushSaves(): Promise<void> {
  if (_timer) {
    clearTimeout(_timer);
    _timer = null;
    const payload = _pending;
    _pending = null;
    if (payload) _enqueueWrite(payload);
  }
  // Wait for the entire queue to drain, not just the last task.
  while (_queueDepth > 0) {
    await _writeQueue.catch(() => {});
  }
}

async function writeAll(state: WritableState): Promise<void> {
  _saveInFlight = true;
  try {
    await _writeAllImpl(state);
  } finally {
    _saveInFlight = false;
    _lastSaveFinishedAt = Date.now();
  }
}

async function _writeAllImpl(state: WritableState): Promise<void> {
  const sb = getSupabase();

  const eventRows = state.events.map((e, i) => eventToRow(e, i));
  const manualRows = state.manualInbound.map((m, i) => manualToRow(m, i));
  const postedRows = postedToRows(state.posted);
  const arcPalRows: ArcPalRow[] = Object.entries(state.arcPallets).map(([k, v]) => ({
    arc_key: k,
    pallets: Number(v) || 0,
  }));
  const completedRows = state.completed.map((c, i) => completedToRow(c, i));

  // SAFETY GUARD: refuse to write an "empty" state if the DB currently has data.
  // This catches the most common catastrophic wipe: a stale or failed-boot client
  // pushing the prototype's hardcoded defaults (or worse, zero state) over live data.
  // Real wipes go through resetAll() which bypasses saveAll().
  const incomingEmpty =
    eventRows.length === 0 && postedRows.length === 0 && completedRows.length === 0;
  if (incomingEmpty) {
    const [evC, posC, cmpC] = await Promise.all([
      sb.from('events').select('id', { count: 'exact', head: true }),
      sb.from('posted_rows').select('id', { count: 'exact', head: true }),
      sb.from('completed_arcs').select('id', { count: 'exact', head: true }),
    ]);
    const dbMass = (evC.count || 0) + (posC.count || 0) + (cmpC.count || 0);
    if (dbMass > 0) {
      throw new Error(
        `[writeAll] Refusing to save empty state: DB currently has ${dbMass} rows. Likely a stale client. To intentionally wipe, use Reset.`
      );
    }
  }

  // Full rewrite per table. Acceptable at this scale (<100 rows each).
  await sb.from('events').delete().neq('id', -1);
  await sb.from('manual_inbound').delete().neq('id', -1);
  await sb.from('posted_rows').delete().neq('id', '__never__');
  await sb.from('arc_pallets').delete().neq('arc_key', '__never__');
  await sb.from('completed_arcs').delete().neq('arc_k', '__never__');

  if (eventRows.length) {
    const { error } = await sb.from('events').insert(eventRows);
    if (error) throw error;
  }
  if (manualRows.length) {
    const { error } = await sb.from('manual_inbound').insert(manualRows);
    if (error) throw error;
  }
  if (postedRows.length) {
    const { error } = await sb.from('posted_rows').insert(postedRows);
    if (error) throw error;
  }
  if (arcPalRows.length) {
    const { error } = await sb.from('arc_pallets').insert(arcPalRows);
    if (error) throw error;
  }
  if (completedRows.length) {
    const { error } = await sb.from('completed_arcs').insert(completedRows);
    if (error) throw error;
  }

  const { error: appErr } = await sb
    .from('app_state')
    .update({
      queue_count: state.queueCount,
      queue_updated: state.queueUpdated,
      dock_pallets: state.dockPallets,
      dock_updated: state.dockUpdated,
      data_updated_at: new Date().toISOString(),
    })
    .eq('id', 1);
  if (appErr) throw appErr;
}

export async function resetAll(replaceWith?: Partial<PrototypeState>): Promise<void> {
  // Cancel any pending debounced save — the caller is replacing state outright.
  if (_timer) {
    clearTimeout(_timer);
    _timer = null;
  }
  _pending = null;
  const next: WritableState = {
    events: replaceWith?.events ?? [],
    manualInbound: replaceWith?.manualInbound ?? [],
    posted: replaceWith?.posted ?? { 1: [], 2: [], 3: [] },
    completed: replaceWith?.completed ?? [],
    arcPallets: replaceWith?.arcPallets ?? {},
    queueCount: replaceWith?.queueCount ?? 0,
    queueUpdated: replaceWith?.queueUpdated ?? null,
    dockPallets: replaceWith?.dockPallets ?? 0,
    dockUpdated: replaceWith?.dockUpdated ?? null,
  };
  await writeAll(next);
}

// ===== Surgical write API (per-row mutations for multi-user concurrency) =====
// Replaces the full-state saveAll for normal app activity.
// Each function writes ONE row's worth of change to one table. Two clients editing
// different rows can both succeed; only same-row conflicts have a winner.
// All surgical writes also bump app_state.data_updated_at via DB triggers (no client work needed).

// Session marker: a random per-tab id so realtime can ignore echoes of our own writes.
const SESSION_ID = (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
  ? crypto.randomUUID()
  : `s-${Math.random().toString(36).slice(2)}-${Date.now()}`;
export function getSessionId(): string { return SESSION_ID; }

// ----- Events -----
export async function upsertEvent(e: PrototypeEvent, sortOrder?: number): Promise<void> {
  const sb = getSupabase();
  const row = eventToRow(e, sortOrder ?? 0);
  const { error } = await sb.from('events').upsert(row, { onConflict: 'id' });
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function deleteEvent(id: number): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('events').delete().eq('id', id);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function upsertEvents(events: PrototypeEvent[]): Promise<void> {
  if (!events.length) return;
  const sb = getSupabase();
  const rows = events.map((e, i) => eventToRow(e, i));
  const { error } = await sb.from('events').upsert(rows, { onConflict: 'id' });
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// ----- Manual inbound -----
export async function upsertManualInbound(m: ManualInbound, sortOrder?: number): Promise<void> {
  const sb = getSupabase();
  const row = manualToRow(m, sortOrder ?? 0);
  const { error } = await sb.from('manual_inbound').upsert(row, { onConflict: 'id' });
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function deleteManualInbound(id: number): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('manual_inbound').delete().eq('id', id);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function setManualInboundOrder(orderedIds: number[]): Promise<void> {
  if (!orderedIds.length) return;
  const sb = getSupabase();
  // One PATCH per row — surgical and conflict-free.
  const results = await Promise.all(orderedIds.map((id, i) =>
    sb.from('manual_inbound').update({ sort_order: i }).eq('id', id)
  ));
  const failed = results.find((r) => r.error);
  if (failed) throw reportWriteFailure(failed.error);
  mirrorLocalBackupHint();
}

// ----- Posted rows -----
export async function upsertPostedRow(
  line: 1 | 2 | 3,
  r: PostedRow,
  sortOrder: number
): Promise<void> {
  const sb = getSupabase();
  const row: PostedDbRow = {
    id: String(r.id), line, ship: r.ship, arc: r.arc,
    hrs: Number(r.hrs ?? 0), done: !!r.done, sort_order: sortOrder,
  };
  const { error } = await sb.from('posted_rows').upsert(row, { onConflict: 'id' });
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function deletePostedRow(id: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('posted_rows').delete().eq('id', id);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function deletePostedRowsByArc(ship: string, arc: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('posted_rows').delete().eq('ship', ship).eq('arc', arc);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function setPostedRowOrder(line: 1 | 2 | 3, orderedIds: string[]): Promise<void> {
  if (!orderedIds.length) return;
  const sb = getSupabase();
  const results = await Promise.all(orderedIds.map((id, i) =>
    sb.from('posted_rows').update({ sort_order: i, line }).eq('id', id)
  ));
  const failed = results.find((r) => r.error);
  if (failed) throw reportWriteFailure(failed.error);
  mirrorLocalBackupHint();
}
export async function renamePostedArc(oldShip: string, oldArc: string, newShip: string, newArc: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('posted_rows').update({ ship: newShip, arc: newArc })
    .eq('ship', oldShip).eq('arc', oldArc);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// ----- Arc pallets -----
export async function setArcPalletsCount(arcKey: string, pallets: number): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('arc_pallets').upsert({ arc_key: arcKey, pallets: Number(pallets) || 0 }, { onConflict: 'arc_key' });
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function deleteArcPalletsByKey(arcKey: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('arc_pallets').delete().eq('arc_key', arcKey);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// ----- Completed arcs -----
export async function addCompleted(c: CompletedArc, sortOrder: number): Promise<number> {
  const sb = getSupabase();
  const row = completedToRow(c, sortOrder);
  const { data, error } = await sb.from('completed_arcs').insert(row).select('id').single();
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
  return Number((data as { id: number }).id);
}
export async function updateCompletedShipped(dbId: number, shipped: boolean, shippedAt: string | null): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('completed_arcs').update({ shipped, shipped_at: shippedAt }).eq('id', dbId);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function deleteCompleted(dbId: number): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('completed_arcs').delete().eq('id', dbId);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}
export async function renameCompletedArc(oldShip: string, oldArc: string, newShip: string, newArc: string, newArcK: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('completed_arcs').update({ ship: newShip, arc: newArc, arc_k: newArcK })
    .eq('ship', oldShip).eq('arc', oldArc);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// ----- App state (queue + dock counters) -----
export async function setAppStateFields(partial: {
  queueCount?: number;
  queueUpdated?: string | null;
  dockPallets?: number;
  dockUpdated?: string | null;
}): Promise<void> {
  const sb = getSupabase();
  const row: Record<string, unknown> = {};
  if (partial.queueCount !== undefined) row.queue_count = partial.queueCount;
  if (partial.queueUpdated !== undefined) row.queue_updated = partial.queueUpdated;
  if (partial.dockPallets !== undefined) row.dock_pallets = partial.dockPallets;
  if (partial.dockUpdated !== undefined) row.dock_updated = partial.dockUpdated;
  if (Object.keys(row).length === 0) return;
  row.data_updated_at = new Date().toISOString();
  const { error } = await sb.from('app_state').update(row).eq('id', 1);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// ----- App state (shared "Show hours tracker" toggle) -----
// One app-wide boolean. There's no auth model, so "shared" means literally everyone:
// flipping it here reflects in every other open browser on its next 10s poll.
export async function getShowHoursTracker(): Promise<boolean> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('app_state')
    .select('show_hours_tracker')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw error;
  return data?.show_hours_tracker === true;
}

export async function setShowHoursTracker(value: boolean): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('app_state')
    .update({ show_hours_tracker: !!value, data_updated_at: new Date().toISOString() })
    .eq('id', 1);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// ----- Line Hours (new tables, supabase/04_line_hours.sql) -----
// Separate from posted_rows — lines 1-4 here, no change to the existing lines 1-3 table.
// If the migration hasn't been applied yet (Preview before the db-migrate Action runs it
// on merge), Supabase reports the table as missing; we surface that as a typed error so
// the UI can show a clear "waiting on 04" message instead of crashing or affecting other tabs.

export class LineHoursTablesMissingError extends Error {
  constructor() {
    super('line_hours_items / line_hours_people not found — waiting for database update (04), applied automatically by the db-migrate Action on merge.');
    this.name = 'LineHoursTablesMissingError';
  }
}

function isMissingTableError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null | undefined;
  if (!e) return false;
  if (e.code === '42P01' || e.code === 'PGRST205') return true;
  return /relation .* does not exist|could not find the table/i.test(e.message || '');
}

// ----- po_status (supabase/08_po_status.sql, added on top of 04_line_hours.sql) -----
// Same "works before the migration runs" pattern as the rest of Line Hours: if the column
// isn't there yet, reads just come back without the key and writes are retried without it,
// rather than crashing the whole save.
let poStatusColumnMissing = false;

export function isPoStatusColumnMissing(): boolean {
  return poStatusColumnMissing;
}

function isMissingPoStatusColumnError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null | undefined;
  if (!e) return false;
  if (e.code === 'PGRST204' || e.code === '42703') return true;
  return /po_status/i.test(e.message || '') && /column/i.test(e.message || '');
}

// ----- hold_until / hold_reason (supabase/09_hold_until.sql) -----
// Same tolerance pattern as po_status: reads simply omit the columns, and the surgical
// hold save (updateLineHoursItemHold) flags this so the UI can disable the hold inputs.
let holdColumnsMissing = false;

export function isHoldColumnsMissing(): boolean {
  return holdColumnsMissing;
}

function isMissingHoldColumnError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null | undefined;
  if (!e) return false;
  if (e.code === 'PGRST204' || e.code === '42703') return true;
  return /hold_until|hold_reason/i.test(e.message || '') && /column/i.test(e.message || '');
}

interface LineHoursItemRow {
  id: string;
  name: string;
  type: string;
  date: string | null;
  l1: number;
  l2: number;
  l3: number;
  l4: number;
  priority: boolean;
  done_l1: boolean;
  done_l2: boolean;
  done_l3: boolean;
  done_l4: boolean;
  updated_by: string | null;
  updated_at: string;
  note: string | null;
  sort_order: number;
  po_status?: 'confirmed' | 'tentative' | null;
  hold_until?: string | null;
  hold_reason?: string | null;
}

function lineHoursItemToRow(it: LineHoursItem, sortOrder: number): LineHoursItemRow {
  return {
    id: String(it.id),
    name: it.name ?? '',
    type: it.type,
    date: it.date ?? null,
    l1: Number(it.hours?.[1] ?? 0),
    l2: Number(it.hours?.[2] ?? 0),
    l3: Number(it.hours?.[3] ?? 0),
    l4: Number(it.hours?.[4] ?? 0),
    priority: !!it.priority,
    done_l1: !!it.done?.[1],
    done_l2: !!it.done?.[2],
    done_l3: !!it.done?.[3],
    done_l4: !!it.done?.[4],
    updated_by: it.updatedBy ?? null,
    updated_at: it.updatedAt,
    note: it.note ?? null,
    sort_order: sortOrder,
    po_status: it.po_status ?? null,
  };
}

function lineHoursItemFromRow(r: LineHoursItemRow): LineHoursItem {
  const item: LineHoursItem = {
    id: String(r.id),
    name: r.name ?? '',
    type: r.type as LineHoursItem['type'],
    date: r.date,
    hours: { 1: Number(r.l1 ?? 0), 2: Number(r.l2 ?? 0), 3: Number(r.l3 ?? 0), 4: Number(r.l4 ?? 0) },
    priority: !!r.priority,
    done: { 1: !!r.done_l1, 2: !!r.done_l2, 3: !!r.done_l3, 4: !!r.done_l4 },
    updatedAt: r.updated_at,
  };
  if (r.updated_by != null) item.updatedBy = r.updated_by;
  if (r.note != null) item.note = r.note;
  // Only set the key when the row actually had it — if supabase/08_po_status.sql hasn't been
  // run yet, Supabase's select('*') simply omits the column rather than erroring, and the UI
  // treats a missing key as "Auto" (see isPoStatusColumnMissing).
  if ('po_status' in r) item.po_status = r.po_status ?? null;
  // Same "missing column -> omitted key" tolerance as po_status (see isHoldColumnsMissing).
  if ('hold_until' in r) item.hold_until = r.hold_until ?? null;
  if ('hold_reason' in r) item.hold_reason = r.hold_reason ?? null;
  item.sortOrder = Number(r.sort_order ?? 0);
  return item;
}

export async function loadLineHoursData(): Promise<{ items: LineHoursItem[]; people: string[] }> {
  const sb = getSupabase();
  const [itemsRes, peopleRes] = await Promise.all([
    sb.from('line_hours_items').select('*').order('sort_order', { ascending: true, nullsFirst: false }),
    sb.from('line_hours_people').select('*').order('sort_order', { ascending: true, nullsFirst: false }),
  ]);
  if (itemsRes.error) {
    if (isMissingTableError(itemsRes.error)) throw new LineHoursTablesMissingError();
    throw itemsRes.error;
  }
  if (peopleRes.error) {
    if (isMissingTableError(peopleRes.error)) throw new LineHoursTablesMissingError();
    throw peopleRes.error;
  }
  const rows = (itemsRes.data as LineHoursItemRow[] | null) || [];
  // No rows to inspect — assume the migration has been run rather than flipping the UI into
  // "disabled" for an empty work list.
  if (rows.length > 0) poStatusColumnMissing = !('po_status' in rows[0]);
  if (rows.length > 0) holdColumnsMissing = !('hold_until' in rows[0]);
  return {
    items: rows.map(lineHoursItemFromRow),
    people: ((peopleRes.data as { name: string }[] | null) || []).map((r) => r.name),
  };
}

export async function upsertLineHoursItem(item: LineHoursItem, sortOrder: number): Promise<void> {
  const sb = getSupabase();
  const row = lineHoursItemToRow(item, sortOrder);
  const { error } = await sb.from('line_hours_items').upsert(row, { onConflict: 'id' });
  if (error) {
    if (isMissingPoStatusColumnError(error)) {
      poStatusColumnMissing = true;
      const { po_status: _dropped, ...rowWithoutPoStatus } = row;
      const retry = await sb.from('line_hours_items').upsert(rowWithoutPoStatus, { onConflict: 'id' });
      if (retry.error) throw reportWriteFailure(retry.error);
      mirrorLocalBackupHint();
      return;
    }
    throw reportWriteFailure(error);
  }
  mirrorLocalBackupHint();
}

export async function updateLineHoursItemDate(
  id: string,
  date: string | null,
  updatedBy: string,
  updatedAt: string
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('line_hours_items')
    .update({ date, updated_by: updatedBy, updated_at: updatedAt })
    .eq('id', id);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// Surgical write for the hold fields — same stale-copy-avoidance reason as updateLineHoursItemDate.
// The hold UI must use ONLY this function, never the full-row upsertLineHoursItem.
export async function updateLineHoursItemHold(
  id: string,
  holdUntil: string | null,
  holdReason: string | null,
  updatedBy: string,
  updatedAt: string
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('line_hours_items')
    .update({ hold_until: holdUntil, hold_reason: holdReason, updated_by: updatedBy, updated_at: updatedAt })
    .eq('id', id);
  if (error) {
    if (isMissingHoldColumnError(error)) holdColumnsMissing = true;
    throw reportWriteFailure(error);
  }
  mirrorLocalBackupHint();
}

export async function deleteLineHoursItem(id: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('line_hours_items').delete().eq('id', id);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

export async function setLineHoursItemOrder(orderedIds: string[]): Promise<void> {
  if (!orderedIds.length) return;
  const sb = getSupabase();
  const results = await Promise.all(
    orderedIds.map((id, i) => sb.from('line_hours_items').update({ sort_order: i }).eq('id', id)),
  );
  const failed = results.find((r) => r.error);
  if (failed) throw reportWriteFailure(failed.error);
  mirrorLocalBackupHint();
}

// Surgical write for a single row's floor position — used when a row flips to Current and is
// stamped onto the end of the floor queue. Never a full-row upsert (see upsertLineHoursItem),
// same stale-copy-avoidance reason as updateLineHoursItemDate.
export async function updateLineHoursItemSortOrder(id: string, sortOrder: number): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('line_hours_items').update({ sort_order: sortOrder }).eq('id', id);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

export async function upsertLineHoursPerson(name: string, sortOrder: number): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('line_hours_people').upsert({ name, sort_order: sortOrder }, { onConflict: 'name' });
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

export async function deleteLineHoursPerson(name: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('line_hours_people').delete().eq('name', name);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// ----- Line Hours archive (supabase/13_lh_archive.sql) -----
// Every delete from line_hours_items is copied here FIRST by a `before delete` DB trigger — the
// app never writes a delete to this table itself, and there is no delete function for it here.
// Read-only (listLineHoursArchive) plus one write (restoreLineHoursArchive), which only ever
// inserts into line_hours_items and marks the archive row restored — it never removes the row.

interface LineHoursArchiveRow {
  archive_id: number;
  item_id: string;
  name: string;
  type: string | null;
  date: string | null;
  l1: number;
  l2: number;
  l3: number;
  l4: number;
  done_l1: boolean;
  done_l2: boolean;
  done_l3: boolean;
  done_l4: boolean;
  priority: boolean;
  note: string | null;
  po_status: string | null;
  row_json: Record<string, unknown>;
  pos: string[] | null;
  cleared_at: string;
  cleared_by: string | null;
  restored_at: string | null;
}

export interface LineHoursArchiveItem {
  archiveId: number;
  itemId: string;
  name: string;
  type: LineHoursItem['type'] | null;
  date: string | null;
  hours: Partial<Record<Line, number>>;
  done: Partial<Record<Line, boolean>>;
  priority: boolean;
  note: string | null;
  poStatus: 'confirmed' | 'tentative' | null;
  pos: string[];
  clearedAt: string;
  clearedBy: string | null;
  restoredAt: string | null;
  rowJson: Record<string, unknown>;
}

function archiveItemFromRow(r: LineHoursArchiveRow): LineHoursArchiveItem {
  return {
    archiveId: r.archive_id,
    itemId: r.item_id,
    name: r.name ?? '',
    type: (r.type as LineHoursItem['type'] | null) ?? null,
    date: r.date,
    hours: { 1: Number(r.l1 ?? 0), 2: Number(r.l2 ?? 0), 3: Number(r.l3 ?? 0), 4: Number(r.l4 ?? 0) },
    done: { 1: !!r.done_l1, 2: !!r.done_l2, 3: !!r.done_l3, 4: !!r.done_l4 },
    priority: !!r.priority,
    note: r.note ?? null,
    poStatus: (r.po_status as 'confirmed' | 'tentative' | null) ?? null,
    pos: r.pos ?? [],
    clearedAt: r.cleared_at,
    clearedBy: r.cleared_by ?? null,
    restoredAt: r.restored_at ?? null,
    rowJson: r.row_json ?? {},
  };
}

// Read-only. A missing table (migration 13 not applied yet) is treated the same as "nothing
// archived yet" — the Archive panel shows its empty state, never an error, same tolerance as
// LineHoursTablesMissingError gives the rest of the tab for 04.
export async function listLineHoursArchive(): Promise<LineHoursArchiveItem[]> {
  const sb = getSupabase();
  const { data, error } = await sb.from('line_hours_archive').select('*').order('cleared_at', { ascending: false });
  if (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
  return ((data as LineHoursArchiveRow[] | null) || []).map(archiveItemFromRow);
}

// Puts an archived row back into line_hours_items (same id, or a fresh one if that id is taken by
// a newer row), then marks the archive row restored — a targeted update, never a delete. The
// restored row is reconstructed from row_json (the full original row, see the trigger in
// 13_lh_archive.sql) so any column added after the row was archived still comes back correctly.
export async function restoreLineHoursArchive(archiveId: number): Promise<LineHoursItem> {
  const sb = getSupabase();
  const { data: archiveData, error: fetchErr } = await sb
    .from('line_hours_archive')
    .select('*')
    .eq('archive_id', archiveId)
    .maybeSingle();
  if (fetchErr) throw reportWriteFailure(fetchErr);
  if (!archiveData) throw new Error(`Archive row ${archiveId} not found`);
  const archived = archiveData as LineHoursArchiveRow;
  const original = (archived.row_json || {}) as Record<string, unknown>;

  const originalId = String(original.id ?? archived.item_id);
  const { data: existing, error: checkErr } = await sb.from('line_hours_items').select('id').eq('id', originalId).maybeSingle();
  if (checkErr) throw reportWriteFailure(checkErr);
  const id = existing ? `${originalId}-restored-${Date.now()}` : originalId;

  const insertRow = { ...original, id, updated_at: new Date().toISOString() } as LineHoursItemRow;
  const { error: insertErr } = await sb.from('line_hours_items').insert(insertRow);
  if (insertErr) throw reportWriteFailure(insertErr);

  const { error: markErr } = await sb
    .from('line_hours_archive')
    .update({ restored_at: new Date().toISOString() })
    .eq('archive_id', archiveId);
  if (markErr) throw reportWriteFailure(markErr);

  mirrorLocalBackupHint();
  return lineHoursItemFromRow(insertRow);
}

// ----- Line Hours blackouts (supabase/05_line_hours_blackouts.sql) -----
interface LineHoursBlackoutRow {
  id: string;
  label: string;
  start_date: string;
  end_date: string;
  all_day: boolean;
  start_min: number;
  end_min: number;
  lines: number[] | null;
  receiving?: boolean | null;
  production?: boolean | null;
  inbound?: boolean | null;
  created_by?: string | null;
}

/** Days off / holidays. Missing table (migration not run) = no blackouts, never an error. */
export async function loadLineHoursBlackouts(): Promise<Blackout[]> {
  const sb = getSupabase();
  const { data, error } = await sb.from('line_hours_blackouts').select('*').order('start_date', { ascending: true });
  if (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
  return ((data as LineHoursBlackoutRow[] | null) || []).map((r) => ({
    id: String(r.id),
    label: r.label ?? '',
    startDate: String(r.start_date).slice(0, 10),
    endDate: String(r.end_date || r.start_date).slice(0, 10),
    allDay: !!r.all_day,
    startMin: Number(r.start_min),
    endMin: Number(r.end_min),
    lines: (r.lines || []).map(Number).filter((n) => n >= 1 && n <= 4) as Line[],
    receiving: !!r.receiving,
    production: r.production !== false,
    inbound: !!r.inbound,
  }));
}

export async function upsertLineHoursBlackout(b: Blackout, by?: string): Promise<void> {
  const sb = getSupabase();
  const row: LineHoursBlackoutRow = {
    id: b.id,
    label: b.label ?? '',
    start_date: b.startDate,
    end_date: b.endDate || b.startDate,
    all_day: !!b.allDay,
    start_min: b.startMin,
    end_min: b.endMin,
    lines: b.lines || [],
    receiving: !!b.receiving,
    production: b.production !== false,
    inbound: !!b.inbound,
    created_by: by ?? null,
  };
  const { error } = await sb.from('line_hours_blackouts').upsert(row, { onConflict: 'id' });
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

export async function deleteLineHoursBlackout(id: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('line_hours_blackouts').delete().eq('id', id);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// ----- 3PL Inbound (supabase/12_tpl_inbound.sql) -----
// Own tables, loaded/saved independently of the rest of the app's data, same shape as Line
// Hours. Missing table(s) or an empty result both just mean "nothing to show yet" — see
// loadTplInboundData — never an error, per the tab's empty-state requirement.
interface TplInboundRow {
  po: string;
  supplier: string | null;
  location_code: string | null;
  arrival_date: string | null;
  type: 'tentative' | 'confirmed';
  cases: number | null;
  pallets: number | null;
  weight_lb: number | null;
  line_count: number | null;
  note: string | null;
  private_note: string | null;
  received: boolean;
  received_date: string | null;
  received_manual?: boolean | null;
  received_manual_at?: string | null;
  pickup_ref: string | null;
  pallet_dims: string | null;
  updated_by: string | null;
  updated_at: string;
  sheet_arrival_date: string | null;
  sheet_location_code: string | null;
}

interface TplLocationRow {
  code: string;
  name: string;
  color: string;
  badge: string;
  address: string | null;
  sort_order: number;
}

function tplInboundFromRow(r: TplInboundRow): TplInboundItem {
  return {
    po: String(r.po),
    supplier: r.supplier ?? '',
    locationCode: r.location_code ?? null,
    arrivalDate: r.arrival_date ?? null,
    type: r.type === 'confirmed' ? 'confirmed' : 'tentative',
    cases: r.cases ?? null,
    pallets: r.pallets ?? null,
    weightLb: r.weight_lb ?? null,
    lineCount: r.line_count ?? null,
    note: r.note ?? null,
    privateNote: r.private_note ?? null,
    received: !!r.received,
    receivedDate: r.received_date ?? null,
    // supabase/14_tpl_received_manual.sql — same "missing column -> omitted key" tolerance as
    // po_status/hold_until above: before that migration runs, select('*') simply omits these
    // keys, so they come back null rather than erroring.
    receivedManual: 'received_manual' in r ? r.received_manual ?? null : null,
    receivedManualAt: 'received_manual_at' in r ? r.received_manual_at ?? null : null,
    pickupRef: r.pickup_ref ?? null,
    palletDims: r.pallet_dims ?? null,
    updatedBy: r.updated_by ?? null,
    updatedAt: r.updated_at,
    sheetArrivalDate: r.sheet_arrival_date ?? null,
    sheetLocationCode: r.sheet_location_code ?? null,
  };
}

function tplLocationFromRow(r: TplLocationRow): TplLocation {
  return {
    code: r.code,
    name: r.name,
    color: r.color,
    badge: r.badge,
    address: r.address ?? '',
    sortOrder: Number(r.sort_order ?? 999),
  };
}

export async function loadTplInboundData(): Promise<{ items: TplInboundItem[]; locations: TplLocation[] }> {
  const sb = getSupabase();
  const [itemsRes, locRes] = await Promise.all([
    sb.from('tpl_inbound').select('*').order('arrival_date', { ascending: true, nullsFirst: false }),
    sb.from('tpl_locations').select('*').order('sort_order', { ascending: true }),
  ]);
  if (itemsRes.error && !isMissingTableError(itemsRes.error)) throw itemsRes.error;
  if (locRes.error && !isMissingTableError(locRes.error)) throw locRes.error;
  const itemRows = (itemsRes.error ? [] : (itemsRes.data as TplInboundRow[] | null)) || [];
  const locRows = (locRes.error ? [] : (locRes.data as TplLocationRow[] | null)) || [];
  return {
    items: itemRows.map(tplInboundFromRow),
    locations: locRows.map(tplLocationFromRow),
  };
}

// Every edit below is a targeted `.update({changed fields}).eq('po', po)` — never a full-row
// upsert, so an app edit can never clobber a field it didn't touch (the feed, or another edit,
// may have written it a moment ago). Mirrors updateLineHoursItemDate/updateLineHoursItemHold.

export async function updateTplInboundDate(
  po: string,
  arrivalDate: string | null,
  updatedBy: string | null,
  updatedAt: string
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('tpl_inbound')
    .update({ arrival_date: arrivalDate, updated_by: updatedBy, updated_at: updatedAt })
    .eq('po', po);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

/** The one-click "Mark Confirmed" / "Mark Tentative" toggle. Never writes anything else. */
export async function updateTplInboundType(
  po: string,
  type: 'tentative' | 'confirmed',
  updatedBy: string | null,
  updatedAt: string
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('tpl_inbound')
    .update({ type, updated_by: updatedBy, updated_at: updatedAt })
    .eq('po', po);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

/**
 * The popup's 3-button status control (spec §10a), for the two transitions that touch
 * `received_manual`: marking Received (`receivedManual=true`, no `type`), and moving off Received
 * back to Tentative/Confirmed (`receivedManual=false`, plus `type` only when it's actually
 * changing — the plain Tentative<->Confirmed toggle while NOT on Received goes through
 * updateTplInboundType instead, which never touches `received_manual`).
 */
export async function updateTplInboundReceived(
  po: string,
  receivedManual: boolean,
  receivedManualAt: string,
  updatedBy: string | null,
  updatedAt: string,
  type?: 'tentative' | 'confirmed'
): Promise<void> {
  const sb = getSupabase();
  const row: Record<string, unknown> = {
    received_manual: receivedManual,
    received_manual_at: receivedManualAt,
    updated_by: updatedBy,
    updated_at: updatedAt,
  };
  if (type) row.type = type;
  const { error } = await sb.from('tpl_inbound').update(row).eq('po', po);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

/** Manual location override from the popup. */
export async function updateTplInboundLocation(
  po: string,
  locationCode: string | null,
  updatedBy: string | null,
  updatedAt: string
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('tpl_inbound')
    .update({ location_code: locationCode, updated_by: updatedBy, updated_at: updatedAt })
    .eq('po', po);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

export async function updateTplInboundNote(
  po: string,
  note: string | null,
  updatedBy: string | null,
  updatedAt: string
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb
    .from('tpl_inbound')
    .update({ note, updated_by: updatedBy, updated_at: updatedAt })
    .eq('po', po);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

export interface TplInboundManualFields {
  pickupRef?: string | null;
  pallets?: number | null;
  weightLb?: number | null;
  palletDims?: string | null;
}

// Pickup ref / pallets / weight / pallet dims — optional plain fields filled by hand, no parser.
// Only the keys actually passed in `fields` are written.
export async function updateTplInboundManual(
  po: string,
  fields: TplInboundManualFields,
  updatedBy: string | null,
  updatedAt: string
): Promise<void> {
  const sb = getSupabase();
  const row: Record<string, unknown> = { updated_by: updatedBy, updated_at: updatedAt };
  if ('pickupRef' in fields) row.pickup_ref = fields.pickupRef ?? null;
  if ('pallets' in fields) row.pallets = fields.pallets ?? null;
  if ('weightLb' in fields) row.weight_lb = fields.weightLb ?? null;
  if ('palletDims' in fields) row.pallet_dims = fields.palletDims ?? null;
  const { error } = await sb.from('tpl_inbound').update(row).eq('po', po);
  if (error) throw reportWriteFailure(error);
  mirrorLocalBackupHint();
}

// Legend edit — saves only the one row (spec §3). Most codes already have a seeded row, so this
// is normally a targeted update; a brand-new code the feed surfaced (no legend row yet) falls
// back to inserting it, which is a genuine new row, not a partial-edit upsert.
export async function saveTplLocation(
  code: string,
  patch: { name?: string; color?: string; address?: string }
): Promise<void> {
  const sb = getSupabase();
  const { data, error } = await sb.from('tpl_locations').update(patch).eq('code', code).select('code');
  if (error) throw reportWriteFailure(error);
  if (!data || (data as unknown[]).length === 0) {
    const insertRow = {
      code,
      name: patch.name ?? code,
      color: patch.color ?? '#9aa1a9',
      badge: code.slice(0, 3).toUpperCase(),
      address: patch.address ?? '',
      sort_order: 999,
    };
    const { error: insErr } = await sb.from('tpl_locations').insert(insertRow);
    if (insErr) throw reportWriteFailure(insErr);
  }
  mirrorLocalBackupHint();
}

// ----- Add event (docs/TPL_INBOUND_FEED.md "hand-added rows") -----

export interface PoLookupInfo {
  po: string;
  supplier: string | null;
  cases: number | null;
  lineCount: number | null;
  privateNote: string | null;
  arrivalDate: string | null;
  received: boolean | null;
  updatedAt: string | null;
}

/**
 * Read-only lookup into `po_lookup` (supabase/15_po_lookup.sql) for the add-popup's PO-info
 * panel. The table may not exist yet, the PO may not be in it yet (main's feed fills it in within
 * ~5 min of a PO showing up anywhere), or the request may just fail — all three are "no info yet",
 * never an error, so this never throws.
 */
export async function lookupPo(po: string): Promise<PoLookupInfo | null> {
  try {
    const sb = getSupabase();
    const { data, error } = await sb.from('po_lookup').select('*').eq('po', po).maybeSingle();
    if (error || !data) return null;
    const r = data as Record<string, unknown>;
    return {
      po: String(r.po),
      supplier: (r.supplier as string | null) ?? null,
      cases: (r.cases as number | null) ?? null,
      lineCount: (r.line_count as number | null) ?? null,
      privateNote: (r.private_note as string | null) ?? null,
      arrivalDate: (r.arrival_date as string | null) ?? null,
      received: (r.received as boolean | null) ?? null,
      updatedAt: (r.updated_at as string | null) ?? null,
    };
  } catch {
    return null;
  }
}

export interface NewTplInboundInput {
  po: string;
  locationCode: string;
  arrivalDate: string;
  type: 'tentative' | 'confirmed';
  note?: string | null;
  updatedBy: string | null;
  updatedAt: string;
  manual?: TplInboundManualFields;
}

export type InsertTplInboundResult = { status: 'ok' } | { status: 'duplicate' };

/**
 * The add-popup's Save: a plain `.insert()` (never an upsert — this is the one path that creates
 * a brand-new row rather than editing an existing one). Writes exactly po/location_code/
 * arrival_date/type/note/updated_by/updated_at, plus any manual field actually filled in. Never
 * writes sheet_arrival_date/sheet_location_code (the feed treats a NULL sheet_* pair as "hand-
 * added", docs/TPL_INBOUND_FEED.md) or received/received_manual (the add popup has no Received
 * option). A concurrent insert of the same PO (Postgres 23505) comes back as a `duplicate` result
 * instead of throwing, so the UI can fall back to the same "already on" panel.
 */
export async function insertTplInbound(input: NewTplInboundInput): Promise<InsertTplInboundResult> {
  const sb = getSupabase();
  const row: Record<string, unknown> = {
    po: input.po,
    location_code: input.locationCode,
    arrival_date: input.arrivalDate,
    type: input.type,
    note: input.note ?? null,
    updated_by: input.updatedBy,
    updated_at: input.updatedAt,
  };
  if (input.manual) {
    if ('pickupRef' in input.manual) row.pickup_ref = input.manual.pickupRef ?? null;
    if ('pallets' in input.manual) row.pallets = input.manual.pallets ?? null;
    if ('weightLb' in input.manual) row.weight_lb = input.manual.weightLb ?? null;
    if ('palletDims' in input.manual) row.pallet_dims = input.manual.palletDims ?? null;
  }
  const { error } = await sb.from('tpl_inbound').insert(row);
  if (error) {
    if ((error as { code?: string }).code === '23505') return { status: 'duplicate' };
    throw reportWriteFailure(error);
  }
  mirrorLocalBackupHint();
  return { status: 'ok' };
}

// ----- Realtime subscription -----
// Subscribes to changes on all our tables. Calls `onChange()` when another client mutates anything.
// Returns an unsubscribe function.
export function subscribeToChanges(onChange: () => void): () => void {
  const sb = getSupabase();
  const ch = sb.channel('arc-ops-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'manual_inbound' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'posted_rows' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'arc_pallets' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'completed_arcs' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'app_state' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'line_hours_items' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'line_hours_people' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'line_hours_blackouts' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tpl_inbound' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tpl_locations' }, () => onChange())
    .subscribe();
  return () => { sb.removeChannel(ch); };
}

// Tells the client layer it should refresh its localStorage backup (if used). No-op on its own here;
// prototype.ts wraps this in an event so it can call its own localStorage backup function.
// Every surgical write is fire-and-forget from the UI (`void db.x()`), so a rejected write
// used to vanish silently: the change stayed on screen and disappeared on refresh.
// Broadcast failures so the UI can tell the user the change did NOT save.
export function reportWriteFailure(err: unknown): unknown {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try { window.dispatchEvent(new CustomEvent('arc-ops-save-failed', { detail: err })); } catch { /* ignore */ }
  }
  return err;
}

function mirrorLocalBackupHint(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try { window.dispatchEvent(new Event('arc-ops-state-changed')); } catch { /* ignore */ }
  }
}


// ===== Snapshots (server-side time-travel backups) =====

export interface SnapshotRow {
  id: number;
  created_at: string;
  source: string;
  payload: {
    capturedAt?: string;
    events: EventRow[];
    manual_inbound: ManualRow[];
    posted_rows: PostedDbRow[];
    arc_pallets: ArcPalRow[];
    completed_arcs: CompletedRow[];
    app_state: { queue_count?: number; queue_updated?: string | null; dock_pallets?: number; dock_updated?: string | null } | null;
  };
}

export async function listSnapshots(limit = 50): Promise<Array<{ id: number; created_at: string; source: string; counts: Record<string, number> }>> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('snapshots')
    .select('id, created_at, source, payload')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data || []).map((r: any) => ({
    id: r.id,
    created_at: r.created_at,
    source: r.source,
    counts: {
      events: (r.payload?.events || []).length,
      posted: (r.payload?.posted_rows || []).length,
      completed: (r.payload?.completed_arcs || []).length,
      arc_pallets: (r.payload?.arc_pallets || []).length,
      manual: (r.payload?.manual_inbound || []).length,
    },
  }));
}

export async function getSnapshot(id: number): Promise<SnapshotRow | null> {
  const sb = getSupabase();
  const { data, error } = await sb.from('snapshots').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as SnapshotRow | null;
}

// Convert a snapshot payload (table-shape) back into prototype state-shape.
function snapshotToState(snap: SnapshotRow): WritableState {
  const p = snap.payload;
  return {
    events: (p.events || []).map(eventFromRow),
    manualInbound: (p.manual_inbound || []).map(manualFromRow),
    posted: postedFromRows(p.posted_rows || []),
    completed: (p.completed_arcs || []).map(completedFromRow),
    arcPallets: (p.arc_pallets || []).reduce<Record<string, number>>((acc, r) => { acc[r.arc_key] = Number(r.pallets); return acc; }, {}),
    queueCount: Number(p.app_state?.queue_count ?? 0),
    queueUpdated: p.app_state?.queue_updated ?? null,
    dockPallets: Number(p.app_state?.dock_pallets ?? 0),
    dockUpdated: p.app_state?.dock_updated ?? null,
  };
}

export async function restoreFromSnapshot(id: number): Promise<void> {
  const snap = await getSnapshot(id);
  if (!snap) throw new Error(`Snapshot ${id} not found`);
  const next = snapshotToState(snap);
  // Same path as Reset/Import — full bulk-replace, intentional and guard-bypassing.
  await resetAll(next);
}
