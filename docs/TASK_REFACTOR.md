# TASK — Convert prototype.ts handlers to use surgical writes from db.ts

## Context

The app currently uses a full-state save pattern: every mutation calls `persist()` which truncates and re-inserts ALL data in every table. This breaks for multi-user — when two clients edit concurrently, they overwrite each other's work.

A new surgical write API was already added to `lib/db.ts` (functions named below). Your job is to wire each handler in `lib/prototype.ts` to call the appropriate surgical function instead of (or in addition to) `persist()`.

**Do not** rewrite working logic. **Do not** restructure files. **Do not** rename variables. Only:
1. Insert calls to surgical db functions immediately after the corresponding in-memory state mutation.
2. Remove the `persist()` call at the end of `renderAll()` (line ~1240).
3. Add a Supabase Realtime subscription in the boot IIFE that triggers a refresh when other clients write.

## Available surgical functions (already in `lib/db.ts`)

```ts
// Events
db.upsertEvent(e: PrototypeEvent, sortOrder?: number): Promise<void>
db.deleteEvent(id: number): Promise<void>
db.upsertEvents(events: PrototypeEvent[]): Promise<void>          // for bulk

// Manual inbound
db.upsertManualInbound(m: ManualInbound, sortOrder?: number): Promise<void>
db.deleteManualInbound(id: number): Promise<void>
db.setManualInboundOrder(orderedIds: number[]): Promise<void>

// Posted rows
db.upsertPostedRow(line: 1|2|3, r: PostedRow, sortOrder: number): Promise<void>
db.deletePostedRow(id: string): Promise<void>
db.deletePostedRowsByArc(ship: string, arc: string): Promise<void>
db.setPostedRowOrder(line: 1|2|3, orderedIds: string[]): Promise<void>
db.renamePostedArc(oldShip, oldArc, newShip, newArc): Promise<void>

// Arc pallets
db.setArcPalletsCount(arcKey: string, pallets: number): Promise<void>
db.deleteArcPalletsByKey(arcKey: string): Promise<void>

// Completed arcs
db.addCompleted(c: CompletedArc, sortOrder: number): Promise<number>   // returns assigned DB id
db.updateCompletedShipped(dbId: number, shipped: boolean, shippedAt: string|null): Promise<void>
db.deleteCompleted(dbId: number): Promise<void>
db.renameCompletedArc(oldShip, oldArc, newShip, newArc, newArcK): Promise<void>

// App state (queue/dock counters)
db.setAppStateFields({queueCount?, queueUpdated?, dockPallets?, dockUpdated?}): Promise<void>

// Realtime
db.subscribeToChanges(onChange: () => void): () => void   // returns unsubscribe
db.getSessionId(): string
```

All return Promises. Call them with `void db.xxx(...)` to fire-and-forget unless you need to await (only the addCompleted return value matters — see below).

## Handlers to convert

For each one, find the indicated line in `lib/prototype.ts` and add the surgical call(s) immediately after the local state mutation. Leave the existing `renderXxx()` and `renderAll()` calls in place.

### 1. Calendar drag-to-reschedule (line ~284)

```ts
if(ev&&cell.dataset.date&&ev.date!==cell.dataset.date){ev.date=cell.dataset.date;persist();renderAll();}
```

Replace `persist()` with:
```ts
void db.upsertEvent(ev);
```

### 2. Event save (`#evSave` handler, line ~518-570)

After `events.push(data)` (new event) OR `Object.assign(ev, data)` (existing event), add:
```ts
const eventToSave = editingEvId ? ev : data;
void db.upsertEvent(eventToSave as db.PrototypeEvent);
```

For the linkedPlanId case (deleting a manual inbound after promoting to calendar): also call `void db.deleteManualInbound(parseInt(linkedPlanId))` and `void db.deleteManualInbound(parseInt(promoteManualId))` where applicable.

For the shipped state sync (lines 559-565 where `completed.forEach` updates shipped state): for each completed record whose shipped changed, call `void db.updateCompletedShipped(c._dbId, c.shipped, c.shippedAt)` if `c._dbId` is defined.

### 3. Event delete (`#evDelete` handler, line ~572)

```ts
$('#evDelete').onclick=()=>{events=events.filter(e=>e.id!==editingEvId);$('#evOverlay').classList.remove('on');renderAll();};
```

Add `void db.deleteEvent(editingEvId);` before `events=events.filter(...)`.

### 4. Event unlink (`#evUnlinkBtn`, line ~574-591)

After modifying `ev` and pushing the new `manualInbound` row, add:
```ts
const newMan = manualInbound[manualInbound.length - 1];
void db.upsertManualInbound(newMan);
void db.upsertEvent(ev);
```

### 5. Dock save (line ~759)

```ts
if(!isNaN(q)){queueCount=q;queueUpdated=getNow().toLocaleString();}
renderDockSummary();persist();
```

Replace `persist()` with:
```ts
void db.setAppStateFields({queueCount, queueUpdated});
```

### 6. ARC pallet count change (line ~799)

```ts
arcPallets[k]=v;
renderArcPallets();renderDockSummary();persist();
```

Replace `persist()` with:
```ts
void db.setArcPalletsCount(k, v);
```

### 7. Posted done toggle (line ~853-870)

After mutation (r.done toggled, possibly completed.push + posted filter), do:
- If row just became done (not undone): `void db.upsertPostedRow(line, r, ...)` — find row's sort_order.
- If the ARC completed (allDone case): 
  - `const dbId = await db.addCompleted(completed[completed.length-1], completed.length-1)`
  - Set `completed[completed.length-1]._dbId = dbId`
  - For each removed posted row: `void db.deletePostedRowsByArc(r.ship, r.arc)` (one call)
- If row was undone (r.done went true → false): `void db.upsertPostedRow(line, r, ...)`

The cleanest way: wrap the whole click handler body in async, await addCompleted, then fire other surgical writes.

### 8. Posted add row (line ~872-881)

After `posted[line].push({id, ship, arc, hrs})`:
```ts
void db.upsertPostedRow(parseInt(line) as 1|2|3, posted[line][posted[line].length-1], posted[line].length-1);
```

### 9. Posted hours edit (line ~884-894)

After `r.hrs=v`:
```ts
const lineNum = parseInt(line) as 1|2|3;
const idx = posted[lineNum].findIndex(x => String(x.id) === String(id));
void db.upsertPostedRow(lineNum, r, idx);
```

### 10. Posted rename (line ~895-926)

After the four migration steps (rename rows, rename completed, migrate arcPallets, migrate truck assignments):
```ts
void db.renamePostedArc(oldShip, oldArc, newShip, newArc);
void db.renameCompletedArc(oldShip, oldArc, newShip, newArc, newKey);
// For arc pallet migrate:
if (arcPallets[newKey] !== undefined) void db.setArcPalletsCount(newKey, arcPallets[newKey]);
if (oldKey !== newKey) void db.deleteArcPalletsByKey(oldKey);
// For each event whose truckArcs changed, upsert:
events.forEach(ev => { if (Array.isArray(ev.truckArcs) && ev.truckArcs.includes(newKey)) void db.upsertEvent(ev); });
```

### 11. Posted drag-reorder (line ~968)

After the splice that reorders the array:
```ts
const lineNum = parseInt(dragLine) as 1|2|3;
const orderedIds = posted[lineNum].map(r => String(r.id));
void db.setPostedRowOrder(lineNum, orderedIds);
```

### 12. Manual inbound drag-reorder (line ~1012)

After the splice:
```ts
const orderedIds = manualInbound.map(m => m.id);
void db.setManualInboundOrder(orderedIds);
```

### 13. Inbound row completed toggle (line ~1066-1073)

```ts
if(kind==='cal'){const ev=events.find(x=>String(x.id)===idRaw);if(ev)ev.completed=chk.checked;}
else{const m=manualInbound.find(x=>String(x.id)===idRaw);if(m)m.completed=chk.checked;}
```

Add inside each branch:
```ts
// cal branch:
if(ev) void db.upsertEvent(ev);
// man branch:
if(m) void db.upsertManualInbound(m);
```

### 14. Inbound delete (line ~1085-1097)

For `kind==='man'`: add `void db.deleteManualInbound(parseInt(idRaw));`
For the calendar delete: `void db.deleteEvent(parseInt(idRaw));`

### 15. Manual inbound save modal (line ~1115-1122)

Replace the end of `$('#inSave').onclick`:
```ts
if(editingManualId){Object.assign(manualInbound.find(m=>String(m.id)===editingManualId),data);}
else{manualInbound.push({id:Date.now(),...data});}
```

After the conditional, find the actual record and upsert:
```ts
const savedM = editingManualId
  ? manualInbound.find(m => String(m.id) === editingManualId)
  : manualInbound[manualInbound.length - 1];
if (savedM) void db.upsertManualInbound(savedM);
```

### 16. Completed undo (line ~1146-1158)

After the splice + posted.push loops:
```ts
if (c._dbId != null) void db.deleteCompleted(c._dbId);
// Re-insert the restored posted rows
c.rows.forEach((row, i) => {
  void db.upsertPostedRow(row.line as 1|2|3, {id: row.id, ship: row.ship, arc: row.arc, hrs: row.hrs}, i);
});
```

### 17. Completed delete (line ~1161-1175)

After splice + delete arcPallets:
```ts
if (c._dbId != null) void db.deleteCompleted(c._dbId);
void db.deleteArcPalletsByKey(k);
```

### 18. Completed pallet count change (line ~1184)

After `arcPallets[k]=v`:
```ts
void db.setArcPalletsCount(k, v);
```

### 19. Completed shipped toggle (line ~1191)

After `completed[i].shipped=chk.checked; completed[i].shippedAt=...`:
```ts
const c = completed[i];
if (c._dbId != null) void db.updateCompletedShipped(c._dbId, !!c.shipped, c.shippedAt ?? null);
```

### 20. syncBidMarker (line ~1077)

`syncBidMarker` runs on every renderAll and mutates events. To avoid writing bid markers to DB and causing churn, **skip the DB write entirely** for `_bid` events. The marker is computed locally; let each client compute its own. Do not change the function — just rely on `upsertEvent` callers to not be invoked for `_bid` events (they aren't currently called from syncBidMarker, so this is already fine).

However, this means historical `_bid` events in the DB might still be there from old saves. The boot sequence already loads them and syncBidMarker strips/recomputes. No action needed beyond not writing new ones.

## Remove persist() from renderAll (line ~1236-1240)

```ts
function renderAll(){
  $('#app').classList.toggle('admin',role==='admin');
  syncBidMarker();
  renderCal();renderDockSummary();renderPosted();renderArcPallets();renderInbound();renderCompleted();
  persist();   // <-- DELETE this line
}
```

`persist()` itself stays defined for use by the Import handler only.

## Add Realtime subscription

In the boot IIFE (around line ~1242-1270), AFTER `renderAll();` and BEFORE the focus/setInterval setup, add:

```ts
// Realtime: when ANY other client writes to ANY table, refresh.
db.subscribeToChanges(() => {
  if (db.isSyncBusy()) return;
  void refreshFromDb();
});
```

The existing focus-poll and 30s interval can stay as belt-and-suspenders.

## Boot persist removal

The boot's `renderAll()` call at line ~1246 used to also persist. Since we removed persist from renderAll, it no longer does. Good — that was the wasteful round-trip.

## Don't touch

- Import handler (line ~1367+): leaves `persist()` and full saveAll as-is. Import is an intentional full wipe.
- Reset button: same.
- syncBidMarker: do not change. Bid markers stay local-computed.
- Tests in `tests/`: should still pass — they don't touch db.

## Verification

After edits:
1. `npm run build` must succeed.
2. `npx vitest run` must pass all 19 tests.
3. `git diff lib/prototype.ts` should be additive in most places (inserting `void db.xxx(...)` calls), with only one line truly removed (`persist()` from renderAll).

## Style

- Use `void db.xxx(...)` for fire-and-forget. Do not `await` unless you genuinely need the return value (only `addCompleted` returns something useful).
- Wrap async-needing handlers (like the Posted done toggle that uses addCompleted's returned id) in `(async () => { ... })()` IIFEs.
- Catch errors silently for now — `void db.xxx(...).catch(e => console.error('surgical save error', e))` if you want belt-and-suspenders.

When done, run build + tests, then stop. Print a summary of what was modified, line count delta, and tests result.
