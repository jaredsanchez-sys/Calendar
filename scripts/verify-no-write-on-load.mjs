// Dev-only Playwright probe: confirms a plain page load never writes to Supabase.
// Every non-GET request to the stubbed Supabase REST endpoint is captured with a JS stack
// trace (fetch is wrapped before any app code runs) AND short-circuited to `{}`, so this
// script can NEVER write to a real database no matter what env it's pointed at.
//
// Usage:
//   npm run dev -- -p 3001 &
//   node scripts/verify-no-write-on-load.mjs
import { chromium } from 'playwright-core';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const NOW = new Date('2026-12-11T12:00:00.000Z');
const TODAY = NOW.toISOString().slice(0, 10); // matches iso(bidDay) when bidDay = now

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

function emptyEventRow(overrides) {
  return {
    id: 0, type: 'inbound', date: TODAY, ship: '', po: null, l1: null, l2: null, l3: null,
    pallets: null, weight: null, bol: null, truck_arcs: [], shipped: false, shipped_at: null,
    notes: null, completed: false, linked_from: null, is_bid: false, sort_order: 0,
    ...overrides,
  };
}

// Scenario A: a normal, quiet load — nothing building, nothing at dock. No bid condition, no
// pre-existing marker. The simplest "page load should never write" case.
const SCENARIO_QUIET = {
  name: 'quiet (no bid condition)',
  events: [],
  completedArcs: [],
  arcPallets: [],
};

// Scenario B: dock is over the 60-pallet bid threshold (65 available, nothing building — same
// fixture as bid-marker.test.ts's "65 available, nothing building -> bidDay = today") AND the
// DB already has the correct "Submit Bid Package" marker for today persisted from a prior write.
// This is the regression case: the marker is already in sync, so a page load that merely VIEWS
// this steady state must not re-send it.
const SCENARIO_STEADY_OVER_THRESHOLD = {
  name: 'steady state, over threshold, marker already persisted',
  events: [
    emptyEventRow({ id: -1, type: 'ob_tent', date: TODAY, ship: 'Submit Bid Package', is_bid: true }),
  ],
  completedArcs: [
    { id: 1, ship: 'Alpha', arc: '1', arc_k: 'Alpha|1', completed_at: '2026-12-01T00:00:00.000Z', shipped: false, shipped_at: null, rows_snapshot: null, sort_order: 0 },
    { id: 2, ship: 'Beta', arc: '2', arc_k: 'Beta|2', completed_at: '2026-12-01T00:00:00.000Z', shipped: false, shipped_at: null, rows_snapshot: null, sort_order: 1 },
  ],
  arcPallets: [
    { arc_key: 'Alpha|1', pallets: 35 },
    { arc_key: 'Beta|2', pallets: 30 },
  ],
};

async function stubSupabase(page, scenario) {
  await page.route('https://fake-test-project-nonexistent.supabase.co/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method !== 'GET') return json(route, {}); // never actually reach a real database
    if (url.includes('/rest/v1/line_hours_items')) return json(route, []);
    if (url.includes('/rest/v1/line_hours_people')) return json(route, []);
    if (url.includes('/rest/v1/line_hours_blackouts')) return json(route, []);
    if (url.includes('/rest/v1/app_state')) return json(route, {});
    if (url.includes('/rest/v1/events')) return json(route, scenario.events);
    if (url.includes('/rest/v1/manual_inbound')) return json(route, []);
    if (url.includes('/rest/v1/posted_rows')) return json(route, []);
    if (url.includes('/rest/v1/arc_pallets')) return json(route, scenario.arcPallets);
    if (url.includes('/rest/v1/completed_arcs')) return json(route, scenario.completedArcs);
    return json(route, []);
  });
}

// Wrap fetch BEFORE any app JS runs, so every call (including ones made during the Next.js
// hydration/boot sequence) is captured with the stack trace that triggered it. Also freezes
// Date so the bid-day math is deterministic across runs.
async function installPageHooks(page) {
  await page.addInitScript(`{
    window.__writeLog = [];
    const realFetch = window.fetch;
    window.fetch = function (...args) {
      try {
        const req = args[0];
        const url = typeof req === 'string' ? req : req && req.url;
        const method = (args[1] && args[1].method) || (req && req.method) || 'GET';
        if (typeof url === 'string' && url.includes('fake-test-project-nonexistent.supabase.co') && method !== 'GET') {
          window.__writeLog.push({ url, method, stack: new Error('write-on-load capture').stack });
        }
      } catch (e) {}
      return realFetch.apply(this, args);
    };
    const FAKE_NOW = ${NOW.getTime()};
    const RealDate = Date;
    class FakeDate extends RealDate {
      constructor(...args) { super(...(args.length ? args : [FAKE_NOW])); }
      static now() { return FAKE_NOW; }
    }
    globalThis.Date = FakeDate;
  }`);
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

async function runScenario(scenario) {
  // A fresh browser instance per scenario — this Chrome/Playwright pairing has been observed to
  // drop the whole browser connection between contexts (see scripts/verify-linehours-ui.mjs).
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await installPageHooks(page);
  await stubSupabase(page, scenario);

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const writeLog = await page.evaluate(() => window.__writeLog);
  console.log(`\n[${scenario.name}] captured ${writeLog.length} non-GET request(s) to Supabase during page load`);
  for (const w of writeLog) {
    console.log(`\n--- ${w.method} ${w.url}\n${w.stack}`);
  }
  assertTrue(writeLog.length === 0, `[${scenario.name}] zero non-GET requests to Supabase fire on a normal page load`);

  await ctx.close();
  await browser.close();
}

async function run() {
  await runScenario(SCENARIO_QUIET);
  await runScenario(SCENARIO_STEADY_OVER_THRESHOLD);
}

run().catch((e) => { console.error(e); process.exit(1); });
