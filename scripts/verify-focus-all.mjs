// Live-data Playwright check for the Line Hours focus-sliver fix (see TASK.md's focus-overlap
// addendum). Unlike every other verify-*.mjs script, this one does NOT stub Supabase — it points
// a local dev server at the REAL warehouse database (via .env.local's anon key) and reads live
// production rows, because the bug it's checking for only showed up on real data (Scrape 12.21's
// 0.1h slivers, HS 906 / SF 910 / Illy 917 / Oversize 12.31 having no board segments).
//
// Safety: every request to the real Supabase REST domain (and this app's own /api routes) is
// intercepted. GET requests pass through untouched so the board shows real data; any non-GET
// request is blocked before it reaches the network and recorded as a violation — this script can
// NEVER write to the live database no matter what it clicks.
//
// For each item that `scheduleLane` actually places on the board, this script:
//   1. independently recomputes that item's true segments by importing the real scheduleLane /
//      laParts / poStatus straight from lib/ (same ground truth the app itself uses, not a
//      reimplementation), clipped to each calendar day exactly like lhChipsForDay does,
//   2. clicks the item's ◎ focus button in the work list,
//   3. for every (day, line) it touches, measures the highlighted element's real pixel box and
//      converts it back to warehouse-local minutes, and checks that against truth (1-minute
//      tolerance),
//   4. checks that no two different items' segments overlap in pixels on the same day/line,
//      focused or not.
//
// Usage:
//   set -a; source .env.local; set +a
//   npm run dev -- -p 3001 &
//   node scripts/verify-focus-all.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scheduleLane, laParts, laTime, setBlackouts, dayConfigFor, blackoutsOn, DEFAULT_HORIZON_DAYS } from '../lib/linehours.ts';
import { poStatus } from '../lib/poconfirm.ts';

const BASE = process.env.LH_VERIFY_BASE_URL || 'http://localhost:3001';
const CHROME_PATH = process.env.PLAYWRIGHT_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error('NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY not set — run `set -a; source .env.local; set +a` first (this script reads live data, same credentials the dev server uses)');
}

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots', 'focus-slivers');
fs.mkdirSync(OUT, { recursive: true });

const LH_AX0 = 7 * 60, LH_AX1 = 16 * 60; // shared day axis, must match lib/prototype.ts's lhPct
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MINUTE_TOLERANCE = 1;
const VERIFY_WINDOW_DAYS = DEFAULT_HORIZON_DAYS + 10; // buffer past the scheduling horizon
const MAX_DAYPARTS_PER_SEGMENT = 60; // safety valve against a pathological single huge segment

// Names the task already identified live (2026-12-18) as having hours but no date -> no segment.
const KNOWN_UNSCHEDULED_NAMES = ['HS 906', 'SF 910', 'Illy 917', 'Oversize 12.31'];

async function getLive(table, query = 'select=*') {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
  });
  if (!res.ok) throw new Error(`GET ${table} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

function itemFromRow(r) {
  const item = {
    id: String(r.id), name: r.name ?? '', type: r.type, date: r.date,
    hours: { 1: Number(r.l1 ?? 0), 2: Number(r.l2 ?? 0), 3: Number(r.l3 ?? 0), 4: Number(r.l4 ?? 0) },
    priority: !!r.priority,
    done: { 1: !!r.done_l1, 2: !!r.done_l2, 3: !!r.done_l3, 4: !!r.done_l4 },
    updatedAt: r.updated_at,
    sortOrder: Number(r.sort_order ?? 0),
  };
  if ('po_status' in r) item.po_status = r.po_status ?? null;
  if ('hold_until' in r) item.hold_until = r.hold_until ?? null;
  if ('hold_reason' in r) item.hold_reason = r.hold_reason ?? null;
  return item;
}
function eventFromRow(r) {
  return { type: r.type, date: r.date, ship: r.ship ?? '', po: r.po ?? null };
}
function blackoutFromRow(r) {
  return {
    id: String(r.id), label: r.label ?? '',
    startDate: String(r.start_date).slice(0, 10), endDate: String(r.end_date || r.start_date).slice(0, 10),
    allDay: !!r.all_day, startMin: Number(r.start_min), endMin: Number(r.end_min),
    lines: (r.lines || []).map(Number).filter((n) => n >= 1 && n <= 4),
    receiving: !!r.receiving, production: r.production !== false, inbound: !!r.inbound,
  };
}

// Mirrors lib/prototype.ts's lhChipsForDay/lhDayBounds exactly, including blackouts: a day with
// no dayConfigFor (weekend, or a blackout that eats the whole shift) never gets a bar at all, and
// any blackout *window* within a working day further splits the clipped segment into pieces
// around it (the same offW cut lhChipsForDay applies), so a mid-day closure can't be rendered as
// one continuous bar spanning the closure.
function dayPartsForSegment(seg, line, windowEnd) {
  const parts = [];
  let p = laParts(seg.start);
  let { year, month, day } = p;
  for (let guard = 0; guard < 400 && parts.length < MAX_DAYPARTS_PER_SEGMENT; guard++) {
    const civilMidnightUTC = Date.UTC(year, month - 1, day);
    const weekday = new Date(civilMidnightUTC).getUTCDay();
    const dayStartProbe = laTime(year, month, day, 0, 0);
    if (dayStartProbe.getTime() > seg.end.getTime() || dayStartProbe.getTime() > windowEnd.getTime()) break;
    const cfg = dayConfigFor({ year, month, day, weekday }, line);
    if (cfg) {
      const dayStart = laTime(year, month, day, Math.floor(cfg.start / 60), cfg.start % 60);
      const dayEnd = laTime(year, month, day, Math.floor(cfg.end / 60), cfg.end % 60);
      const s0 = Math.max(seg.start.getTime(), dayStart.getTime());
      const e0 = Math.min(seg.end.getTime(), dayEnd.getTime());
      if (e0 > s0) {
        let pieces = [[s0, e0]];
        const offW = blackoutsOn({ year, month, day }, line).map((b) =>
          b.allDay ? [dayStart.getTime(), dayEnd.getTime()] : [laTime(year, month, day, Math.floor(b.startMin / 60), b.startMin % 60).getTime(), laTime(year, month, day, Math.floor(b.endMin / 60), b.endMin % 60).getTime()],
        );
        for (const [os, oe] of offW) pieces = pieces.flatMap(([a, z]) => (oe <= a || os >= z ? [[a, z]] : [...(os > a ? [[a, os]] : []), ...(oe < z ? [[oe, z]] : [])]));
        for (const [a, z] of pieces) if (z - a >= 60000) parts.push({ year, month, day, start: new Date(a), end: new Date(z) });
      }
    }
    const next = new Date(civilMidnightUTC + 24 * 3600 * 1000);
    year = next.getUTCFullYear(); month = next.getUTCMonth() + 1; day = next.getUTCDate();
  }
  return { parts, truncated: parts.length >= MAX_DAYPARTS_PER_SEGMENT };
}

function minutesOfDay(dt) {
  const p = laParts(dt);
  return p.hour * 60 + p.minute;
}

async function gotoMonth(page, year, month) {
  for (let guard = 0; guard < 36; guard++) {
    const label = (await page.locator('#lhWeekLabel').innerText()).trim();
    const [name, yStr] = label.split(' ');
    const curMonth = MONTH_NAMES.indexOf(name) + 1, curYear = +yStr;
    if (curMonth === month && curYear === year) return;
    const diff = (year - curYear) * 12 + (month - curMonth);
    await page.click(diff > 0 ? '#lhNextWeek' : '#lhPrevWeek');
    await page.waitForTimeout(120);
  }
  throw new Error(`could not navigate the Line Hours calendar to ${month}/${year}`);
}

async function sweepOverlaps(page) {
  return page.evaluate(() => {
    const violations = [];
    document.querySelectorAll('#lhCalendar .lh-slot').forEach((slot) => {
      const day = slot.closest('.lh-cell-day')?.getAttribute('data-lh-day');
      const line = slot.getAttribute('data-lh-line');
      const parts = [];
      slot.querySelectorAll('[data-lh-seg]').forEach((el) => {
        const r = el.getBoundingClientRect();
        parts.push({ id: el.getAttribute('data-lh-seg'), left: r.left, right: r.right });
      });
      slot.querySelectorAll('[data-lh-busy][data-lh-sole]').forEach((el) => {
        const r = el.getBoundingClientRect();
        parts.push({ id: el.getAttribute('data-lh-sole'), left: r.left, right: r.right });
      });
      for (let i = 0; i < parts.length; i++) {
        for (let j = i + 1; j < parts.length; j++) {
          if (parts[i].id === parts[j].id) continue;
          const overlapPx = Math.min(parts[i].right, parts[j].right) - Math.max(parts[i].left, parts[j].left);
          if (overlapPx > 0.5) violations.push({ day, line, a: parts[i].id, b: parts[j].id, overlapPx: +overlapPx.toFixed(2) });
        }
      }
    });
    return violations;
  });
}

async function measureFocused(page, year, month, day, line, itemId) {
  return page.evaluate(({ year, month, day, line, itemId }) => {
    const slot = document.querySelector(`#lhCalendar [data-lh-day="${year}-${month}-${day}"] [data-lh-line="${line}"]`);
    if (!slot) return { error: 'day/line slot not found (not in the displayed month?)' };
    const el = slot.querySelector(`.lh-seg-on[data-lh-seg="${itemId}"], [data-lh-busy].lh-seg-on[data-lh-sole="${itemId}"]`);
    if (!el) return { error: 'no highlighted element for this item in this slot' };
    const slotR = slot.getBoundingClientRect(), elR = el.getBoundingClientRect();
    return { leftPct: ((elR.left - slotR.left) / slotR.width) * 100, rightPct: ((elR.right - slotR.left) / slotR.width) * 100, slotWidthPx: slotR.width };
  }, { year, month, day, line, itemId });
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`OK: ${msg}`);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name) });
  console.log('saved', path.join('docs/screenshots/focus-slivers', name));
}

async function run() {
  console.log(`reading live data from ${SUPABASE_URL} (GET only)`);
  const [itemRows, eventRows, blackoutRows] = await Promise.all([
    getLive('line_hours_items', 'select=*&order=sort_order.asc.nullsfirst'),
    getLive('events', 'select=*'),
    getLive('line_hours_blackouts', 'select=*').catch(() => []), // table may not be migrated yet
  ]);
  const items = itemRows.map(itemFromRow);
  const events = eventRows.map(eventFromRow);
  setBlackouts(blackoutRows.map(blackoutFromRow)); // same module state loadLineHours() sets live
  const now = new Date();
  console.log(`now = ${now.toISOString()}, ${items.length} items, ${events.length} calendar events`);

  // Same effective-arrival substitution as lib/prototype.ts's lhViewItem, built from the real,
  // importable lib/poconfirm.ts poStatus — not a reimplementation of the matching rules.
  const viewItems = items.map((it) => {
    const st = poStatus(it, events, now);
    return st.effectiveArrival ? { ...it, date: st.effectiveArrival.toISOString() } : it;
  });

  const windowEnd = new Date(now.getTime() + VERIFY_WINDOW_DAYS * 24 * 3600 * 1000);
  // itemId -> [{line, year, month, day, start, end}]
  const groundTruth = new Map();
  let anyTruncated = false;
  for (const line of [1, 2, 3, 4]) {
    const segs = scheduleLane(viewItems, line, now).filter((s) => (s.kind === 'work' || s.kind === 'unconfirmed') && s.itemId);
    for (const seg of segs) {
      const { parts, truncated } = dayPartsForSegment(seg, line, windowEnd);
      if (truncated) anyTruncated = true;
      if (!groundTruth.has(seg.itemId)) groundTruth.set(seg.itemId, []);
      for (const p of parts) groundTruth.get(seg.itemId).push({ line, ...p });
    }
  }
  if (anyTruncated) console.log(`NOTE: at least one segment had more than ${MAX_DAYPARTS_PER_SEGMENT} day-parts in the verification window — truncated, not silently dropped from the count above.`);
  console.log(`${groundTruth.size} item(s) have at least one real board segment`);

  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();

  const writeAttempts = [];
  await page.route(`${SUPABASE_URL}/**`, async (route) => {
    const req = route.request();
    if (req.method() !== 'GET') {
      writeAttempts.push({ url: req.url(), method: req.method() });
      return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'blocked by verify-focus-all.mjs: read-only run' }) });
    }
    return route.continue();
  });
  await page.route(`${BASE}/api/**`, async (route) => {
    const req = route.request();
    if (req.method() !== 'GET') {
      writeAttempts.push({ url: req.url(), method: req.method() });
      return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'blocked' }) });
    }
    return route.continue();
  });

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.click('[data-tab="linehours"]');
  await page.waitForSelector('#lhCalendar .lh-cell-day', { timeout: 15000 });

  // ----- Overlap sweep across every displayed month any item touches, focus-independent -----
  const visitedMonths = new Set();
  for (const parts of groundTruth.values()) for (const p of parts) visitedMonths.add(`${p.year}-${p.month}`);
  const overlapViolations = [];
  for (const key of [...visitedMonths].sort()) {
    const [y, m] = key.split('-').map(Number);
    await gotoMonth(page, y, m);
    overlapViolations.push(...await sweepOverlaps(page));
  }
  console.log(`\noverlap sweep across ${visitedMonths.size} month(s): ${overlapViolations.length} violation(s)`);
  for (const v of overlapViolations) console.log(`  OVERLAP day=${v.day} line=${v.line} items=${v.a},${v.b} overlapPx=${v.overlapPx}`);

  // ----- Per-item position check -----
  const results = [];
  for (const [itemId, parts] of groundTruth) {
    const item = items.find((it) => it.id === itemId);
    const name = item ? (item.name || item.type) : itemId;
    const row = page.locator(`#lhItemsTbl tr.lhrow[data-id="${itemId}"]`);
    if (await row.count() === 0) {
      console.log(`SKIP ${name} (${itemId}): not found in the work list (deleted between load and check?)`);
      continue;
    }
    await row.first().locator('[data-lh-focus-row]').scrollIntoViewIfNeeded();
    await row.first().locator('[data-lh-focus-row]').click();
    await page.waitForTimeout(150);

    const isScrape1221 = /scrape/i.test(item?.type || '') && /12[./-]21/.test(name);
    for (const part of parts) {
      await gotoMonth(page, part.year, part.month);
      const m = await measureFocused(page, part.year, part.month, part.day, part.line, itemId);
      const truthStartMin = minutesOfDay(part.start), truthEndMin = minutesOfDay(part.end);
      let row_ = { itemId, name, line: part.line, day: `${part.year}-${part.month}-${part.day}`, truthStart: truthStartMin, truthEnd: truthEndMin };
      if (m.error) {
        row_.pass = false; row_.error = m.error;
      } else {
        const measStartMin = LH_AX0 + (m.leftPct / 100) * (LH_AX1 - LH_AX0);
        const measEndMin = LH_AX0 + (m.rightPct / 100) * (LH_AX1 - LH_AX0);
        const diffStart = Math.abs(measStartMin - truthStartMin), diffEnd = Math.abs(measEndMin - truthEndMin);
        row_ = { ...row_, measStart: +measStartMin.toFixed(2), measEnd: +measEndMin.toFixed(2), diffStart: +diffStart.toFixed(2), diffEnd: +diffEnd.toFixed(2), pass: diffStart <= MINUTE_TOLERANCE && diffEnd <= MINUTE_TOLERANCE };
      }
      results.push(row_);
      if (isScrape1221) await shot(page, `scrape-12-21-line${part.line}-${part.year}-${part.month}-${part.day}.png`);
    }

    await row.first().locator('[data-lh-focus-row]').click(); // unfocus before the next item
    await page.waitForTimeout(100);
  }

  // ----- Known "no board segment" rows show an honest reason instead of a silent no-op -----
  const unscheduledResults = [];
  for (const name of KNOWN_UNSCHEDULED_NAMES) {
    const item = items.find((it) => it.name === name);
    if (!item) { console.log(`SKIP unscheduled-reason check for "${name}": not found live`); continue; }
    const row = page.locator(`#lhItemsTbl tr.lhrow[data-id="${item.id}"]`);
    if (await row.count() === 0) { console.log(`SKIP unscheduled-reason check for "${name}": row not in work list`); continue; }
    await row.first().locator('[data-lh-focus-row]').scrollIntoViewIfNeeded();
    await row.first().locator('[data-lh-focus-row]').click();
    await page.waitForTimeout(150);
    const chipText = await page.locator('#lhFocusBar').innerText().catch(() => '');
    unscheduledResults.push({ name, chipText: chipText.replace(/\s+/g, ' ').trim() });
    await row.first().locator('[data-lh-focus-row]').click();
    await page.waitForTimeout(100);
  }

  const writeLogText = writeAttempts.length ? writeAttempts.map((w) => `${w.method} ${w.url}`).join('\n') : '(none)';
  console.log(`\nnon-GET requests observed during the whole run:\n${writeLogText}`);

  console.log('\n=== RESULTS TABLE (markdown) ===\n');
  console.log('| item | line | day | truth start | truth end | measured start | measured end | diff start | diff end | pass |');
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    if (r.error) console.log(`| ${r.name} | ${r.line} | ${r.day} | ${r.truthStart} | ${r.truthEnd} | — | — | — | — | FAIL (${r.error}) |`);
    else console.log(`| ${r.name} | ${r.line} | ${r.day} | ${r.truthStart} | ${r.truthEnd} | ${r.measStart} | ${r.measEnd} | ${r.diffStart} | ${r.diffEnd} | ${r.pass ? 'PASS' : 'FAIL'} |`);
  }
  console.log('\n=== UNSCHEDULED-ROW ◎ RESULTS ===\n');
  for (const u of unscheduledResults) console.log(`${u.name}: "${u.chipText}"`);

  await ctx.close();
  await browser.close();

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length} position check(s), ${failed.length} failed`);
  assertTrue(failed.length === 0, 'every focused segment\'s rendered pixel range matches scheduleLane\'s start/end within 1 minute');
  assertTrue(overlapViolations.length === 0, 'no two items\' segments overlap in pixels on the same day/line');
  assertTrue(writeAttempts.length === 0, 'zero non-GET requests occurred during the whole run');
}

run().catch((e) => { console.error(e); process.exit(1); });
