# Deploy notes — hours-tracker toggle + tent pole events

Build stamp for this release: **`2026-08-31-v10-tentpoles`** (shown in the header next
to "ARC Ops"). If you don't see it after Vercel redeploys, you're on cached JS —
hard-refresh.

## 1. Run the SQL migrations first

Two files. Open the **Supabase SQL editor**, paste each one, run it. Both are
idempotent (`add column if not exists`), so re-running is safe. **Nothing runs these
automatically** — they were not applied for you.

| Order | File | What it adds |
| --- | --- | --- |
| 1 | `supabase/02_tent_poles.sql` | `events.is_tent_pole`, `events.end_date`, `events.cutoff_date` |
| 2 | `supabase/03_show_hours_tracker.sql` | `app_state.show_hours_tracker` |

They're independent — order between them doesn't matter.

### If you deploy before running them

The site still works. It degrades on purpose:

- Ordinary events keep saving normally (the new columns are only sent for tent poles).
- Creating a **tent pole** fails until `02` is run.
- The hours-tracker toggle reads as OFF and flipping it pops an alert naming `03`;
  your own view changes, but nothing is saved for the team.

## 2. What to click / test on the live site

### Shared "Show hours tracker" toggle

1. Load the site. You should see **the calendar only** — no Posted Hours, Inbound
   Hours, or Completed tabs.
2. Flip **Show hours tracker** in the top bar (next to Admin/Viewer). The tabs and
   panels appear immediately.
3. Refresh. It stays on.
4. Open the site in a **second browser** (or phone). Within ~10 seconds it matches.
   Flip it off in one; the other follows.
5. With the tracker on, spot-check that Posted Hours, Inbound Hours, ARC pallet
   counts and Completed ARCs all behave exactly as before.

The toggle is **shared with everyone**, not per-browser — flipping it changes the
view for the whole team. It is not admin-gated (there's no auth model, and viewers
need to be able to look at hours).

### Tent pole events

1. As **Admin**, click **+ Add event** and pick category **Tent Pole**.
2. Fill in a name and the three dates, e.g. `Black Friday`, start `2026-11-28`,
   end `2026-12-01`, cut-off `2026-11-20`. Save.
3. The calendar shows a gold strip labelled **Black Friday** across the top of
   Nov 28, 29, 30 and Dec 1.
4. Nov 20 shows a dashed badge: **"Cutoff — 8 days out"**. The count is derived from
   the dates, so editing them updates it.
5. Click either the strip or the badge — the detail card opens with the range, the
   cut-off, and a status line ("Starts in N days" / "In progress: day X of Y" /
   "Ended N days ago"). Admins get an **Edit** button there.
6. Add a second, overlapping tent pole (e.g. `Cyber Week`, Nov 30 – Dec 4). On the
   shared days the two strips **stack and are different colors**; each pole keeps its
   own color across all of its days.
7. Edit a tent pole's name and dates — the strips and the cut-off badge move.
8. Delete one — it disappears from every covered day at once.
9. Use the **◈ Tent Pole** filter chip to hide/show them.

Validation to try: an end date **before** the start date is blocked with an inline
message. A cut-off **after** the start date only warns — it still saves.

## Choices made where the spec left it open

- **Palette.** Five muted accents (`--tp0`..`--tp4`: gold, rose, mint, periwinkle,
  clay), gold as the base. Picked to avoid every existing event-type color and to read
  as background context rather than as another event.
- **Naming.** The type is `tentpole`, not `tent` — `ib_tent` / `ob_tent` already mean
  *tentative* in this codebase.
- **Strip position.** Above the day number, as the spec asked. Cells with a tent pole
  are therefore slightly taller in content than their neighbours.
- **Print views.** Tent poles are listed once, on their start day, with the range and
  cut-off — not repeated across every covered day.
- **Backups.** The toggle is excluded from bulk writes, so an import, a Reset, or a
  snapshot restore never flips the view for the whole team.

## Verification run before this deploy

- `npx vitest run` — 104 passed (19 existing + 85 new).
- `npm run build` — passes.
- `tsc --noEmit` — clean.

# Deploy notes — Line Hours tab

Build stamp for this release: **`2026-12-03-v12-linehours`**. If you don't see it
after Vercel redeploys, you're on cached JS — hard-refresh.

## 1. Run the SQL migration first

One file: `supabase/04_line_hours.sql`. Open the **Supabase SQL editor**, paste it,
run it. It creates two new tables — `line_hours_items` and `line_hours_people` (seeded
with the current 9 names) — and touches nothing that already exists. **Nothing runs
this automatically** — it was not applied for you, and it was never run against any
database as part of building this feature.

### If you deploy before running it

The site still works. Every existing tab, table, and the Posted Hours → 7-day pallet
projection are untouched by this release and behave exactly as before.

The **Line Hours** tab itself degrades on purpose: instead of the work-item table and
week calendar, it shows a plain message asking whoever's deploying to run
`supabase/04_line_hours.sql`, with no crash and no effect on any other tab. Once the
migration is run, the next load (or the ~10s poll) picks the tables up with no further
action needed.

### Rollback

The migration only adds two new tables — nothing existing is altered. Rollback is
just: revert the merge commit (or `drop table line_hours_items, line_hours_people;` if
you want to also remove the tables). Nothing else needs to be undone.

## 2. What to click / test on the live site

1. Click the new **Line Hours** tab. It's visible regardless of the shared "Show hours
   tracker" toggle — unlike the other hours tabs, Line Hours isn't gated by that switch.
2. Pick a name from **Editing as**, then add a work item: a name, a type (PO / Scrape /
   Current), optionally a date, and hours on one or more of the 4 lines. It appears in
   the table immediately and is saved right away.
3. Check a line's **Done** box for that item — it's saved per-line, independent of the
   other lines on the same item.
4. Toggle **Priority** on an item — it should jump ahead of same-readiness items on the
   week calendar below.
5. Use **‹ / › / This week** to move the calendar; each lane (Line 1–4) shows a bar per
   item, break gaps, hour ticks, and a "now" line. Hover a bar for its tooltip.
6. Click **Edit name list** to add or remove a person. Anyone with the link can do this
   — see "Choices," below.
7. Delete a work item — it disappears from the table and from all 4 lanes at once.

## Choices made where the spec left it open

- **Timezone.** Every date/time on this tab — the "now" line, the week boundaries,
  staleness checks, the `datetime-local` inputs — is computed in
  `America/Los_Angeles` explicitly (`lib/linehours.ts`), never the server's UTC clock.
  Tests pin the timezone rather than relying on the host machine's.
- **"Not confirmed" segment length.** Per the task's addendum: the striped
  not-confirmed segment runs from the moment an item's estimate runs out up to *now*
  only — nothing is projected into it past the current instant, and nothing behind it
  starts before now either.
- **Edit access.** Line Hours items and the name list are editable by anyone with the
  link, same as the rest of the app — there's no separate admin gate on this tab. A
  reasonable person could instead want the name list admin-gated while item editing
  stays open; we went with "fully open" for internal consistency within the tab.
- **"Editing as."** There's no login, so `updatedBy` is stamped from a plain name
  picker that isn't itself persisted — it only tags whichever edits happen in *this*
  browser tab during this session.
- **Trailing-gap horizon.** `scheduleLane` looks 60 days out when deciding whether a
  lane is idle vs. just gapped between items. Arbitrary but generous; revisit if real
  backlogs ever run longer than that.
- **Now-line per lane.** Rather than one true line drawn across all 4 lanes, each lane
  draws its own "now" marker independently. They land on the same x-position since all
  4 lanes share the same day bounds, so visually it reads as one line — simpler to
  implement without changing the rendering model per-lane.
- **Hover-only details.** Segment details (name, hours, status) are a `title` tooltip.
  There's no tap-friendly mobile equivalent yet — on a touchscreen you only get the bar
  and its color, not the text.

## Verification run before this deploy

- `npx vitest run` — 133 passed (126 existing + 7 new in `tests/linehours-ui.test.ts`,
  on top of the 17 pure-module tests already in `tests/linehours.test.ts`).
- `npm run build` — passes.
- `tsc --noEmit` — clean.
