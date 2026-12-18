// Dev-only Playwright smoke check for the Line Hours name-newline fix (see lhCleanName / the
// paste & keydown listeners on #lhItemsTbl, and lhGrowName's min-height fix in app/globals.css —
// all in lib/prototype.ts). NOT run in CI, NOT a jsdom replacement — it drives a real browser
// against a local `npm run dev` server (same pattern as scripts/verify-name-truncation.mjs).
//
// Safety: every Supabase REST call is intercepted by `stubSupabase` and served from the fixed
// in-memory fixtures below. Any non-GET request is short-circuited to `{}` before it reaches the
// network, so this script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &
//   node scripts/verify-name-newlines.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'name-newlines');
fs.mkdirSync(OUT, { recursive: true });

const now = new Date('2026-11-15T12:00:00.000Z'); // Sunday, before any shift opens

const items = [
  { id: 'it1', name: 'EA 757', type: 'PO', date: '2026-11-20T15:00:00.000Z', l1: 4, l2: 2, l3: 0, l4: 0, priority: false, done_l1: false, done_l2: false, done_l3: false, done_l4: false, updated_by: 'Jared', updated_at: now.toISOString(), note: null, sort_order: 0, po_status: null },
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
      if (writeLog && url.includes('/rest/v1/line_hours_items')) {
        let body = null;
        try { body = route.request().postDataJSON(); } catch { body = null; }
        if (Array.isArray(body)) body = body[0];
        writeLog.push({ url, method, body });
      }
      return json(route, {});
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
  await page.waitForSelector('#lhItemsTbl textarea.lhw-name', { timeout: 10000 });
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

// Pastes `text` into `locator` via a real ClipboardEvent (Chromium supports DataTransfer, unlike
// jsdom) so this actually exercises the 'paste' listener, not just .fill()'s input event.
async function pasteInto(page, locator, text) {
  await locator.click();
  const sel = await locator.evaluate((el) => {
    if (!el.id) el.id = `verify-paste-target-${Math.random().toString(36).slice(2)}`;
    return `#${el.id}`;
  });
  await page.evaluate(({ sel, text }) => {
    const el = document.querySelector(sel);
    el.focus();
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
    el.dispatchEvent(ev);
  }, { sel, text });
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const writeLog = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await stubSupabase(page, writeLog);
  await openLineHours(page);

  // ----- 1. paste multi-line text into an existing row's name, check it shows + saves cleaned -----
  const nameEl = page.locator('tr.lhrow[data-id="it1"] textarea.lhw-name');
  await nameEl.fill('');
  await pasteInto(page, nameEl, 'EA 940\nfoo');
  const liveValue = await nameEl.inputValue();
  assertTrue(liveValue === 'EA 940 foo', `paste shows the cleaned value live (no newline): got ${JSON.stringify(liveValue)}`);
  assertTrue(!liveValue.includes('\n') && !liveValue.includes('\r'), 'live value has no \\n/\\r');

  writeLog.length = 0;
  await nameEl.blur();
  await page.waitForTimeout(150);
  assertTrue(writeLog.length === 1, `exactly one write fired for the paste+commit (got ${writeLog.length})`);
  const payloadName = writeLog[0].body && writeLog[0].body.name;
  assertTrue(payloadName === 'EA 940 foo', `write payload name is cleaned: got ${JSON.stringify(payloadName)}`);

  // ----- 2. Shift+Enter commits instead of inserting a newline -----
  await nameEl.fill('EA 111');
  await nameEl.focus();
  await page.keyboard.press('Shift+Enter');
  const afterShiftEnter = await nameEl.inputValue();
  assertTrue(!afterShiftEnter.includes('\n'), `Shift+Enter did not insert a newline: got ${JSON.stringify(afterShiftEnter)}`);
  const isFocused = await nameEl.evaluate((el) => document.activeElement === el);
  assertTrue(!isFocused, 'Shift+Enter blurred (committed) the field, same as Enter');

  // ----- 3. screenshot the gap-above-badges cosmetic fix -----
  await nameEl.fill('EA 757');
  await nameEl.blur();
  await page.waitForTimeout(150);
  const row = page.locator('tr.lhrow[data-id="it1"]');
  await row.scrollIntoViewIfNeeded();
  const gapInfo = await page.evaluate(() => {
    const top = document.querySelector('tr.lhrow .lhw-top');
    const badges = document.querySelector('tr.lhrow .lhw-badges');
    return badges.getBoundingClientRect().top - top.getBoundingClientRect().bottom;
  });
  console.log(`gap above badges: ${gapInfo}px`);
  assertTrue(gapInfo < 10, `gap above badges is small (no phantom extra line): ${gapInfo}px`);
  await row.screenshot({ path: path.join(OUT, 'row-gap-fixed.png') });
  console.log('saved row-gap-fixed.png');

  await ctx.close();
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
