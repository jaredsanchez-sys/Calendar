// Pure logic for the "3PL Inbound" tab — POs that ship straight from the supplier to a 3PL and
// never touch Neato LV1 (Vegas). No DOM, no Supabase. See docs/3PL_INBOUND_SPEC.md (§6, §9) for
// the rules this encodes, and docs/TPL_INBOUND_FEED.md for the write contract the external feed
// (main's arcops-sheet-sync) must follow.

export type TplEventType = 'tentative' | 'confirmed';

export interface TplLocation {
  code: string;
  name: string;
  color: string;
  badge: string;
  address: string;
  sortOrder: number;
}

export interface TplInboundItem {
  po: string;
  supplier: string;
  locationCode: string | null;
  arrivalDate: string | null; // 'YYYY-MM-DD'
  type: TplEventType;
  cases: number | null;
  pallets: number | null;
  weightLb: number | null;
  lineCount: number | null;
  note: string | null;
  privateNote: string | null;
  received: boolean;
  receivedDate: string | null;
  receivedManual: boolean | null;
  receivedManualAt: string | null;
  pickupRef: string | null;
  palletDims: string | null;
  updatedBy: string | null;
  updatedAt: string;
  sheetArrivalDate: string | null;
  sheetLocationCode: string | null;
}

// Fixed stacking order (spec §9): TQL, then the 5 AB sites west→east. Unknown codes (not yet
// given a legend row) sort after all of these, so a brand-new 3PL always lands at the end
// instead of disturbing the aligned slots the known sites rely on.
export const DEFAULT_TPL_LOCATIONS: TplLocation[] = [
  { code: 'TQL', name: 'TQL Cross-Dock', color: '#2a9d8f', badge: 'TQL', address: '', sortOrder: 0 },
  { code: 'ABONTARIO', name: 'AB Ontario, CA', color: '#3b82f6', badge: 'ONT', address: '', sortOrder: 1 },
  { code: 'ABFTWORTH', name: 'AB Fort Worth, TX', color: '#f4a261', badge: 'FTW', address: '', sortOrder: 2 },
  { code: 'ABEDGERTON', name: 'AB Edgerton, KS', color: '#2ecc71', badge: 'EDG', address: '', sortOrder: 3 },
  { code: 'ABGASTON', name: 'AB Gaston, SC', color: '#e63946', badge: 'GSN', address: '', sortOrder: 4 },
  { code: 'ABBATH', name: 'AB Bath, PA', color: '#9b5de5', badge: 'BTH', address: '', sortOrder: 5 },
];

export const UNASSIGNED_COLOR = '#9aa1a9';

// ----- Scope / location resolution (spec §6, §9) ---------------------------------------------

export interface LocationInput {
  warehouseCode?: string | null;
  poDest?: string | null;
  privateNote?: string | null;
}

// Only TQL and AB* warehouse codes are 3PLs. Haul labels Vegas as NEATOHQ, NEATOLV1 and the like
// (never "VEGAS"), so anything that isn't TQL/AB* is treated as "not a 3PL code" and falls through
// to the private note / PO Dest rules — it never puts a Vegas PO on this tab by itself.
export function normalizeWarehouseCode(code: string | null | undefined): string | null {
  const c = (code || '').trim().toUpperCase();
  if (c === 'TQL' || /^AB[A-Z]/.test(c)) return c;
  return null;
}

// "Ft. Worth, TX" -> ABFTWORTH, "SHIP TO TQL" -> TQL, and the same for Ontario, Bath, Edgerton
// and Gaston. Checked as case-insensitive substrings so punctuation/casing in the free-text
// private note never matters.
export function parsePrivateNoteLocation(note: string | null | undefined): string | null {
  const n = note || '';
  if (/ship\s*to\s*tql/i.test(n)) return 'TQL';
  if (/ft\.?\s*worth|fort\s*worth/i.test(n)) return 'ABFTWORTH';
  if (/ontario/i.test(n)) return 'ABONTARIO';
  if (/edgerton/i.test(n)) return 'ABEDGERTON';
  if (/gaston/i.test(n)) return 'ABGASTON';
  if (/bath/i.test(n)) return 'ABBATH';
  return null;
}

/**
 * Location rule order (spec §9, corrected from an earlier draft): Haul warehouse_code first,
 * then the private note, then PO Dest. PO Dest is deliberately last — POs 941–946 have a blank
 * PO Dest (which defaults to VEGAS) but are genuine AB POs, so PO Dest alone would misclassify
 * them. warehouse_code or the private note always wins when either is present.
 */
export function resolveLocation(input: LocationInput): string | null {
  const wc = normalizeWarehouseCode(input.warehouseCode);
  if (wc) return wc;
  const fromNote = parsePrivateNoteLocation(input.privateNote);
  if (fromNote) return fromNote;
  const dest = (input.poDest || '').trim().toUpperCase();
  if (dest === 'TQL') return 'TQL';
  return null;
}

/** A PO is in scope (shows on this tab) when it resolves to a non-Vegas destination at all. */
export function isInScope(input: LocationInput): boolean {
  return resolveLocation(input) !== null;
}

/** Haul's po_number is zero-padded ("000946") — strip leading zeros for display/matching. */
export function stripLeadingZeros(po: string): string {
  return po.replace(/^0+(?=\d)/, '');
}

/**
 * The add popup's PO# field: strip anything that isn't a digit (so "PO 950" / "PO950" both work),
 * then strip leading zeros the same way the feed does, so a hand-typed PO always matches the feed's
 * normalized form.
 */
export function normalizePoNumber(raw: string): string {
  return stripLeadingZeros(raw.replace(/\D+/g, ''));
}

// ----- Legend / display helpers -----------------------------------------------------------

export interface LocationStyle {
  code: string | null;
  name: string;
  color: string;
  badge: string;
  unassigned: boolean;
}

/** Unknown/new codes render grey with "unassigned color" (spec §3) instead of erroring. */
export function locationStyle(code: string | null | undefined, locations: TplLocation[]): LocationStyle {
  const match = code ? locations.find((l) => l.code === code) : undefined;
  if (match) return { code: match.code, name: match.name, color: match.color, badge: match.badge, unassigned: false };
  return { code: code ?? null, name: code || 'Unassigned', color: UNASSIGNED_COLOR, badge: (code || '?').slice(0, 3).toUpperCase(), unassigned: true };
}

/** Legend/day-cell order: known locations by sortOrder, then any unknown code last (stable, by code). */
export function sortLocationsForDisplay(locations: TplLocation[]): TplLocation[] {
  return locations.slice().sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
}

/** Stacking index for a day cell — known locations in sortOrder, unknown codes pushed to the end. */
export function stackIndex(code: string | null | undefined, locations: TplLocation[]): number {
  const match = code ? locations.find((l) => l.code === code) : undefined;
  return match ? match.sortOrder : Number.MAX_SAFE_INTEGER;
}

/** Legend click toggles a location on/off as a view filter only — never a write. */
export function isLocationVisible(code: string | null | undefined, hiddenCodes: ReadonlySet<string>): boolean {
  return !hiddenCodes.has(code ?? '');
}

// ----- Event look / lifecycle status (spec §4, §9, §10) -------------------------------------

export type TplStatus = 'tentative' | 'confirmed' | 'received';

export interface TplReceivedInput {
  received: boolean;
  receivedManual?: boolean | null;
}

/**
 * Displayed received = `coalesce(received_manual, received)` (spec §10a). The feed keeps writing
 * `received` every run and never touches `received_manual`, so once Jared marks a PO Received by
 * hand, that manual mark always wins over the feed — even if the feed hasn't caught up yet.
 */
export function displayReceived(item: TplReceivedInput): boolean {
  return item.receivedManual ?? item.received;
}

export interface TplStatusInput extends TplReceivedInput {
  type: TplEventType;
}

/** The three-state lifecycle (spec §10): received (manual-or-feed) wins over tentative/confirmed. */
export function displayStatus(item: TplStatusInput): TplStatus {
  if (displayReceived(item)) return 'received';
  return item.type === 'confirmed' ? 'confirmed' : 'tentative';
}

/** CSS class driving the chip's look for each lifecycle state (spec §10d). */
export function eventVisualClass(status: TplStatus): string {
  return `tpl-${status}`;
}

/** Label text shown at the start of the chip — color is never the only signal (spec §10d). */
export function statusTag(status: TplStatus): string {
  if (status === 'confirmed') return '▼ CONF';
  if (status === 'received') return '✓';
  return 'TENT';
}

// ----- Chip text (spec §9, §10c) -------------------------------------------------------------

export interface TruckNote {
  index: number;
  total: number;
}

// "truck 1 of 2" / "truck 1/2" in the PO's private note — shown in the popup only (spec §10c);
// the chip itself no longer carries a truck position.
export function noteTruck(note: string | null | undefined): TruckNote | null {
  const m = /truck\s*(\d+)\s*(?:of|\/)\s*(\d+)/i.exec(note || '');
  if (!m) return null;
  const index = +m[1], total = +m[2];
  return index >= 1 && total >= index ? { index, total } : null;
}

function supplierShort(supplier: string | null | undefined): string {
  const s = (supplier || '').trim();
  if (s.length <= 16) return s;
  const firstWord = s.split(/\s+/)[0];
  return firstWord.length <= 16 ? firstWord : s.slice(0, 15) + '…';
}

/** "[badge] PO# · supplier short", e.g. "ONT 946 · Tuffy's". Badge is always shown; no truck suffix (spec §10c). */
export function chipText(item: { po: string; supplier: string | null | undefined }, badge: string): string {
  return `${badge} ${item.po} · ${supplierShort(item.supplier)}`;
}

// ----- Search (TASK.md: 3PL Inbound search box) ----------------------------------------------
//
// One pure matcher backs both the calendar-chip filter and the results list below it — same
// text in, same answer, whether it's deciding to hide a chip or to list it. Case-insensitive
// throughout; an empty query always matches.

export interface TplSearchItem {
  po: string;
  supplier?: string | null;
  locationCode?: string | null;
  privateNote?: string | null;
}

function searchText(s: string | null | undefined): string {
  return (s || '').toLowerCase();
}

// "PO 945" / "#945" / "po945" all search the PO number as "945" — strip a leading po/# marker
// (and any space between it and the digits) before the partial-match check.
function stripPoPrefix(q: string): string {
  return q.replace(/^\s*(?:po\s*|#\s*)/i, '').trim();
}

// Every field except the PO number matches only at the start of a word, so "ont" finds "ONT dock"
// or "to ONT" but not "front" or "Montreal" — a query landing mid-word is too noisy to be useful.
// `q` is already lowercased by the caller; "start of word" means the match is at index 0 or the
// preceding character isn't alphanumeric.
function matchesWordStart(haystack: string | null | undefined, q: string): boolean {
  const h = searchText(haystack);
  let idx = h.indexOf(q);
  while (idx !== -1) {
    const prev = idx === 0 ? '' : h[idx - 1];
    if (!/[a-z0-9]/i.test(prev)) return true;
    idx = h.indexOf(q, idx + 1);
  }
  return false;
}

/**
 * Whether one 3PL row matches a free-text query: PO number (partial match anywhere, a leading
 * "PO"/"#" ignored), supplier, location code/badge/name, or private note (including truck text) —
 * the latter four matched only at the start of a word.
 */
export function tplItemMatchesSearch(
  item: TplSearchItem,
  locations: readonly TplLocation[],
  query: string
): boolean {
  const q = searchText(query).trim();
  if (!q) return true;
  const poQuery = stripPoPrefix(q);
  if (poQuery && searchText(item.po).includes(poQuery)) return true;
  if (matchesWordStart(item.supplier, q)) return true;
  const loc = item.locationCode ? locations.find((l) => l.code === item.locationCode) : undefined;
  if (loc && (matchesWordStart(loc.code, q) || matchesWordStart(loc.badge, q) || matchesWordStart(loc.name, q))) return true;
  if (!loc && item.locationCode && matchesWordStart(item.locationCode, q)) return true;
  if (matchesWordStart(item.privateNote, q)) return true;
  return false;
}

/**
 * "PO 945 · Tuffy's · ONT · Tue 12/29" — the results-list row label. The caller supplies the
 * already-formatted day label since this file has no date-formatting helper of its own.
 */
export function searchResultLabel(
  item: { po: string; supplier: string | null | undefined },
  locationBadge: string,
  dayLabel: string
): string {
  return `PO ${item.po} · ${supplierShort(item.supplier)} · ${locationBadge} · ${dayLabel}`;
}

// ----- Feed merge / app-edit hold (TASK.md step 2, spec §6) -------------------------------
//
// The feed (main's arcops-sheet-sync, outside this repo) always creates or keeps Tentative and
// never sets or clears Confirmed — so `type` is never part of a feed patch after the initial
// insert; there's nothing to "hold" there; the hold only matters for arrival date and location.
//
// For those two fields, each stored row keeps a "sheet last seen" shadow column alongside the
// displayed value (arrival_date/sheet_arrival_date, location_code/sheet_location_code — see
// supabase/12_tpl_inbound.sql). An app edit changes only the displayed value, leaving the shadow
// untouched. The next feed run compares its freshly-resolved value against the shadow:
//  - unchanged from the shadow -> the source hasn't moved; the app's edit holds, patch omits it.
//  - changed from the shadow -> the source genuinely moved; the feed overwrites the app's edit
//    and updates the shadow to match, so the hold "releases" exactly when the sheet changes.
//
// `received_manual`/`received_manual_at` (spec §10a) are never part of a feed patch at all —
// TplFeedPatch below has no such fields, so there's nothing for the feed to accidentally clobber;
// a manual Received mark always wins over whatever `received` the feed keeps writing.

export interface StoredTplRow {
  arrivalDate: string | null;
  sheetArrivalDate: string | null;
  locationCode: string | null;
  sheetLocationCode: string | null;
}

export interface FeedTplRow {
  po: string;
  supplier: string;
  arrivalDate: string | null;
  locationCode: string;
  privateNote: string | null;
  cases: number | null;
  lineCount: number | null;
  received: boolean;
  receivedDate: string | null;
}

export interface TplFeedPatch {
  arrivalDate?: string | null;
  sheetArrivalDate?: string | null;
  locationCode?: string;
  sheetLocationCode?: string;
  type?: 'tentative';
  supplier: string;
  privateNote: string | null;
  cases: number | null;
  lineCount: number | null;
  received: boolean;
  receivedDate: string | null;
}

/**
 * Builds the patch the feed should write for one PO. `existing` is the row's current held
 * state, or null for a brand-new PO (insert). Fields the feed always owns outright (supplier,
 * private note, cases, line count, received/receivedDate) are always included — only
 * arrivalDate/locationCode/type go through the hold rule above.
 */
export function mergeFeedRow(existing: StoredTplRow | null, feed: FeedTplRow): TplFeedPatch {
  const always = {
    supplier: feed.supplier,
    privateNote: feed.privateNote,
    cases: feed.cases,
    lineCount: feed.lineCount,
    received: feed.received,
    receivedDate: feed.receivedDate,
  };
  if (!existing) {
    return {
      ...always,
      arrivalDate: feed.arrivalDate,
      sheetArrivalDate: feed.arrivalDate,
      locationCode: feed.locationCode,
      sheetLocationCode: feed.locationCode,
      type: 'tentative',
    };
  }
  const patch: TplFeedPatch = { ...always };
  if (feed.arrivalDate !== existing.sheetArrivalDate) {
    patch.arrivalDate = feed.arrivalDate;
    patch.sheetArrivalDate = feed.arrivalDate;
  }
  if (feed.locationCode !== existing.sheetLocationCode) {
    patch.locationCode = feed.locationCode;
    patch.sheetLocationCode = feed.locationCode;
  }
  // `type` is deliberately absent — the feed never sets or clears Confirmed.
  return patch;
}
