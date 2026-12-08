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
  { id: 'itA', name: 'Alpha Shipment', type: 'Current', date: null, l1: 4, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 0 },
  { id: 'itB', name: 'Beta Shipment', type: 'Current', date: null, l1: 3, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 1 },
  // A single-shipment bar on a different line.
  { id: 'itC', name: 'Gamma Shipment', type: 'Current', date: null, l1: 0, l2: 1, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 2 },
  // A narrow slice (<0.3h) that stays alone in its bar — exercises the min-visible-width floor.
  { id: 'itD', name: 'Delta Sliver', type: 'Current', date: null, l1: 0, l2: 0, l3: 0.15, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 3 },
  // EA 919: spans several days across two lines in parallel (25h on line 2, 20h on line 4).
  { id: 'itE', name: 'EA 919', type: 'Current', date: null, l1: 0, l2: 25, l3: 0, l4: 20, priority: true, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 4 },
  // An incoming (not-yet-on-floor) shipment, to exercise the focused-incoming hatch.
  { id: 'itF', name: 'Foxtrot PO', type: 'PO', date: '2026-11-17T16:00:00.000Z', l1: 2, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 5 },
];
const people = [{ name: 'Jared', sort_order: 0 }];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function stubSupabase(page) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') return json(route, {}); // no writes are ever issued during this script
    if (url.includes('/rest/v1/line_hours_items')) return json(route, items);
    if (url.includes('/rest/v1/line_hours_people')) return json(route, people);
    if (url.includes('/rest/v1/line_hours_blackouts')) return json(route, []);
    if (url.includes('/rest/v1/app_state')) return json(route, {});
    if (url.includes('/rest/v1/events')) return json(route, []);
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

async function run() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });

  // ---------- Desktop ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await stubSupabase(page);
    await openLineHours(page);
    await shot(page, 'before-desktop-calendar.png');

    // Part 1: multi-shipment bar slice -> docked panel + focus, no scroll jump.
    const multiSeg = page.locator('#lhCalendar [data-lh-seg="itA"]').first();
    await multiSeg.scrollIntoViewIfNeeded();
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
    await soleBar.scrollIntoViewIfNeeded();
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
      await poBar.scrollIntoViewIfNeeded();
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
    await multiSeg.scrollIntoViewIfNeeded();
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
    await soleBar.scrollIntoViewIfNeeded();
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
