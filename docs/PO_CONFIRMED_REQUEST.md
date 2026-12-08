# main → les

New arc-ops feature from Jared, repo jaredsanchez-sys/Calendar. Start a fresh branch off main after #19 merges, or off #19 if it hasn't merged yet. Open a draft PR and send it back to me for the headless check. Jared merges.

GOAL: In Line Hours, every incoming PO shows whether its arrival is CONFIRMED or TENTATIVE, so Jared can staff headcount to the confirmed hours.

SOURCE OF TRUTH = the main calendar. Jared's words: "look at main calendar to map a po, it should match, account for caps or non caps. once a po is scheduled we update that and add a time in the title."
- The type field on calendar events is `inbound` (Inbound Scheduled ▼) or `ib_tent` (Inbound Tentative ▽).
- When a PO gets scheduled, Jared changes the type to inbound and adds a time to the title.

MATCHING (Line Hours PO item ↔ event):
- Match on the PO number, case-insensitive and ignoring spaces and punctuation.
- Use the brand only to break ties. Brand names differ between the two places: the Line Hours item "HS 906" is the event "Heartbeat 906 -10 AM".
- The event title can be in either `ship` or `po`, because older rows use po. Read both.
- Some titles carry several PO numbers ("SF 834,712,871") or a range ("SF 883-901"). Treat a range as covering every number in it.
- Read-only map from live data today:
  - EA 919 → ib_tent 12/11
  - SF 910 → ib_tent 11/30
  - Illy 917 → ib_tent 12/18
  - Illy 921 → ib_tent 12/14
  - Illy 922 / Illy 923 → ib_tent 12/22
  - HS 906 → Heartbeat 906, inbound 12/04 10 AM, but the Line Hours item has no date
- If one item matches more than one event, use the latest event.

TIME PARSE: real titles you have to handle:
- "Libman 915 - 9 AM", "EA 916 - 11AM", "Heartbeat 906 -10 AM", "EA 911 8am", "KLN 881(8AM)", "EA 878 (ETA 6am )", "MTO 879 8 am", "KLN 872  8am"
- Any form of "time tba" / "TBA" counts as no time.

STATUS RULES:
- CONFIRMED = matched event is `inbound` and has a time. Its effective arrival is the event date at that time in PT, overriding the item's own date when they differ.
- CONFIRMED, NO TIME = `inbound` but no time, or TBA. Show it as confirmed with a "time TBA" tag, and keep the item's own time.
- TENTATIVE = `ib_tent`, or no matching event. Keep the item's own date.
- Compute status and effective arrival when the page renders. Do NOT write the calendar's date into line_hours_items. My sheet sync (pm2) owns hours, and Jared hand-sets dates.
- Flag it when the item's date and the event's date disagree, e.g. a small "calendar says 12/04" note.

VISUAL (it's for headcount, so make it obvious at a glance):
- Calendar bars: confirmed work is solid. Tentative work is outlined or hatched with a small TENT tag. Keep it distinct from the incoming hatch you already use, and from the focus fade in #19.
- Day columns / line cards: show each line's hours split as confirmed and tentative, e.g. "L2 9.6h ✓ + 4.0h tent". Confirmed comes first and is the number to staff to.
- Incoming list rows: a status pill (Confirmed · Wed 12/09 11:00 / Confirmed · time TBA / Tentative), plus a link to the matching calendar event, or "no calendar event".
- Scrape and Current items are on the floor or ours, so count them as confirmed.

BOUNDARIES:
- No schema changes, no DB writes, and nothing in the calendar-event code paths except reading.
- Jared dropped phone support, so desktop only.
- Add tests for the matcher and time parser using the real titles above. Your stubbed Playwright script is fine for visuals; I'll run it against the live DB with writes blocked.

Please send me the PR link and a screenshot when it's ready.
