export const PROTOTYPE_BODY_HTML = `
<div class="wrap hours-off" id="app">
  <header>
    <div class="brand">
      <h1>Supply Chain Calendar — Calendar &amp; Hours</h1>
      <span id="buildStamp" style="font-size:10px;color:var(--txt3);margin-left:10px;font-variant-numeric:tabular-nums" title="If this changes after a hard-refresh, you're now on the latest code">build —</span>
    </div>
    <div style="display:flex;align-items:center;gap:14px">
      <div class="role">
        <span>View as</span>
        <div class="toggle" id="roleToggle">
          <button data-role="admin" class="on">Admin (edit)</button>
          <button data-role="viewer">Viewer</button>
        </div>
      </div>
      <label class="hswitch" id="hoursToggle" title="Shared with everyone — reveals the Posted Hours, Inbound Hours, ARC Pallets and Completed ARCs panels for all users">
        <input type="checkbox" id="hoursToggleCk">
        <span class="track"></span>
        <span>Show hours tracker</span>
      </label>
      <div class="clock"><span class="t" id="clockT">--:--</span><span class="d" id="clockD">—</span></div>
      <div style="display:flex;gap:6px">
        <button class="act" id="printWeekBtn" title="Print the next 7 days as a clean list" style="font-size:11px;padding:6px 10px">🖶 Week</button>
        <button class="act" id="printMonthBtn" title="Print the current month grid" style="font-size:11px;padding:6px 10px">🖶 Month</button>
      </div>
      <div class="admin-only" style="display:flex;gap:6px">
        <button class="act" id="exportBtn" title="Download all your data as a backup file" style="font-size:11px;padding:6px 10px">↓ Export</button>
        <button class="act" id="importBtn" title="Load data from a backup file" style="font-size:11px;padding:6px 10px">↑ Import</button>
        <button class="act" id="autoRestoreBtn" title="Restore from this browser's last auto-saved snapshot — every save is mirrored locally as a safety net" style="font-size:11px;padding:6px 10px">↺ Auto-restore</button>
        <button class="act" id="snapshotsBtn" title="Server-side time-travel snapshots — restore the whole app to any point in the past 7 days" style="font-size:11px;padding:6px 10px">📸 Snapshots</button>
        <button class="act" id="resetBtn" title="Clear saved data and reload demo seed" style="font-size:11px;padding:6px 10px">Reset</button>
        <input type="file" id="importFile" accept="application/json,.json" style="display:none">
      </div>
    </div>
  </header>

  <div class="tabs" id="tabs">
    <button data-tab="cal" class="on">Calendar</button>
    <button data-tab="posted" class="hours-only">Posted Hours (live)</button>
    <button data-tab="inbound" class="hours-only">Inbound Hours</button>
    <button data-tab="completed" class="admin-only hours-only">Completed (admin)</button>
    <button data-tab="linehours">Line Hours</button>
    <button data-tab="tpl">3PL Inbound</button>
  </div>

  <!-- CALENDAR -->
  <div class="panel on" id="panel-cal">
    <div id="calDupBanner" class="dup-po-banner" style="display:none"></div>
    <div class="card">
      <div class="cal-head">
        <div class="cal-nav">
          <button id="prevM">‹</button>
          <div class="cal-month" id="calMonth"></div>
          <button id="nextM">›</button>
          <button class="act" id="todayBtn" style="margin-left:8px">Today</button>
        </div>
        <button class="act primary admin-only" id="addEventBtn">+ Add event</button>
      </div>
      <div class="grid7" id="dowRow"></div>
      <div id="calFilters" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0 2px">
        <input id="calSearch" placeholder="Filter by name / PO / ARC…" style="font-size:11.5px;padding:5px 9px;width:200px">
        <button class="fchip on" data-fcat="inbound">▼ Inbound</button>
        <button class="fchip on" data-fcat="ib_tent">▽ Inb Tent</button>
        <button class="fchip on" data-fcat="ob_sched">▲ Outbound</button>
        <button class="fchip on" data-fcat="ob_tent">△ Out Tent</button>
        <button class="fchip on" data-fcat="shipment">◆ Shipment</button>
        <button class="fchip on" data-fcat="tentpole">◈ Tent Pole</button>
        <button class="fchip on" data-fcat="_bid">● Bid</button>
        <button class="fchip on" data-fhideshipped="1" title="Toggle whether shipped trucks show">Show shipped</button>
        <button class="fchip-reset" id="fReset" title="Reset all filters">clear</button>
      </div>
      <div class="grid7" id="calGrid" style="margin-top:6px"></div>
      <div class="legend">
        <span><i class="dot" style="background:var(--inbound)"></i><span class="leg-ic">▼</span>Inbound Scheduled</span>
        <span><i class="dot" style="background:var(--ib-tent)"></i><span class="leg-ic">▽</span>Inbound Tentative</span>
        <span><i class="dot" style="background:var(--ob-sched)"></i><span class="leg-ic">▲</span>Outbound Scheduled</span>
        <span><i class="dot" style="background:var(--ob-tent)"></i><span class="leg-ic">△</span>Outbound Tentative</span>
        <span><i class="dot" style="background:var(--shipment)"></i><span class="leg-ic">◆</span>Shipment</span>
        <span><i class="dot" style="background:var(--bid)"></i><span class="leg-ic">●</span>Submit Bid Package</span>
        <span><i class="dot" style="background:var(--tp0)"></i><span class="leg-ic">◈</span>Tent Pole (multi-day)</span>
      </div>
      <p class="note">Click any day to add an event (admin). Click an event to edit, promote status, or move its date. Drag a tile to another day to reschedule.</p>
    </div>
  </div>

  <!-- POSTED -->
  <div class="panel hours-only" id="panel-posted">
    <div class="card" style="margin-bottom:16px">
      <h2>Dock &amp; bid status</h2>
      <div id="dockSummary" class="metrics" style="grid-template-columns:repeat(4,1fr)"></div>
      <div id="dockEditors" class="admin-only" style="gap:16px;flex-wrap:wrap;margin-top:12px;align-items:flex-end"></div>
      <p class="note">Pallets at dock (available) = fully-built ARCs not yet shipped and not yet assigned to a truck. Dock status reflects that available number — 48–60 is the comfortable sweet spot. Committed pallets (on a truck, already bid) are shown separately and don't affect status. Projected 7-day load adds ARCs still being built that finish within 7 days; when available + projected is set to exceed 60, a "Submit Bid Package" event is auto-created on the day it crosses — telling you to be ready to bid. Assign ARCs to a truck (via an outbound event) to commit them; mark the truck shipped to clear them off the floor.</p>
    </div>
    <div class="metrics" id="postedMetrics"></div>
    <div class="card">
      <h2>Live per-line tracker <span style="font-weight:400;color:var(--txt3);font-size:12px">— finish times computed from the clock above</span></h2>
      <table id="postedTbl"></table>
      <p class="note">Each line runs its own ARC queue sequentially. Finish = when that ARC completes given remaining hours + the operating schedule (Mon–Thu 8h, Fri 5.83h, breaks absorbed). Admins can delete a completed ARC — the queue below it shifts earlier and it drops into the Completed archive.</p>
    </div>
    <div class="card" style="margin-top:16px">
      <h2>ARC pallet counts <span style="font-weight:400;color:var(--txt3);font-size:12px">— one pallet count per ARC, counted once across all lines</span></h2>
      <table id="arcPalTbl"></table>
      <p class="note">Each ARC (shipment + destination) appears once here. Enter its total pallet count — the figure you receive for the whole ARC. This feeds the projected 7-day load and the bid trigger; it's counted a single time no matter how many lines work the ARC.</p>
    </div>
  </div>

  <!-- INBOUND -->
  <div class="panel hours-only" id="panel-inbound">
    <div class="metrics" id="inboundMetrics"></div>
    <div class="card">
      <h2>Inbound hours (pending workload)</h2>
      <div class="filterbar">
        <label style="font-size:12px;color:var(--txt2)">Source</label>
        <select id="srcFilter">
          <option value="all">All</option>
          <option value="calendar">Calendar</option>
          <option value="manual">Manual</option>
        </select>
        <input id="shipSearch" placeholder="Search shipment or PO#…" style="flex:1;min-width:160px">
        <button class="act primary admin-only" id="addInboundBtn">+ Add manual row</button>
      </div>
      <table id="inboundTbl"></table>
    </div>
  </div>

  <!-- COMPLETED -->
  <div class="panel hours-only" id="panel-completed">
    <div class="card">
      <h2>Completed ARCs <span style="font-weight:400;color:var(--txt3);font-size:12px">— admin only</span></h2>
      <table id="completedTbl"></table>
    </div>
  </div>

  <!-- LINE HOURS -->
  <div class="panel" id="panel-linehours">
    <div id="lhMissing" style="display:none" class="card">
      <h2>Line Hours isn't set up yet</h2>
      <p class="note" style="margin-top:0">This tab needs two new database tables that don't exist yet: waiting for database update (04) — deploys automatically on merge. Reload this page once it's applied. Nothing else on this page is affected.</p>
    </div>
    <div id="lhBody" style="display:none">
      <div class="card">
        <div class="cal-head" style="flex-wrap:wrap;gap:10px">
          <div class="cal-nav">
            <button id="lhPrevWeek">‹</button>
            <div class="cal-month" id="lhWeekLabel"></div>
            <button id="lhNextWeek">›</button>
            <button class="act" id="lhThisWeek" style="margin-left:8px">Today</button>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <label style="font-size:12px;color:var(--txt2);display:flex;align-items:center;gap:6px">Editing as
              <select id="lhEditingAs" style="width:auto"></select>
            </label>
            <button class="act" id="lhDaysOff" style="font-size:11px;padding:6px 10px">Days off</button>
            <button class="act" id="lhManageNames" style="font-size:11px;padding:6px 10px">Edit name list</button>
            <button class="act primary" id="lhAddWorkBtn">+ Add work</button>
          </div>
        </div>
        <div id="lhFocusBar" class="lh-focusbar" style="display:none"></div>
        <div id="lhSummaries" class="lh-sums"></div>
        <div id="lhPop" class="lh-pop" style="display:none"></div>
        <div class="lh-scroll">
          <div class="lh-grid5" id="lhDow"></div>
          <div class="lh-grid5" id="lhCalendar" style="margin-top:6px"></div>
        </div>
        <div class="legend">
          <span><i class="dot" style="background:var(--lh1)"></i>Line 1</span>
          <span><i class="dot" style="background:var(--lh2)"></i>Line 2</span>
          <span><i class="dot" style="background:var(--lh3)"></i>Line 3</span>
          <span><i class="dot" style="background:var(--lh4)"></i>Line 4</span>
          <span><span class="lhk lhb-inc" style="--c:var(--txt3)"></span>on the floor (work now)</span>
          <span><span class="lhk lhb-in lhb-poconf" style="--c:var(--txt3)"></span>confirmed incoming ✓</span>
          <span><span class="lhk lhb-in lhb-potent" style="--c:var(--txt3)"></span>tentative incoming (TENT)</span>
          <span><span class="lhk lhb-idle"></span>idle between work</span>
          <span><span class="lhk lhb-out"></span>out of work</span>
          <span><span class="lhk lh-offk"></span>day off / blackout</span>
          <span><span class="lhk lh-nowk"></span>now</span>
        </div>
        <p class="note">Each day reads left to right, 7 AM to 4 PM (hours along the top). Bars show how busy each line is; thin dividers split a bar into the shipments that make it up when there's more than one. Hover or tap a shipment's slice for its name, hours and start/finish; tap it to focus that shipment everywhere on the calendar and open its line's plan, with a link to jump to it in the work list below. Shaded slivers are breaks and lunch; Friday is hatched after 1:30. Tap a bar (with one shipment) or a line card to see everything planned on that line. Dark hatched blocks are days off (no work scheduled); set them with Days off. Click a day, idle or "out of work" to add work.</p>
      </div>
      <details class="card lh-list" style="margin-top:16px" open>
        <summary>Work list (shipments)</summary>
        <div style="display:flex;justify-content:flex-end;margin:6px 0">
          <button class="act" id="lhArchiveToggle" type="button" aria-expanded="false" style="font-size:11px;padding:6px 10px">Archive ▾</button>
        </div>
        <div class="lh-tblwrap"><table id="lhItemsTbl"></table></div>
        <p class="note">Edit shipments here. Hours don't count down on their own: type the hours left when they change, and tick Done when a line finishes a shipment.</p>
        <div id="lhArchivePanel" style="display:none;margin-top:12px;border-top:1px solid var(--line);padding-top:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px">
            <h3 style="margin:0">Archive — cleared shipments</h3>
            <input id="lhArchiveSearch" placeholder="Search name, note, PO#" style="max-width:260px">
          </div>
          <div class="lh-tblwrap"><table id="lhArchiveTbl"></table></div>
        </div>
      </details>
    </div>
    <div id="lhSumBar" class="lh-sumbar" style="display:none"></div>
  </div>

  <!-- 3PL INBOUND -->
  <div class="panel" id="panel-tpl">
    <div id="tplDupBanner" class="dup-po-banner" style="display:none"></div>
    <div id="tplMissing" style="display:none" class="card">
      <h2>3PL Inbound isn't set up yet</h2>
      <p class="note" style="margin-top:0">This tab needs two new database tables that don't exist yet: waiting for database update (12) — deploys automatically on merge. Reload this page once it's applied. Nothing else on this page is affected.</p>
    </div>
    <div id="tplBody" style="display:none">
      <div class="card">
        <div class="cal-head" style="flex-wrap:wrap;gap:10px">
          <div class="cal-nav">
            <button id="tplPrev">‹</button>
            <div class="cal-month" id="tplPeriodLabel"></div>
            <button id="tplNext">›</button>
            <button class="act" id="tplTodayBtn" style="margin-left:8px">Today</button>
          </div>
          <div class="toggle" id="tplViewToggle">
            <button data-tplview="month" class="on">Month</button>
            <button data-tplview="week">Week</button>
          </div>
          <button class="act primary admin-only" id="tplAddEventBtn">+ Add event</button>
        </div>
        <div id="tplSearchBar" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0 2px">
          <div id="tplSearchWrap" style="position:relative;display:inline-block">
            <input id="tplSearch" placeholder="Search PO#, supplier, location…" style="font-size:11.5px;padding:5px 26px 5px 9px;width:200px">
            <button type="button" class="icon" id="tplSearchClear" title="Clear search" style="display:none;position:absolute;right:1px;top:50%;transform:translateY(-50%);padding:3px 7px">✕</button>
            <div id="tplSearchResults" class="tpl-search-results" style="display:none"></div>
          </div>
        </div>
        <div id="tplLegend" class="tpl-legend"></div>
        <div class="tpl-status-key" id="tplStatusKey">
          <span class="tpl-chip tpl-tentative tpl-key-sample"><span class="tpl-chip-marker">TENT</span><span class="tpl-chip-text">Tentative</span></span>
          <span class="tpl-chip tpl-confirmed tpl-key-sample"><span class="tpl-chip-marker">▼ CONF</span><span class="tpl-chip-text">Confirmed</span></span>
          <span class="tpl-chip tpl-received tpl-key-sample"><span class="tpl-chip-marker">✓</span><span class="tpl-chip-text">Received</span></span>
        </div>
        <div id="tplEmpty" class="note" style="display:none">No 3PL Inbound POs in scope right now.</div>
        <div class="grid7" id="tplDow"></div>
        <div class="grid7" id="tplCalMonth" style="margin-top:6px"></div>
        <div id="tplCalWeek" class="tpl-week" style="margin-top:6px;display:none"></div>
        <p class="note">Click a PO to see its full details, set Tentative / Confirmed / Received, or fill in pickup ref / pallets / weight by hand. Click a legend name to show or hide that location on the calendar; use ✎ to rename or recolor it. Drag a PO to a new date to reschedule it.</p>
      </div>
    </div>
  </div>
</div>

<!-- 3PL INBOUND: event modal -->
<div class="overlay" id="tplEventOverlay">
  <div class="modal">
    <h3 id="tplEvTitle">PO</h3>
    <div class="note" id="tplEvSupplier" style="margin-top:-6px"></div>
    <div class="dup-po-warning" id="tplEvDupWarning" style="display:none"></div>
    <div class="field"><label>Arrival date</label><input type="date" id="tplEvDate"></div>
    <div class="field"><label>Location</label><select id="tplEvLocation"></select></div>
    <div class="field"><label>Status</label>
      <div class="tpl-status-control" id="tplEvStatusControl">
        <button type="button" class="act" data-tplstatus="tentative">Tentative</button>
        <button type="button" class="act" data-tplstatus="confirmed">Confirmed</button>
        <button type="button" class="act" data-tplstatus="received">Received</button>
      </div>
    </div>
    <div class="field"><label>Note</label><input id="tplEvNote" placeholder="optional"></div>
    <div class="field"><label>Private note <span style="color:var(--txt3)">(from the sheet, read-only)</span></label><div class="note" id="tplEvPrivateNote" style="margin-top:0">—</div></div>
    <div class="note" id="tplEvTruck" style="display:none;margin-top:-6px"></div>
    <div class="field"><label>Pickup ref <span style="color:var(--txt3)">(optional)</span></label><input id="tplEvPickupRef" placeholder="optional"></div>
    <div class="field"><label>Pallets / Weight (lb) <span style="color:var(--txt3)">(optional)</span></label>
      <div class="hrs3" style="grid-template-columns:1fr 1fr"><input id="tplEvPallets" type="number" placeholder="Pallets"><input id="tplEvWeight" type="number" placeholder="Weight lb"></div>
    </div>
    <div class="field"><label>Pallet dims <span style="color:var(--txt3)">(optional)</span></label><input id="tplEvPalletDims" placeholder="e.g. 48x40x48"></div>
    <div class="note" id="tplEvMeta"></div>
    <div class="modal-actions">
      <button class="act" id="tplEvCancel">Close</button>
      <button class="act primary" id="tplEvSave">Save</button>
    </div>
  </div>
</div>

<!-- 3PL INBOUND: add event modal -->
<div class="overlay" id="tplAddOverlay">
  <div class="modal">
    <h3>Add event</h3>
    <div class="field"><label>PO#</label><input id="tplAddPo" placeholder="e.g. 950" inputmode="numeric"></div>
    <div id="tplAddPoInfo" style="display:none"></div>
    <div class="field"><label>Location</label><select id="tplAddLocation"></select></div>
    <div class="field"><label>Arrival date</label><input type="date" id="tplAddDate"></div>
    <div class="field"><label>Status</label>
      <div class="tpl-status-control" id="tplAddStatusControl">
        <button type="button" class="act on" data-tplstatus="tentative">Tentative</button>
        <button type="button" class="act" data-tplstatus="confirmed">Confirmed</button>
      </div>
    </div>
    <div class="field"><label>Note <span style="color:var(--txt3)">(optional)</span></label><input id="tplAddNote" placeholder="optional"></div>
    <div class="field"><label>Pickup ref <span style="color:var(--txt3)">(optional)</span></label><input id="tplAddPickupRef" placeholder="optional"></div>
    <div class="field"><label>Pallets / Weight (lb) <span style="color:var(--txt3)">(optional)</span></label>
      <div class="hrs3" style="grid-template-columns:1fr 1fr"><input id="tplAddPallets" type="number" placeholder="Pallets"><input id="tplAddWeight" type="number" placeholder="Weight lb"></div>
    </div>
    <div class="field"><label>Pallet dims <span style="color:var(--txt3)">(optional)</span></label><input id="tplAddPalletDims" placeholder="e.g. 48x40x48"></div>
    <div class="hint lh-warn" id="tplAddError" style="display:none"></div>
    <div class="modal-actions">
      <button class="act" id="tplAddCancel">Cancel</button>
      <button class="act primary" id="tplAddSave">Save</button>
    </div>
  </div>
</div>

<!-- 3PL INBOUND: legend edit modal -->
<div class="overlay" id="tplLegendOverlay">
  <div class="modal" style="max-width:360px">
    <h3 id="tplLegendTitle">Edit location</h3>
    <div class="field"><label>Name</label><input id="tplLegName"></div>
    <div class="field"><label>Color</label><input type="color" id="tplLegColor" style="width:60px;height:32px;padding:2px"></div>
    <div class="field"><label>Address <span style="color:var(--txt3)">(optional)</span></label><input id="tplLegAddress" placeholder="optional"></div>
    <div class="modal-actions">
      <button class="act" id="tplLegCancel">Cancel</button>
      <button class="act primary" id="tplLegSave">Save</button>
    </div>
  </div>
</div>

<!-- LINE HOURS: add / edit work modal -->
<div class="overlay" id="lhItemOverlay">
  <div class="modal">
    <h3 id="lhItemTitle">Add work</h3>
    <div class="field"><label>Name</label><input id="lhfName" placeholder="PO #, scrape name, ARC…"></div>
    <div class="field"><label>Type</label><select id="lhfType"><option value="PO">PO (arriving)</option><option value="Scrape">Scrape (existing stock)</option><option value="Current">Current (on the floor now)</option></select></div>
    <div class="field" id="lhfDateWrap"><label id="lhfDateLbl">Incoming date &amp; time</label><input type="datetime-local" id="lhfDate"><label class="lh-done" style="margin-top:6px"><input type="checkbox" id="lhfUnknown">Arrival unknown (waiting on the vendor)</label><div class="hint" id="lhfWorkable"></div></div>
    <div class="field" id="lhfPoStatusWrap"><label>Arrival status</label><select id="lhfPoStatus"><option value="auto">Auto (from calendar)</option><option value="confirmed">Confirmed</option><option value="tentative">Tentative</option></select><div class="hint" id="lhfPoStatusHint" style="display:none">waiting for database update (08) — deploys automatically on merge</div></div>
    <div class="field" id="lhfHoldWrap"><label>Hold until <span class="hint" style="font-weight:400">(workable ≠ arrival — e.g. listings not live yet)</span></label><input type="datetime-local" id="lhfHold"><input id="lhfHoldReason" placeholder="Reason (optional)" style="margin-top:6px"><div class="hint" id="lhfHoldHint" style="display:none">waiting for database update (09) — deploys automatically on merge</div></div>
    <div class="field"><label>Hours per line</label>
      <div class="lh-hrs4">
        <div><span style="color:var(--lh1)">L1</span><input type="number" step="0.1" min="0" id="lhfH1" placeholder="0"><label class="lh-done"><input type="checkbox" id="lhfD1">Done</label></div>
        <div><span style="color:var(--lh2)">L2</span><input type="number" step="0.1" min="0" id="lhfH2" placeholder="0"><label class="lh-done"><input type="checkbox" id="lhfD2">Done</label></div>
        <div><span style="color:var(--lh3)">L3</span><input type="number" step="0.1" min="0" id="lhfH3" placeholder="0"><label class="lh-done"><input type="checkbox" id="lhfD3">Done</label></div>
        <div><span style="color:var(--lh4)">L4</span><input type="number" step="0.1" min="0" id="lhfH4" placeholder="0"><label class="lh-done"><input type="checkbox" id="lhfD4">Done</label></div>
      </div>
    </div>
    <div class="field"><label class="lh-done" style="font-size:12.5px"><input type="checkbox" id="lhfPri">Priority: goes next on each line (never interrupts a job already started)</label></div>
    <div class="field"><label>Note</label><input id="lhfNote" placeholder="optional"></div>
    <div class="note" id="lhfUpdated"></div>
    <div class="modal-actions">
      <button class="act" id="lhfDelete" style="margin-right:auto;color:var(--danger)">Delete</button>
      <button class="act" id="lhfCancel">Cancel</button>
      <button class="act primary" id="lhfSave">Save</button>
    </div>
  </div>
</div>

<!-- LINE HOURS: days off / blackouts modal -->
<div class="overlay" id="lhOffOverlay">
  <div class="modal" style="max-width:480px">
    <h3>Days off &amp; blackouts</h3>
    <div class="note" style="margin:-4px 0 10px">Tick which teams are off. A shutdown is Production only. A holiday is everyone (use the Holiday button).</div>
    <div id="lhOffList" class="lh-offlist"></div>
    <div class="field"><label>Reason</label><input id="lhoLabel" placeholder="Holiday, day off, inventory count…"></div>
    <div class="field lh-row2"><div><label>From</label><input type="date" id="lhoFrom"></div><div><label>To (optional)</label><input type="date" id="lhoTo"></div></div>
    <div class="field"><label class="lh-done"><input type="checkbox" id="lhoAllDay" checked>All day</label>
      <div class="lh-row2" id="lhoTimes" style="display:none;margin-top:6px"><div><label>Start</label><input type="time" id="lhoStart" value="07:00"></div><div><label>End</label><input type="time" id="lhoEnd" value="16:00"></div></div>
    </div>
    <div class="field"><label>Teams off <button type="button" class="act" id="lhoHoliday" style="margin-left:8px;padding:2px 8px;font-size:12px">Holiday (all)</button></label>
      <div class="lh-offlines">
        <label class="lh-done"><input type="checkbox" id="lhoProd" checked>Production</label>
        <label class="lh-done"><input type="checkbox" id="lhoRecv">Receiving</label>
        <label class="lh-done"><input type="checkbox" id="lhoInb">Inbound</label>
      </div>
      <div class="lh-dim" style="font-size:12px;margin-top:4px">Production = line hours · Receiving = 5h receive/putaway · Inbound = verify/upload + pick</div>
    </div>
    <div class="field" id="lhoLinesField"><label>Production lines</label>
      <div class="lh-offlines">
        <label class="lh-done"><input type="checkbox" id="lhoAll" checked>All lines</label>
        <label class="lh-done"><input type="checkbox" data-lh-oline="1">L1</label>
        <label class="lh-done"><input type="checkbox" data-lh-oline="2">L2</label>
        <label class="lh-done"><input type="checkbox" data-lh-oline="3">L3</label>
        <label class="lh-done"><input type="checkbox" data-lh-oline="4">L4</label>
      </div>
    </div>
    <div class="hint lh-warn" id="lhoErr"></div>
    <div class="modal-actions">
      <button class="act" id="lhoClose">Close</button>
      <button class="act primary" id="lhoAdd">Add day off</button>
    </div>
  </div>
</div>

<!-- LINE HOURS: manage names modal -->
<div class="overlay" id="lhNamesOverlay">
  <div class="modal" style="max-width:380px">
    <h3>Name list</h3>
    <div id="lhNamesList" style="display:flex;flex-direction:column;gap:6px;margin-bottom:14px"></div>
    <div class="field" style="display:flex;gap:8px;align-items:flex-end">
      <input id="lhNewName" placeholder="Add a name…" style="flex:1">
      <button class="act primary" id="lhAddNameBtn">Add</button>
    </div>
    <div class="modal-actions">
      <button class="act primary" id="lhNamesClose">Done</button>
    </div>
  </div>
</div>

<!-- EVENT MODAL -->
<div class="overlay" id="evOverlay">
  <div class="modal">
    <h3 id="evTitle">Add event</h3>
    <div class="field">
      <label>Category</label>
      <div style="display:flex;align-items:center;gap:10px">
        <span id="evTypeSwatch" style="width:16px;height:16px;border-radius:4px;flex:0 0 auto;background:var(--ib-tent)"></span>
        <select id="evType" style="flex:1">
          <option value="inbound" style="background:rgba(220,38,38,.16)">Inbound Scheduled</option>
          <option value="ib_tent" style="background:rgba(6,182,212,.14)">Inbound Tentative</option>
          <option value="ob_tent" class="ob-opt" style="background:rgba(141,123,104,.18)">Outbound Tentative</option>
          <option value="ob_sched" class="ob-opt" style="background:rgba(37,99,235,.16)">Outbound Scheduled</option>
          <option value="shipment" style="background:rgba(22,163,74,.16)">Shipment (in-house)</option>
          <option value="tentpole" style="background:rgba(224,177,58,.18)">Tent Pole</option>
        </select>
      </div>
    </div>
    <div class="field"><label id="evDateLbl">Date</label><input type="date" id="evDate"></div>
    <!-- tent pole fields -->
    <div class="tp-fields" style="display:none">
      <div class="field"><label>End date</label><input type="date" id="evEndDate">
        <div class="hint">Inclusive — the tent pole shows on every day from the start date through this one.</div>
      </div>
      <div class="field"><label>Cut-off date <span style="color:var(--txt3)">(Amazon)</span></label><input type="date" id="evCutoffDate">
        <div class="hint">Usually before the start date. The cut-off day gets its own badge on the calendar.</div>
      </div>
      <div id="evTpMsg" style="display:none;font-size:11.5px;border-radius:8px;padding:8px 10px;margin-bottom:14px"></div>
    </div>
    <div id="evLinkedBanner" style="display:none;background:rgba(6,182,212,.12);border:0.5px solid var(--ib-tent);border-radius:8px;padding:8px 12px;margin-bottom:12px;font-size:12.5px;color:var(--inbound-t);display:none;align-items:center;justify-content:space-between;gap:10px">
      <span><span aria-hidden="true">🔗</span> <span id="evLinkedText"></span></span>
      <button class="act" id="evUnlinkBtn" style="font-size:11px;padding:4px 10px;white-space:nowrap">Unlink</button>
    </div>
    <div class="field" id="evLinkField" style="display:none">
      <label>Link existing inbound plan <span style="color:var(--txt3)">(optional)</span></label>
      <select id="evLinkPlan"><option value="">— none —</option></select>
      <div class="hint">Pulls shipment, PO, and hours from a plan in your Inbound Hours table. The plan row is consumed on save.</div>
    </div>
    <div class="field"><label id="evShipLbl">Shipment name</label><input id="evShip" placeholder="e.g. Mantis"></div>
    <!-- inbound fields -->
    <div class="ib-fields">
      <div class="field" id="evPOField"><label>PO number(s) <span style="color:var(--txt3)">(optional)</span></label><input id="evPO" placeholder="e.g. EA 763"></div>
      <div class="field"><label>L1 / L2 / L3 hours</label>
        <div class="hrs3"><input id="evL1" type="number" step="0.01" placeholder="L1"><input id="evL2" type="number" step="0.01" placeholder="L2"><input id="evL3" type="number" step="0.01" placeholder="L3"></div>
      </div>
      <div class="field"><label>Pallets / Weight</label>
        <div class="hrs3" style="grid-template-columns:1fr 1fr"><input id="evPallets" type="number" placeholder="Pallets"><input id="evWeight" type="number" placeholder="Weight"></div>
      </div>
    </div>
    <!-- ob fields -->
    <div class="ob-fields">
      <div class="field"><label>BOL number <span style="color:var(--txt3)">(optional)</span></label><input id="evBOL" placeholder="e.g. BOL-1029"></div>
      <div class="field">
        <label>ARCs on this truck <span style="color:var(--txt3)">— pick from completed / built ARCs</span></label>
        <div id="evTruckArcs" style="border:1px solid var(--line);border-radius:8px;padding:6px;max-height:200px;overflow:auto;background:var(--bg)"></div>
        <div id="evTruckSum" style="font-size:12px;color:var(--txt);margin-top:8px;font-weight:500;padding:7px 10px;background:var(--surface2);border-radius:6px"></div>
      </div>
      <div class="field"><label>Weight <span style="color:var(--txt3)">(optional)</span></label><input id="evWeightOB" type="number" placeholder="Weight" style="width:160px"></div>
      <div class="field" id="evShipWrap">
        <label class="ship-toggle"><input type="checkbox" id="evShipped"><span><b>Mark this truck shipped</b><br><span style="color:var(--txt3);font-size:11.5px">Removes its ARCs from the floor. Uncheck to undo.</span></span></label>
      </div>
      <div class="field"><label>Notes <span style="color:var(--txt3)">(optional)</span></label><textarea id="evNotes" rows="2" placeholder="Notes about this truck (carrier, dock door, special instructions…)"></textarea></div>
      <input type="hidden" id="evPalletsOB">
    </div>
    <div class="modal-actions">
      <button class="icon admin-only" id="evDelete" style="margin-right:auto;color:var(--danger)" title="Delete">Delete</button>
      <button class="act" id="evCancel">Cancel</button>
      <button class="act primary" id="evSave">Save</button>
    </div>
  </div>
</div>

<!-- EVENT DETAIL (read-only, viewers) -->
<div class="overlay" id="evViewOverlay">
  <div class="modal">
    <h3 id="evViewTitle">Event details</h3>
    <div id="evViewBody"></div>
    <div class="modal-actions" style="border-top:none;padding-top:6px">
      <button class="act" id="evViewEdit" style="margin-right:auto;display:none">Edit</button>
      <button class="act primary" id="evViewClose">Close</button>
    </div>
  </div>
</div>

<!-- INBOUND MANUAL MODAL -->
<div class="overlay" id="inOverlay">
  <div class="modal">
    <h3>Add manual inbound row</h3>
    <div class="field"><label>Shipment name</label><input id="inShip" placeholder="e.g. Knuckles"></div>
    <div class="field"><label>PO number(s) <span style="color:var(--txt3)">(optional)</span></label><input id="inPO" placeholder="e.g. EA 758"></div>
    <div class="field"><label>L1 / L2 / L3 hours</label>
      <div class="hrs3"><input id="inL1" type="number" step="0.01" placeholder="L1"><input id="inL2" type="number" step="0.01" placeholder="L2"><input id="inL3" type="number" step="0.01" placeholder="L3"></div>
    </div>
    <div class="field"><label>Pallets / Weight</label>
      <div class="hrs3" style="grid-template-columns:1fr 1fr"><input id="inPallets" type="number" placeholder="Pallets"><input id="inWeight" type="number" placeholder="Weight"></div>
      <div class="hint">No calendar entry needed — this lives in the Inbound Hours table until you schedule it.</div>
    </div>
    <div class="modal-actions">
      <button class="act" id="inCancel">Cancel</button>
      <button class="act primary" id="inSave">Save</button>
    </div>
  </div>
</div>

<!-- SNAPSHOTS MODAL -->
<div class="overlay" id="snapOverlay">
  <div class="modal" style="max-width:560px">
    <h3>📸 Server-side snapshots</h3>
    <p class="note" style="margin-bottom:14px">Automatic point-in-time backups taken every 30 min, kept for 7 days. Pick one to restore your entire app to that exact state. Restoring REPLACES current data.</p>
    <div id="snapList" style="max-height:60vh;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px;background:var(--bg)">Loading...</div>
    <div class="modal-actions" style="border-top:none;padding-top:6px">
      <button class="act" id="snapClose">Close</button>
    </div>
  </div>
</div>
`;
