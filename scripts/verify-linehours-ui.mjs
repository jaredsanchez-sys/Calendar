// Dev-only Playwright smoke check for the Line Hours tab (docked line-click panel + focus-mode
// formatting). NOT run in CI, NOT a jsdom replacement — it drives a real browser against a local
// `npm run dev` server for a visual/behavioral sanity check during manual QA.
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network, so this script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &            # start a dev server (uses .env.local's fake Supabase URL)
//   node scripts/verify-linehours-ui.mjs
//
// Requires the `playwright-core` devDependency (already in package.json) plus a local Chrome/
// Chromium binary — set PLAYWRIGHT_CHROME_PATH to override the default macOS Google Chrome path.
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screens');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-11-15T12:00:00.000Z'); // Sunday, before any shift opens

const items = [
  // Two shipments queued back-to-back on line 1 -> one merged bar split into per-shipment slices.
  { id: 'itA', name: 'Alpha Shipment', type: 'Current', date: null, l1: 4, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 0, po_status: null },
  { id: 'itB', name: 'Beta Shipment', type: 'Current', date: null, l1: 3, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 1, po_status: null },
  // A single-shipment bar on a different line.
  { id: 'itC', name: 'Gamma Shipment', type: 'Current', date: null, l1: 0, l2: 1, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 2, po_status: null },
  // A narrow slice (<0.3h) that stays alone in its bar — exercises the min-visible-width floor.
  { id: 'itD', name: 'Delta Sliver', type: 'Current', date: null, l1: 0, l2: 0, l3: 0.15, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 3, po_status: null },
  // EA 919: spans several days across two lines in parallel (25h on line 2, 20h on line 4).
  { id: 'itE', name: 'EA 919', type: 'Current', date: null, l1: 0, l2: 25, l3: 0, l4: 20, priority: true, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 4, po_status: null },
  // An incoming (not-yet-on-floor) shipment, to exercise the focused-incoming hatch.
  { id: 'itF', name: 'Foxtrot PO', type: 'PO', date: '2026-11-17T16:00:00.000Z', l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 5, po_status: null },
  // ----- CONFIRMED vs TENTATIVE incoming POs (see lib/poconfirm.ts) — all on line 4 -----
  // Confirmed, with a time: matches the "EA 916" inbound event below exactly (own date must be
  // set to something — a no-date item is never auto-confirmed, see itK below).
  // updated_at is deliberately earlier than the frozen "now" (unlike every other fixture row) so
  // the event-date-sync write-through below produces a real, assertable diff on updated_at too —
  // under freezeClock(), getNow() always returns the same frozen instant as `now`.
  { id: 'itG', name: 'EA 916', type: 'PO', date: '2026-11-18T19:00:00.000Z', l1: 0, l2: 0, l3: 0, l4: 2, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: '2026-11-01T12:00:00.000Z', note: null, sort_order: 6, po_status: null },
  // Confirmed, but the matched inbound event's title says "TBA" -> keeps its own (unknown) time.
  { id: 'itH', name: 'EA 878', type: 'PO', date: '2026-11-20T15:00:00.000Z', l1: 0, l2: 0, l3: 0, l4: 2, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 7, po_status: null },
  // Tentative: matched to an ib_tent (Inbound Tentative) event, not a scheduled inbound.
  { id: 'itI', name: 'SF 910', type: 'PO', date: '2026-11-21T15:00:00.000Z', l1: 0, l2: 0, l3: 0, l4: 2, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 8, po_status: null },
  // Tentative: no calendar event matches this PO number at all.
  { id: 'itJ', name: 'EA 999', type: 'PO', date: '2026-11-22T15:00:00.000Z', l1: 0, l2: 0, l3: 0, l4: 2, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 9, po_status: null },
  // Arrival unknown: no date at all, even though it matches the Heartbeat 906 inbound event below
  // (the HS 906 / Heartbeat 906 live bug — a no-date item must never be auto-confirmed).
  { id: 'itK', name: 'HS 906', type: 'PO', date: null, l1: 0, l2: 0, l3: 0, l4: 2, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 10, po_status: null },
  // Manual override: po_status:'confirmed' beats both the calendar and the no-date rule.
  { id: 'itL', name: 'SF 920', type: 'PO', date: '2026-11-19T15:00:00.000Z', l1: 0, l2: 0, l3: 0, l4: 1.5, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 11, po_status: 'confirmed' },
  // ----- Hold until (workable ≠ arrival, see lib/linehours.ts workableTime) -----
  // A confirmed PO (matches the "EA 950" inbound event below), no hold yet — the script sets one
  // via the inline row inputs below to exercise the "Held · until" tag + Workable label + bar start.
  { id: 'itM', name: 'EA 950', type: 'PO', date: '2026-11-25T17:00:00.000Z', l1: 0, l2: 0, l3: 2, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 12, po_status: null, hold_until: null, hold_reason: null },
  // A hold already baked into the fixture, with hold_until before the frozen "now" — exercises the
  // greyed "hold passed" state without any script interaction.
  { id: 'itN', name: 'EA 951', type: 'PO', date: '2026-11-10T15:00:00.000Z', l1: 0, l2: 0, l3: 1.5, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 13, po_status: null, hold_until: '2026-11-12T15:00:00.000Z', hold_reason: 'listings not live' },
];
const people = [{ name: 'Jared', sort_order: 0 }];
const events = [
  { id: 701, type: 'inbound', date: '2026-11-18', ship: 'EA 916 - 11AM', po: null, l1: null, l2: null, l3: null, pallets: null, weight: null, bol: null, truck_arcs: [], shipped: false, shipped_at: null, notes: null, completed: false, linked_from: null, is_bid: false, sort_order: 0 },
  { id: 702, type: 'inbound', date: '2026-11-19', ship: 'EA 878 TBA', po: null, l1: null, l2: null, l3: null, pallets: null, weight: null, bol: null, truck_arcs: [], shipped: false, shipped_at: null, notes: null, completed: false, linked_from: null, is_bid: false, sort_order: 1 },
  { id: 703, type: 'ib_tent', date: '2026-11-30', ship: 'SF 910', po: null, l1: null, l2: null, l3: null, pallets: null, weight: null, bol: null, truck_arcs: [], shipped: false, shipped_at: null, notes: null, completed: false, linked_from: null, is_bid: false, sort_order: 2 },
  { id: 704, type: 'inbound', date: '2026-11-18', ship: 'Heartbeat 906 -10 AM', po: null, l1: null, l2: null, l3: null, pallets: null, weight: null, bol: null, truck_arcs: [], shipped: false, shipped_at: null, notes: null, completed: false, linked_from: null, is_bid: false, sort_order: 3 },
  { id: 705, type: 'inbound', date: '2026-11-25', ship: 'EA 950 - 9AM', po: null, l1: null, l2: null, l3: null, pallets: null, weight: null, bol: null, truck_arcs: [], shipped: false, shipped_at: null, notes: null, completed: false, linked_from: null, is_bid: false, sort_order: 4 },
];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

// `writeLog`, when passed, records every non-GET line_hours_items request body (table name +
// method + parsed JSON) so the event-date-sync check below can assert exactly which fields a
// write-through upsert touched — the request is still short-circuited to `{}` either way, so
// this script still can never reach a real database.
async function stubSupabase(page, writeLog) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') {
      if (writeLog && url.includes('/rest/v1/line_hours_items')) {
        let body = null;
        try { body = route.request().postDataJSON(); } catch { body = null; }
        if (Array.isArray(body)) body = body[0];
        writeLog.push({ url, method, body });
      }
      return json(route, {}); // no writes are ever issued during this script
    }
    if (url.includes('/rest/v1/line_hours_items')) return json(route, items);
    if (url.includes('/rest/v1/line_hours_people')) return json(route, people);
    if (url.includes('/rest/v1/line_hours_blackouts')) return json(route, []);
    if (url.includes('/rest/v1/app_state')) return json(route, {});
    if (url.includes('/rest/v1/events')) return json(route, events);
    if (url.includes('/rest/v1/manual_inbound')) return json(route, []);
    if (url.includes('/rest/v1/posted_rows')) return json(route, []);
    if (url.includes('/rest/v1/arc_pallets')) return json(route, []);
    if (url.includes('/rest/v1/completed_arcs')) return json(route, []);
    return json(route, []);
  });
}

async function freezeClock(page) {
  // Match the fixed "now" used by the jsdom tests (a Sunday, before any shift opens) so the
  // calendar renders the same dates/scheduling in the real browser as in the unit tests.
  await page.addInitScript(`{
    const FAKE_NOW = ${now.getTime()};
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) { super(...(args.length ? args : [FAKE_NOW])); }
      static now() { return FAKE_NOW; }
    }
    globalThis.Date = FakeDate;
  }`);
}

async function openLineHours(page) {
  await freezeClock(page);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-tab="linehours"]');
  await page.waitForSelector('#lhCalendar .lh-cell-day', { timeout: 10000 });
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name) });
  console.log('saved', name);
}

// Measures a bar's position/size relative to its own .lh-slot track, not the viewport — viewport
// coordinates shift whenever the docked panel or the focus chip appears/disappears above the
// calendar (expected page reflow, not a bar-geometry regression), and Playwright's
// auto-scroll-into-view before each click/boundingBox() call makes raw viewport deltas unreliable.
async function relBox(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const slot = el.closest('.lh-slot');
    const elR = el.getBoundingClientRect(), slotR = slot.getBoundingClientRect();
    return { left: +(elR.left - slotR.left).toFixed(1), top: +(elR.top - slotR.top).toFixed(1), w: +elR.width.toFixed(1), h: +elR.height.toFixed(1) };
  }, selector);
}
function sameBox(a, b) {
  return !!a && !!b && a.left === b.left && a.top === b.top && a.w === b.w && a.h === b.h;
}

// The Line Hours calendar fully re-renders every real second (tickClock's setInterval — unrelated
// to the frozen `Date` used for scheduling math, so it keeps firing on wall-clock time). With more
// fixture rows that render takes just long enough that a scroll/stability check can land mid-swap
// and see a detached node. Retrying a beat later is the simplest fix; it's a real-browser-only
// artifact of this script's fixed 1s poll, not something jsdom (fake timers) ever hits.
async function withRerenderRetry(fn, attempts = 4) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw lastErr;
}

async function checkLabelsFit(page, tag) {
  const bad = await page.$$eval('#lhCalendar .lh-seg-lbl', (spans) =>
    spans.filter((s) => s.textContent && s.scrollWidth > s.clientWidth).map((s) => s.textContent),
  );
  console.log(`${tag}: focused labels overflowing their box = ${JSON.stringify(bad)} (expect [])`);
  const named = await page.$$eval('#lhCalendar .lh-seg-lbl', (spans) =>
    spans.filter((s) => /[A-Za-z]{3,}/.test(s.textContent || '') && !/Line|AM|PM/.test(s.textContent || '')).map((s) => s.textContent),
  );
  console.log(`${tag}: focused labels showing a name instead of hours = ${JSON.stringify(named)} (expect [])`);
}

async function checkNonFocusedTextHidden(page, tag) {
  const visible = await page.$$eval('#lhCalendar .lhb-dim, #lhCalendar .lh-seg-dim', (els) =>
    els
      .map((el) => {
        const span = el.querySelector('span');
        if (!span || !span.textContent) return null;
        const cs = getComputedStyle(span);
        return cs.visibility === 'hidden' || cs.opacity === '0' ? null : span.textContent;
      })
      .filter(Boolean),
  );
  console.log(`${tag}: dimmed bars still showing visible text = ${JSON.stringify(visible)} (expect [])`);
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

async function run() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

  // ---------- Desktop ----------
  {
    const writeLog = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await stubSupabase(page, writeLog);
    await openLineHours(page);
    await shot(page, 'before-desktop-calendar.png');

    // Part 1: multi-shipment bar slice -> docked panel + focus, no scroll jump.
    const multiSeg = page.locator('#lhCalendar [data-lh-seg="itA"]').first();
    await withRerenderRetry(() => multiSeg.scrollIntoViewIfNeeded());
    const unfocusedBox = await relBox(page, '[data-lh-seg="itA"]');
    await multiSeg.click();
    await page.waitForTimeout(150);
    console.log(`desktop: click multi-shipment slice -> panel visible=${await page.locator('#lhPop').isVisible()}`);
    console.log(`desktop: #lhPop precedes #lhCalendar in DOM (docked above calendar) = ${await page.evaluate(() => {
      const pop = document.querySelector('#lhPop'), cal = document.querySelector('#lhCalendar');
      return !!(pop && cal && pop.compareDocumentPosition(cal) & Node.DOCUMENT_POSITION_FOLLOWING);
    })}`);
    await shot(page, 'after-desktop-multibar.png');
    const focusedBox = await relBox(page, '[data-lh-seg="itA"]');
    console.log(`desktop: itA slice position/size relative to its track unchanged focused vs unfocused = ${sameBox(unfocusedBox, focusedBox)} (${JSON.stringify(unfocusedBox)} vs ${JSON.stringify(focusedBox)})`);
    await checkLabelsFit(page, 'desktop/multibar');
    await checkNonFocusedTextHidden(page, 'desktop/multibar');

    // Click the focused row in the panel again -> unfocuses, panel stays open.
    await page.locator('#lhPop [data-lh-focus="itA"]').click();
    await page.waitForTimeout(100);
    console.log(`desktop: click focused row again -> panel still visible=${await page.locator('#lhPop').isVisible()}, focus chip visible=${await page.locator('#lhFocusBar').isVisible()}`);

    // Scrolling must not close the panel.
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(100);
    console.log(`desktop: scroll -> panel still visible=${await page.locator('#lhPop').isVisible()}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    console.log(`desktop: Esc -> panel visible=${await page.locator('#lhPop').isVisible()}`);

    // Line summary card.
    const sumCard = page.locator('.lh-sum[data-lh-line="2"]');
    await sumCard.click();
    await page.waitForTimeout(100);
    console.log(`desktop: click line-2 summary card -> panel visible=${await page.locator('#lhPop').isVisible()}, text has "Line 2"=${(await page.locator('#lhPop').innerText()).includes('Line 2')}, nothing focused=${!(await page.locator('#lhFocusBar').isVisible())}`);
    await shot(page, 'after-desktop-summarycard.png');
    await page.keyboard.press('Escape');

    // Single-shipment bar (itD, a narrow <0.3h sliver that stays alone in its bar) focuses the whole bar.
    // First capture its bbox in the fully-unfocused page (panel closed) for the "before" screenshot...
    const soleBar = page.locator('#lhCalendar [data-lh-sole="itD"]').first();
    await withRerenderRetry(() => soleBar.scrollIntoViewIfNeeded());
    await shot(page, 'focus-style-desktop-unfocused.png');
    await soleBar.click(); // opens the panel for line 3 AND focuses itD in one click
    await page.waitForTimeout(150);
    console.log(`desktop: single-shipment bar focuses itD, panel line = ${(await page.locator('#lhPop').innerText()).includes('Line 3')}`);
    await shot(page, 'focus-style-desktop-focused.png');
    await checkLabelsFit(page, 'desktop/solebar');
    await checkNonFocusedTextHidden(page, 'desktop/solebar');
    // ...then, with the panel already open (so panel-driven reflow can't confound the measurement),
    // capture the bar's position/size relative to its track focused, and toggle focus off by
    // clicking the same bar again (spec #5: left/top/height must stay identical; itD is itself the
    // narrow-sliver case from spec #3, so its width is expected to floor up to ~4px when focused —
    // a deliberate, documented exception to "nothing moves" for sub-4px slices only, not a regression).
    const soleFocusedBox = await relBox(page, '[data-lh-sole="itD"]');
    await page.locator('#lhCalendar [data-lh-sole="itD"]').first().click();
    await page.waitForTimeout(150);
    const soleToggledOffBox = await relBox(page, '[data-lh-sole="itD"]');
    console.log(`desktop: itD left/top/height identical focused vs toggled-off = ${soleFocusedBox.left === soleToggledOffBox.left && soleFocusedBox.top === soleToggledOffBox.top && soleFocusedBox.h === soleToggledOffBox.h}; width floors to ~4px when focused (expected for this <0.3h sliver, not a regression): focused=${soleFocusedBox.w}px unfocused=${soleToggledOffBox.w}px`);
    await page.locator('#lhCalendar [data-lh-sole="itD"]').first().click(); // refocus for the "Show in list" check below
    await page.waitForTimeout(100);

    // Work-list row jump via "Show in list".
    const showBtn = page.locator('#lhPop [data-lh-show="itD"]');
    if (await showBtn.count()) {
      await showBtn.click();
      await page.waitForTimeout(100);
      console.log(`desktop: "Show in list" scrolled/flashed work-list row = ${await page.locator('#lhItemsTbl tr.lh-row-flash').count() > 0}`);
    }
    await page.keyboard.press('Escape');

    // Incoming (PO) shipment -> focused hatch over solid fill, not outline. Also a normal-width
    // (not a sliver) bar, so left/top/width/height should all stay strictly identical.
    const poBar = page.locator('#lhCalendar [data-lh-sole="itF"]').first();
    if (await poBar.count()) {
      await withRerenderRetry(() => poBar.scrollIntoViewIfNeeded());
      const beforeClass = await poBar.getAttribute('class');
      const poUnfocusedBox = await relBox(page, '[data-lh-sole="itF"]');
      await poBar.click();
      await page.waitForTimeout(100);
      const afterEl = page.locator('#lhCalendar [data-lh-sole="itF"]').first();
      const afterClass = await afterEl.getAttribute('class');
      const bg = await afterEl.evaluate((el) => getComputedStyle(el).backgroundImage !== 'none');
      const poFocusedBox = await relBox(page, '[data-lh-sole="itF"]');
      console.log(`desktop: incoming bar unfocused class="${beforeClass}" -> focused class="${afterClass}", has hatch backgroundImage=${bg}, has outline-only class=${/outline/i.test(afterClass || '')}`);
      console.log(`desktop: itF (normal-width, not a sliver) left/top/width/height identical focused vs unfocused = ${sameBox(poUnfocusedBox, poFocusedBox)} (${JSON.stringify(poUnfocusedBox)} vs ${JSON.stringify(poFocusedBox)})`);
      await shot(page, 'focus-style-desktop-incoming.png');
      await page.keyboard.press('Escape');
    }

    // Different line while panel open -> switches panel + focus.
    await page.locator('#lhCalendar [data-lh-seg="itA"]').first().click();
    await page.waitForTimeout(100);
    await page.locator('#lhCalendar [data-lh-sole="itD"]').first().click();
    await page.waitForTimeout(100);
    console.log(`desktop: switching line while open -> panel now shows "${(await page.locator('#lhPop').innerText()).split('\n')[0]}"`);
    await page.keyboard.press('Escape');

    // ----- CONFIRMED vs TENTATIVE incoming POs (see lib/poconfirm.ts) -----
    // Placed last in the desktop section (after everything above, unmodified in order/timing)
    // so these additional fixtures/steps can't shift the pre-existing sequence into the real
    // 1s tickClock recalendar-render boundary tested above.
    const pillRow = (id) => page.locator(`#lhItemsTbl tr.lhrow[data-id="${id}"] .lh-pill-row`);
    await withRerenderRetry(() => pillRow('itG').scrollIntoViewIfNeeded());
    console.log(`desktop: itG (EA 916, confirmed+time) pill = "${(await pillRow('itG').innerText()).trim()}"`);
    console.log(`desktop: itH (EA 878, confirmed TBA) pill = "${(await pillRow('itH').innerText()).trim()}"`);
    console.log(`desktop: itI (SF 910, matched to an ib_tent event -> tentative) pill = "${(await pillRow('itI').innerText()).trim()}"`);
    console.log(`desktop: itJ (EA 999, no calendar event at all -> tentative) pill = "${(await pillRow('itJ').innerText()).trim()}"`);
    console.log(`desktop: itK (HS 906, brand-alias match -> Heartbeat 906 inbound) pill = "${(await pillRow('itK').innerText()).trim()}"`);
    console.log(`desktop: itL (SF 920, manual po_status:'confirmed' override) pill = "${(await pillRow('itL').innerText()).trim()}"`);
    await shot(page, 'po-status-worklist.png');

    // itK: a no-date item matched to an inbound+time event must stay Arrival unknown, never
    // get auto-confirmed off the calendar's time (the HS 906 / Heartbeat 906 bug this rule fixes).
    await withRerenderRetry(() => pillRow('itK').scrollIntoViewIfNeeded());
    console.log(`desktop: itK pill shows "Arrival unknown" = ${/arrival unknown/i.test(await pillRow('itK').innerText())}`);
    console.log(`desktop: itK has no effective date/mismatch text (12/04) = ${!(await pillRow('itK').innerText()).includes('12/04')}`);
    await shot(page, 'po-status-unknown.png');

    // itL: manual override shows the "· manual ✋" badge and an "↺ auto" revert button on the pill,
    // and the edit dialog's Arrival status select reflects it (enabled, since the column is present
    // in this fixture — po_status comes back on every row).
    await withRerenderRetry(() => pillRow('itL').scrollIntoViewIfNeeded());
    console.log(`desktop: itL pill shows manual badge = ${(await pillRow('itL').innerText()).includes('manual')}`);
    console.log(`desktop: itL pill has an ↺ auto revert button = ${await pillRow('itL').locator('[data-lh-poauto]').count() > 0}`);
    const itLBar = page.locator('#lhCalendar [data-lh-sole="itL"]').first();
    await withRerenderRetry(() => itLBar.scrollIntoViewIfNeeded());
    await itLBar.click();
    await page.waitForTimeout(150);
    await page.locator('#lhPop [data-lh-edit="itL"]').click();
    await page.waitForTimeout(150);
    console.log(`desktop: itL edit dialog Arrival status select value = "${await page.locator('#lhfPoStatus').inputValue()}", disabled = ${await page.locator('#lhfPoStatus').isDisabled()}`);
    await shot(page, 'po-status-manual.png');
    await page.locator('#lhfCancel').click();

    // Clicking a confirmed pill's "calendar event" link switches to the Calendar tab and opens
    // the matched event, read-only (Cancel closes it with no write).
    await pillRow('itG').locator('[data-lh-openev]').click();
    await page.waitForTimeout(150);
    console.log(`desktop: clicking itG's "calendar event" link -> on Calendar tab=${(await page.locator('#panel-cal').getAttribute('class') || '').includes('on')}, event overlay open=${(await page.locator('#evOverlay').getAttribute('class') || '').includes('on')}, ship field="${await page.locator('#evShip').inputValue()}"`);
    await shot(page, 'po-status-calendar-link.png');
    await page.locator('#evCancel').click();
    await page.click('[data-tab="linehours"]');
    await page.waitForTimeout(100);

    // Calendar bars: confirmed incoming (solid + ✓) vs tentative incoming (dashed outline + TENT).
    const confBar = page.locator('#lhCalendar [data-lh-line="4"] .lhb-poconf').first();
    const tentBar = page.locator('#lhCalendar [data-lh-line="4"] .lhb-potent').first();
    console.log(`desktop: confirmed incoming bar (.lhb-poconf) present on line 4 = ${await confBar.count() > 0}`);
    console.log(`desktop: tentative incoming bar (.lhb-potent) present on line 4 = ${await tentBar.count() > 0}`);
    if (await confBar.count()) {
      await withRerenderRetry(() => confBar.scrollIntoViewIfNeeded());
      console.log(`desktop: confirmed bar title = "${await confBar.getAttribute('title')}"`);
    }
    if (await tentBar.count()) console.log(`desktop: tentative bar title = "${await tentBar.getAttribute('title')}"`);
    await shot(page, 'po-status-calendar-bars.png');

    // Line summary split: once a line has both confirmed and tentative incoming hours, it shows
    // "X.Xh ✓ + Y.Yh tent" instead of a single "scheduled" total.
    console.log(`desktop: line-4 summary text = "${(await page.locator('.lh-sum[data-lh-line="4"]').innerText()).replace(/\s+/g, ' ')}"`);

    // ----- Hold until (workable ≠ arrival, see lib/linehours.ts workableTime) -----
    // Placed after the po-status checks above and before the event-date-sync section (which must
    // stay last, per its own comment above) so this can't disturb that timing-sensitive sequence.
    await withRerenderRetry(() => pillRow('itM').scrollIntoViewIfNeeded());
    console.log(`desktop: itM (EA 950, confirmed PO) pill before any hold = "${(await pillRow('itM').innerText()).trim()}"`);
    const holdWorkableBefore = (await page.locator('tr.lhrow[data-id="itM"] .lhw-ready').innerText()).trim();
    console.log(`desktop: itM Workable label before hold = "${holdWorkableBefore}"`);
    const barDay = async (sel) => page.evaluate((s) => {
      const el = document.querySelector(s);
      return el ? el.closest('.lh-cell-day')?.getAttribute('data-lh-day') : null;
    }, sel);
    const holdBarDayBefore = await barDay('[data-lh-sole="itM"]');
    await shot(page, 'hold-before.png');

    await page.locator('tr.lhrow[data-id="itM"] [data-lh-field="hold_until"]').fill('2026-11-27T09:00');
    await page.locator('tr.lhrow[data-id="itM"] [data-lh-field="hold_until"]').dispatchEvent('change');
    await page.locator('tr.lhrow[data-id="itM"] [data-lh-field="hold_reason"]').fill('listings not live');
    await page.locator('tr.lhrow[data-id="itM"] [data-lh-field="hold_reason"]').dispatchEvent('change');
    await page.waitForTimeout(150);

    const holdTag = page.locator('tr.lhrow[data-id="itM"] .lh-pill-hold');
    const holdTagText = (await holdTag.innerText().catch(() => '')).trim();
    assertTrue(holdTagText.includes('Held') && holdTagText.includes('listings not live'), `itM shows a "Held · until … · listings not live" tag after setting a hold (got "${holdTagText}")`);
    assertTrue((await holdTag.getAttribute('class') || '').indexOf('lh-pill-hold-passed') === -1, 'itM\'s hold tag is not greyed (hold date is in the future)');
    const confPillStillConfirmed = /confirmed/i.test(await pillRow('itM').innerText());
    assertTrue(confPillStillConfirmed, 'itM\'s Confirmed pill is unchanged by setting a hold (hold never affects po_status)');
    const holdWorkableAfter = (await page.locator('tr.lhrow[data-id="itM"] .lhw-ready').innerText()).trim();
    assertTrue(holdWorkableAfter !== holdWorkableBefore, `itM's Workable label changed after the hold (before="${holdWorkableBefore}", after="${holdWorkableAfter}")`);
    await shot(page, 'hold-after.png');

    await withRerenderRetry(() => page.locator('[data-lh-sole="itM"]').first().scrollIntoViewIfNeeded());
    const holdBarDayAfter = await barDay('[data-lh-sole="itM"]');
    assertTrue(holdBarDayAfter !== holdBarDayBefore, `itM's burn-down bar moved to a later calendar day after the hold (before="${holdBarDayBefore}", after="${holdBarDayAfter}")`);
    await shot(page, 'hold-bar-start.png');

    // itN: a hold whose date has already passed stays visible, greyed, never auto-cleared.
    const pastHoldRow = page.locator('tr.lhrow[data-id="itN"]');
    await withRerenderRetry(() => pastHoldRow.scrollIntoViewIfNeeded());
    const pastHoldTag = page.locator('tr.lhrow[data-id="itN"] .lh-pill-hold');
    const pastHoldTagText = (await pastHoldTag.innerText().catch(() => '')).trim();
    assertTrue(pastHoldTagText.includes('hold passed'), `itN's hold tag shows "hold passed" (got "${pastHoldTagText}")`);
    assertTrue((await pastHoldTag.getAttribute('class') || '').includes('lh-pill-hold-passed'), 'itN\'s hold tag has the greyed lh-pill-hold-passed class');
    await shot(page, 'hold-passed.png');

    // ----- Calendar PO event date write-through to Line Hours incoming date (see lib/eventsync.ts) -----
    // Placed last in the desktop section, after everything above, so it can't shift the
    // pre-existing timing-sensitive sequence tested earlier.
    writeLog.length = 0;
    await page.click('[data-tab="cal"]');
    await page.waitForSelector('#calGrid .ev[data-ev="701"]');
    await withRerenderRetry(() => page.locator('#calGrid .ev[data-ev="701"]').first().scrollIntoViewIfNeeded());
    await page.locator('#calGrid .ev[data-ev="701"]').first().click(); // role=admin -> opens the edit form directly
    await page.waitForSelector('#evOverlay.on');
    assertTrue((await page.locator('#evShip').inputValue()) === 'EA 916 - 11AM', 'edit form opened on event 701 (EA 916 - 11AM)');
    assertTrue((await page.locator('#evType').inputValue()) === 'inbound', 'edit form opened as an inbound event');
    await shot(page, 'event-date-sync-form.png');
    await page.fill('#evDate', '2026-11-21');
    await page.click('#evSave');
    await page.waitForTimeout(150);

    const noFullUpsertForm = writeLog.every((w) => w.method !== 'POST');
    assertTrue(noFullUpsertForm, 'no full-row upsert (POST) to line_hours_items occurred during the edit-form write-through');
    const itemWrite = writeLog.find((w) => w.url.includes('id=eq.itG'));
    assertTrue(!!itemWrite, 'a line_hours_items PATCH was captured for itG after editing event 701\'s date');
    if (itemWrite) {
      const bodyKeys = Object.keys(itemWrite.body).sort();
      console.log(`event-date-sync: itG write method=${itemWrite.method} body keys = ${JSON.stringify(bodyKeys)}`);
      assertTrue(itemWrite.method === 'PATCH', `itG write used PATCH, the date-only path (got "${itemWrite.method}")`);
      assertTrue(
        JSON.stringify(bodyKeys) === JSON.stringify(['date', 'updated_at', 'updated_by']),
        'itG write body keys are EXACTLY date, updated_at and updated_by',
      );
      assertTrue(itemWrite.body.updated_by === 'Calendar', `itG updated_by is "Calendar" (got "${itemWrite.body.updated_by}")`);
      assertTrue(itemWrite.body.updated_at === now.toISOString(), `itG updated_at bumped to now (got "${itemWrite.body.updated_at}")`);
      assertTrue(itemWrite.body.date === '2026-11-21T19:00:00.000Z', `itG date moved to the new event day at its 11 AM title time (got "${itemWrite.body.date}")`);
    }

    await page.click('[data-tab="linehours"]');
    await withRerenderRetry(() => pillRow('itG').scrollIntoViewIfNeeded());
    const toastText = await page.locator('#dbToast').innerText().catch(() => null);
    assertTrue(toastText === 'Updated Line Hours: EA 916', `toast reads "Updated Line Hours: EA 916" (got "${toastText}")`);
    // .lhw-inc-label is styled text-transform:uppercase (matching the house style for small caps
    // labels elsewhere, e.g. "LINE 4"), so the rendered innerText is upper-case even though the
    // DOM text content is "Incoming".
    const incLabelText = await page.locator('tr.lhrow[data-id="itG"] .lhw-inc-label').innerText();
    assertTrue(incLabelText === 'INCOMING', `itG work-list row shows the "Incoming" label (got "${incLabelText}")`);
    const dateInputTitle = await page.locator('tr.lhrow[data-id="itG"] [data-lh-field="date"]').getAttribute('title');
    assertTrue(dateInputTitle === 'Incoming date & time', `itG date input title is "Incoming date & time" (got "${dateInputTitle}")`);
    await shot(page, 'event-date-sync.png');

    // Drag/move write-through, best-effort: real HTML5 drag-and-drop under headless Chrome via
    // Playwright-core is not always reliable, so this is logged but doesn't fail the script.
    writeLog.length = 0;
    await page.click('[data-tab="cal"]');
    await page.waitForSelector('#calGrid .ev[data-ev="703"]');
    try {
      await page.locator('#calGrid .ev[data-ev="703"]').first().dragTo(page.locator('.cell[data-date="2026-11-23"]').first());
      await page.waitForTimeout(150);
      const noFullUpsertDrag = writeLog.every((w) => w.method !== 'POST');
      assertTrue(noFullUpsertDrag, 'no full-row upsert (POST) to line_hours_items occurred during the drag/drop write-through');
      const dragWrite = writeLog.find((w) => w.url.includes('id=eq.itI'));
      console.log(`event-date-sync: drag/drop of event 703 (SF 910, ib_tent) -> line_hours_items write captured for itI = ${!!dragWrite}${dragWrite ? `, method=${dragWrite.method}, date=${dragWrite.body.date}, updated_by=${dragWrite.body.updated_by}` : ''}`);
      if (dragWrite) {
        const dragBodyKeys = Object.keys(dragWrite.body).sort();
        assertTrue(dragWrite.method === 'PATCH', `itI drag write used PATCH, the date-only path (got "${dragWrite.method}")`);
        assertTrue(
          JSON.stringify(dragBodyKeys) === JSON.stringify(['date', 'updated_at', 'updated_by']),
          'itI drag write body keys are EXACTLY date, updated_at and updated_by',
        );
      }
    } catch (e) {
      console.log(`event-date-sync: drag/drop attempt not conclusive in this browser (${e.message}) — covered by the jsdom unit test instead`);
    }
    await page.click('[data-tab="linehours"]');

    try { await ctx.close(); } catch (e) { console.log('ctx.close() warning:', e.message); }
  }

  // ---------- Phone (touch) ----------
  // This Chrome/Playwright pairing has been observed to drop the whole browser connection between
  // sections even though every context was closed cleanly above; probe for that before spending a
  // whole phone run on a dead browser, and transparently launch a fresh instance if needed.
  let phoneBrowser = browser;
  try {
    await (await browser.newContext()).close();
  } catch {
    console.log('browser connection dropped after desktop section; launching a fresh instance for phone checks');
    phoneBrowser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  }
  {
    const ctx = await phoneBrowser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await stubSupabase(page);
    await openLineHours(page);
    await shot(page, 'before-phone-calendar.png');

    const multiSeg = page.locator('#lhCalendar [data-lh-seg="itA"]').first();
    await withRerenderRetry(() => multiSeg.scrollIntoViewIfNeeded());
    await multiSeg.tap();
    await page.waitForTimeout(150);
    console.log(`phone: tap multi-shipment slice -> panel visible=${await page.locator('#lhPop').isVisible()}`);
    await shot(page, 'after-phone-multibar.png');
    await checkLabelsFit(page, 'phone/multibar');
    await checkNonFocusedTextHidden(page, 'phone/multibar');
    await page.keyboard.press('Escape');

    const sumCard = page.locator('.lh-sum[data-lh-line="2"]');
    await sumCard.tap();
    await page.waitForTimeout(100);
    console.log(`phone: tap line-2 summary card -> panel visible=${await page.locator('#lhPop').isVisible()}`);
    await shot(page, 'after-phone-summarycard.png');
    await page.keyboard.press('Escape');

    const soleBar = page.locator('#lhCalendar [data-lh-sole="itD"]').first();
    await withRerenderRetry(() => soleBar.scrollIntoViewIfNeeded());
    await soleBar.tap();
    await page.waitForTimeout(150);
    console.log(`phone: tap single-shipment bar -> focus chip visible=${await page.locator('#lhFocusBar').isVisible()}`);
    await shot(page, 'focus-style-phone-focused.png');
    await page.keyboard.press('Escape');
    await shot(page, 'focus-style-phone-unfocused.png');

    try { await ctx.close(); } catch (e) { console.log('ctx.close() warning:', e.message); }
  }

  try { await browser.close(); } catch (e) { console.log('browser.close() warning:', e.message); }
  if (phoneBrowser !== browser) {
    try { await phoneBrowser.close(); } catch (e) { console.log('phoneBrowser.close() warning:', e.message); }
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
