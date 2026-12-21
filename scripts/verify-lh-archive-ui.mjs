// Dev-only Playwright smoke check for the Line Hours Archive (supabase/13_lh_archive.sql +
// lib/db.ts's listLineHoursArchive/restoreLineHoursArchive + the Archive panel in
// lib/prototype.ts). NOT run in CI, NOT a jsdom replacement — drives a real browser against a
// local `next dev` server for a visual/behavioral sanity check during manual QA.
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network (and logged to writeLog), so this script can NEVER write to a real database no matter
// what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &            # start a dev server (uses .env.local's fake Supabase URL)
//   node scripts/verify-lh-archive-ui.mjs
//
// Requires the `playwright-core` devDependency plus a local Chrome install (channel: 'chrome').
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'lh-archive');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-11-15T12:00:00.000Z'); // Sunday, before any shift opens

const items = [
  { id: 'it1', name: 'EA 757', type: 'PO', date: '2026-11-18T15:00:00.000Z', l1: 4, l2: 0, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: 'Pearl (Illy 923)', sort_order: 0, po_status: null },
];
const people = [{ name: 'Jared', sort_order: 0 }];

const archiveRows = [
  {
    archive_id: 1,
    item_id: 'it-old-1',
    name: 'Patrick',
    type: 'PO',
    date: null,
    l1: 0, l2: 2, l3: 0, l4: 0,
    done_l1: false, done_l2: true, done_l3: false, done_l4: false,
    priority: false,
    note: 'POs 941, 942',
    po_status: null,
    row_json: { id: 'it-old-1', name: 'Patrick', type: 'PO', l2: 2, note: 'POs 941, 942', updated_by: 'Jared' },
    pos: ['941', '942'],
    cleared_at: '2026-11-10T18:00:00.000Z',
    cleared_by: 'Jared',
    restored_at: null,
  },
  {
    archive_id: 2,
    item_id: 'it-old-2',
    name: 'Scrape 12.21',
    type: 'Scrape',
    date: null,
    l1: 1, l2: 0, l3: 0, l4: 0,
    done_l1: false, done_l2: false, done_l3: false, done_l4: false,
    priority: false,
    note: null,
    po_status: null,
    row_json: { id: 'it-old-2', name: 'Scrape 12.21', type: 'Scrape', l1: 1, updated_by: 'Allison' },
    pos: [],
    cleared_at: '2026-11-12T18:00:00.000Z',
    cleared_by: 'Allison',
    restored_at: null,
  },
];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

// PostgREST row-level filtering is the one bit of real Supabase behavior this stub can't skip:
// .maybeSingle()/.single() set an Accept header that requires exactly one row back, so a GET with
// an `eq.` filter has to actually be filtered, not just served the whole fixture array.
function applyEqFilters(url, rows) {
  const params = new URL(url).searchParams;
  let out = rows;
  for (const [key, val] of params) {
    if (key === 'select' || key === 'order' || !val.startsWith('eq.')) continue;
    const want = val.slice(3);
    out = out.filter((r) => String(r[key]) === want);
  }
  return out;
}

// Every non-GET call is short-circuited to {} (never reaches a real database) but first logged —
// `writeLog` is how the "0 writes on load / on open" and "exact restore payload" checks below work.
async function stubSupabase(page, writeLog) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') {
      let body = null;
      try { body = route.request().postDataJSON(); } catch { body = null; }
      writeLog.push({ url, method, body });
      if (url.includes('/rest/v1/line_hours_items') && method === 'POST') {
        return json(route, Array.isArray(body) ? body : [body]);
      }
      return json(route, {});
    }
    if (url.includes('/rest/v1/line_hours_items')) return json(route, applyEqFilters(url, items));
    if (url.includes('/rest/v1/line_hours_people')) return json(route, people);
    if (url.includes('/rest/v1/line_hours_blackouts')) return json(route, []);
    if (url.includes('/rest/v1/line_hours_archive')) return json(route, applyEqFilters(url, archiveRows));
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
  await page.waitForSelector('#lhCalendar .lh-cell-day', { timeout: 10000 });
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name) });
  console.log('saved', name);
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const writeLog = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const dialogs = [];
  page.on('dialog', async (d) => {
    dialogs.push({ type: d.type(), message: d.message() });
    await d.accept();
  });

  await stubSupabase(page, writeLog);
  await openLineHours(page);
  await shot(page, '01-worklist.png');

  // ---------- 0 writes on load ----------
  assertTrue(writeLog.length === 0, `no writes happened loading the tab (got ${writeLog.length}: ${JSON.stringify(writeLog)})`);

  // ---------- clear a row: exact confirm text ----------
  dialogs.length = 0;
  await page.click('#lhItemsTbl [data-lh-delete]');
  await page.waitForTimeout(150);
  assertTrue(dialogs.length === 1 && dialogs[0].type === 'confirm', `clearing a row raised a confirm dialog (got ${JSON.stringify(dialogs)})`);
  assertTrue(dialogs[0].message === 'Clear this shipment? It moves to Archive.', `confirm text is exactly "Clear this shipment? It moves to Archive." (got "${dialogs[0].message}")`);
  const deleteWrite = writeLog.find((w) => w.url.includes('/rest/v1/line_hours_items') && w.method === 'DELETE');
  assertTrue(!!deleteWrite, 'a DELETE to line_hours_items was issued after confirming the clear');
  await shot(page, '02-after-clear.png');

  // ---------- open Archive: 0 writes on open, search by PO ----------
  writeLog.length = 0;
  await page.click('#lhArchiveToggle');
  await page.waitForSelector('#lhArchivePanel');
  await page.waitForFunction(() => document.querySelector('#lhArchivePanel').style.display !== 'none');
  await page.waitForTimeout(150);
  assertTrue(writeLog.length === 0, `opening the Archive issued 0 writes (got ${writeLog.length}: ${JSON.stringify(writeLog)})`);
  const archiveText = await page.locator('#lhArchiveTbl').innerText();
  assertTrue(archiveText.includes('Patrick') && archiveText.includes('Scrape 12.21'), 'both archived rows render');
  await shot(page, '03-archive-open.png');

  await page.fill('#lhArchiveSearch', '941');
  await page.waitForTimeout(100);
  const filtered = await page.locator('#lhArchiveTbl').innerText();
  assertTrue(filtered.includes('Patrick') && !filtered.includes('Scrape 12.21'), `searching "941" matches Patrick (POs 941, 942) and excludes Scrape 12.21 (got:\n${filtered})`);
  await shot(page, '04-archive-search-po.png');
  await page.fill('#lhArchiveSearch', '');
  await page.waitForTimeout(100);

  // ---------- Restore: exact write payloads ----------
  writeLog.length = 0;
  await page.click('#lhArchiveTbl [data-lh-archive-restore="1"]');
  await page.waitForTimeout(200);
  const insertWrite = writeLog.find((w) => w.url.includes('/rest/v1/line_hours_items') && w.method === 'POST');
  assertTrue(!!insertWrite, 'restoring issued a POST (insert) to line_hours_items');
  if (insertWrite) {
    console.log(`restore insert body = ${JSON.stringify(insertWrite.body)}`);
    assertTrue(insertWrite.body.id === 'it-old-1', `restored row keeps its original id when free (got "${insertWrite.body.id}")`);
  }
  const markRestoredWrite = writeLog.find((w) => w.url.includes('/rest/v1/line_hours_archive') && w.method === 'PATCH');
  assertTrue(!!markRestoredWrite, 'restoring issued a PATCH to line_hours_archive marking it restored');
  if (markRestoredWrite) {
    assertTrue(Object.keys(markRestoredWrite.body).join(',') === 'restored_at', `archive PATCH body is exactly {restored_at} (got ${JSON.stringify(markRestoredWrite.body)})`);
  }
  const restoredText = await page.locator('#lhArchiveTbl').innerText();
  assertTrue(/restored/.test(restoredText), 'the restored archive row now shows "restored <date>" instead of a Restore button');
  // A shipment name is a <textarea data-lh-field="name">; its value isn't part of innerText (same
  // as an <input>), so read the DOM value directly, same technique as the jsdom test suite.
  const worklistNames = await page.$$eval('#lhItemsTbl [data-lh-field="name"]', (els) => els.map((e) => e.value));
  assertTrue(worklistNames.includes('Patrick'), `the restored shipment now appears in the work list (got ${JSON.stringify(worklistNames)})`);
  await shot(page, '05-after-restore.png');

  try { await ctx.close(); } catch (e) { console.log('ctx.close() warning:', e.message); }
  try { await browser.close(); } catch (e) { console.log('browser.close() warning:', e.message); }
}

run().catch((e) => { console.error(e); process.exit(1); });
