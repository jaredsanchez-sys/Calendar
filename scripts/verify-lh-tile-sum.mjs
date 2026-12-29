// Dev-only Playwright smoke check for the Line Hours work list's drag-select hour tiles + Excel-
// style Sum bar (docs/TASK.md). NOT run in CI, NOT a jsdom replacement — it drives a real browser
// against a local `npm run dev` server for a visual/behavioral sanity check during manual QA.
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network, so this script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &            # start a dev server (uses .env.local's fake Supabase URL)
//   node scripts/verify-lh-tile-sum.mjs
//
// Requires the `playwright-core` devDependency (already in package.json) plus a local Chrome/
// Chromium binary — set PLAYWRIGHT_CHROME_PATH to override the default macOS Google Chrome path.
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'lh-tile-sum');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-12-29T12:00:00.000Z');

// Illy 948/949/952: the exact example from the task spec (L1 3.3 + 5.1 + 3.0 = 11.4h). Illy 948
// also carries L2 hours so one row alone exercises the multi-line breakdown. EA 900 is Done on
// L1, to exercise that a done tile's shown hours still sum like any other tile.
const items = [
  { id: 'illy948', name: 'Illy 948', type: 'Current', date: null, l1: 3.3, l2: 42.1, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 0, po_status: null },
  { id: 'illy949', name: 'Illy 949', type: 'Current', date: null, l1: 5.1, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 1, po_status: null },
  { id: 'illy952', name: 'Illy 952', type: 'Current', date: null, l1: 3.0, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 2, po_status: null },
  { id: 'ea900', name: 'EA 900', type: 'Current', date: null, l1: 6.0, l2: 0, l3: 0, l4: 0, priority: false, done_l1: true, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 3, po_status: null },
];
const people = [{ name: 'Jared', sort_order: 0 }];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function stubSupabase(page, writeLog) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') {
      if (writeLog) {
        let body = null;
        try { body = route.request().postDataJSON(); } catch { body = null; }
        if (Array.isArray(body)) body = body[0];
        writeLog.push({ url, method, body });
      }
      return json(route, {}); // no writes are ever issued to a real database
    }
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
  await page.waitForSelector('tr.lhrow[data-id="illy948"]', { timeout: 10000 });
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name) });
  console.log('saved', name);
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

function tile(page, id, line) {
  return page.locator(`tr.lhrow[data-id="${id}"] td.lhw-h[data-lh-line="${line}"]`);
}

// Clicks land in the td's own top padding strip (above the .lhw-chip box), which is the tile
// "body" that isn't covered by the hours input/Done label — exactly where a real drag starts.
async function dragAcross(page, locators) {
  for (const loc of locators) await loc.scrollIntoViewIfNeeded();
  const first = await locators[0].boundingBox();
  await page.mouse.move(first.x + first.width / 2, first.y + 4);
  await page.mouse.down();
  for (const loc of locators.slice(1)) {
    const b = await loc.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + 4, { steps: 5 });
  }
  await page.mouse.up();
}

async function run() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const writeLog = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const page = await ctx.newPage();
  await stubSupabase(page, writeLog);
  await openLineHours(page);

  // ----- Drag across L1 of 3 rows -> Sum: 11.4 h -----
  await dragAcross(page, [tile(page, 'illy948', 1), tile(page, 'illy949', 1), tile(page, 'illy952', 1)]);
  await page.waitForTimeout(100);
  const sumBarText1 = (await page.locator('#lhSumBar').innerText()).trim();
  console.log(`drag L1 of 3 rows: Sum bar = "${sumBarText1}"`);
  assertTrue(sumBarText1 === 'Sum: 11.4 h', `Sum bar reads exactly the spec example (got "${sumBarText1}")`);
  assertTrue(!/Count|Avg/.test(sumBarText1), `Sum bar has no Count/Avg clutter (got "${sumBarText1}")`);
  const soloColor1 = await page.locator('#lhSumBar .lh-sum-solo').evaluate((el) => el.style.getPropertyValue('--c'));
  assertTrue(soloColor1 === 'var(--lh1)', `single-line Sum is colored in L1's color (got "${soloColor1}")`);
  assertTrue(await tile(page, 'illy948', 1).evaluate((el) => el.classList.contains('lh-tile-sel')), 'illy948 L1 is highlighted');
  assertTrue(await tile(page, 'illy949', 1).evaluate((el) => el.classList.contains('lh-tile-sel')), 'illy949 L1 is highlighted');
  assertTrue(await tile(page, 'illy952', 1).evaluate((el) => el.classList.contains('lh-tile-sel')), 'illy952 L1 is highlighted');
  await shot(page, '01-drag-l1-sum.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  assertTrue(!(await page.locator('#lhSumBar').isVisible()), 'Esc hid the Sum bar');

  // ----- Selection spanning several lines -> breakdown -----
  await dragAcross(page, [tile(page, 'illy948', 1), tile(page, 'illy949', 2)]);
  await page.waitForTimeout(100);
  const sumBarText2 = (await page.locator('#lhSumBar').innerText()).trim();
  console.log(`drag spanning L1-L2 x 2 rows: Sum bar = "${sumBarText2}"`);
  assertTrue(sumBarText2 === 'Sum: 50.5 h · L1 8.4 · L2 42.1', `Sum bar shows the per-line breakdown (got "${sumBarText2}")`);
  const lineColors2 = await page.locator('#lhSumBar .lh-sum-ln').evaluateAll((els) => els.map((el) => el.style.getPropertyValue('--c')));
  assertTrue(JSON.stringify(lineColors2) === JSON.stringify(['var(--lh1)', 'var(--lh2)']), `breakdown spans carry their line's --lhN color (got ${JSON.stringify(lineColors2)})`);
  await shot(page, '02-breakdown.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);

  // ----- Selection including a done tile -----
  await dragAcross(page, [tile(page, 'illy948', 1), tile(page, 'ea900', 1)]);
  await page.waitForTimeout(100);
  const sumBarText3 = (await page.locator('#lhSumBar').innerText()).trim();
  console.log(`drag including a done tile: Sum bar = "${sumBarText3}"`);
  assertTrue(sumBarText3 === 'Sum: 17.4 h', `Sum bar sums the done tile's shown hours like any other (got "${sumBarText3}")`);
  await shot(page, '03-done-tile.png');

  // ----- Dark theme (app is dark-only; colorScheme:'dark' context already applied throughout) -----
  await shot(page, '04-dark-theme.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);

  assertTrue(writeLog.length === 0, `0 writes across the whole drag-select/Sum-bar flow (got ${writeLog.length})`);

  // ----- Drag that starts on the hours number itself, not the tile padding -----
  const numInput = tile(page, 'illy948', 1).locator('[data-lh-hrs]');
  const numBox = await numInput.boundingBox();
  await page.mouse.move(numBox.x + numBox.width / 2, numBox.y + numBox.height / 2);
  await page.mouse.down();
  const target949 = await tile(page, 'illy949', 1).boundingBox();
  await page.mouse.move(target949.x + target949.width / 2, target949.y + 4, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const sumBarText4 = (await page.locator('#lhSumBar').innerText()).trim();
  console.log(`drag starting on the hours number: Sum bar = "${sumBarText4}"`);
  assertTrue(sumBarText4 === 'Sum: 8.4 h', `Sum bar reflects a drag that started on the hours number (got "${sumBarText4}")`);
  assertTrue(writeLog.length === 0, `0 writes for a drag that started on the hours number (got ${writeLog.length})`);
  await shot(page, '05-drag-from-number.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);

  // ----- Done button still works and does not start a selection -----
  writeLog.length = 0;
  await tile(page, 'illy949', 1).locator('.lhw-dbtn').click();
  await page.waitForTimeout(100);
  console.log(`click Done on illy949 L1: writes=${writeLog.length}, checkbox checked=${await tile(page, 'illy949', 1).locator('[data-lh-done]').isChecked()}`);
  assertTrue(!(await page.locator('#lhSumBar').isVisible()), 'clicking Done did not start a tile selection (Sum bar still hidden)');
  assertTrue(writeLog.length === 1, `clicking Done triggered exactly one db write (got ${writeLog.length})`);
  assertTrue(writeLog[0].url.includes('/rest/v1/line_hours_items'), 'the Done write targeted line_hours_items');

  // ----- Typing in an input still works and does not start a selection -----
  const hrsInput = tile(page, 'illy952', 1).locator('[data-lh-hrs]');
  await hrsInput.fill('7.5');
  await hrsInput.dispatchEvent('change');
  await page.waitForTimeout(100);
  console.log(`typed into illy952 L1 hours input: value="${await hrsInput.inputValue()}"`);
  assertTrue((await hrsInput.inputValue()) === '7.5', 'the hours input kept the typed value');
  assertTrue(!(await page.locator('#lhSumBar').isVisible()), 'typing in the hours input did not start a tile selection');

  try { await ctx.close(); } catch (e) { console.log('ctx.close() warning:', e.message); }
  try { await browser.close(); } catch (e) { console.log('browser.close() warning:', e.message); }
}

run().catch((e) => { console.error(e); process.exit(1); });
