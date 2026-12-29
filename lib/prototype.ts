// @ts-nocheck
import * as db from './db';
import * as tpole from './tentpole';
import * as LH from './linehours';
import * as LHPO from './poconfirm';
import * as LHSEL from './lhselect';
import * as TPL from './tplinbound';
import * as DUPO from './dupo';
import { planDateWriteThrough } from './eventsync';
import { SCHEDULE as LH_SCHEDULE } from './schedule';
import type { PrototypeState } from './db';

let _initialized = false;

export function initApp(): void {
  if (_initialized) return;
  _initialized = true;

  let dataUpdatedAt: string = new Date(0).toISOString();

// ===== Verified scheduling engine (inlined from tested schedule.js) =====
const M=(h,m=0)=>h*60+m;
const SCHEDULE={
  1:{start:M(7),end:M(16),breaks:[[M(8,20),10],[M(10,20),10],[M(11,30),30],[M(13,50),10]]},
  2:{start:M(7),end:M(16),breaks:[[M(8,20),10],[M(10,20),10],[M(11,30),30],[M(13,50),10]]},
  3:{start:M(7),end:M(16),breaks:[[M(8,20),10],[M(10,20),10],[M(11,30),30],[M(13,50),10]]},
  4:{start:M(7),end:M(16),breaks:[[M(8,20),10],[M(10,20),10],[M(11,30),30],[M(13,50),10]]},
  5:{start:M(7),end:M(13,30),breaks:[[M(9,50),10],[M(11,30),30]]},
};
function advanceWithinDay(cfg,fromMin,workMin){
  if(!cfg)return{finishedMin:null,remainingWork:workMin};
  let clock=Math.max(fromMin,cfg.start),work=workMin;
  const breaks=cfg.breaks.map(([s,d])=>({bStart:s,bEnd:s+d})).sort((a,b)=>a.bStart-b.bStart);
  while(work>0){
    if(clock>=cfg.end)return{finishedMin:null,remainingWork:work};
    const inB=breaks.find(b=>clock>=b.bStart&&clock<b.bEnd);
    if(inB){clock=inB.bEnd;continue;}
    const nb=breaks.find(b=>b.bStart>clock);
    const segEnd=nb?Math.min(nb.bStart,cfg.end):cfg.end;
    const cap=segEnd-clock;
    if(work<=cap)return{finishedMin:clock+work,remainingWork:0};
    work-=cap;clock=segEnd;
  }
  return{finishedMin:clock,remainingWork:0};
}
function fmtClock(min){const h=Math.floor(min/60),m=Math.round(min%60);const ap=h>=12?'PM':'AM';const h12=h%12===0?12:h%12;return h12+':'+String(m).padStart(2,'0')+' '+ap;}
function calcFinish(now,hoursNeeded,maxDays=60){
  let work=Math.round(hoursNeeded*60);
  if(work<=0)return{finish:new Date(now),label:'Complete',daysOut:0};
  const cur=new Date(now);let startMin=cur.getHours()*60+cur.getMinutes();
  for(let d=0;d<maxDays;d++){
    const cfg=SCHEDULE[cur.getDay()];
    if(cfg){
      const from=d===0?startMin:cfg.start;
      const{finishedMin,remainingWork}=advanceWithinDay(cfg,from,work);
      if(finishedMin!==null){
        const f=new Date(cur);f.setHours(0,0,0,0);f.setMinutes(finishedMin);
        return{finish:f,label:fmtClock(finishedMin),daysOut:d};
      }
      work=remainingWork;
    }
    cur.setDate(cur.getDate()+1);cur.setHours(0,0,0,0);startMin=0;
  }
  return{finish:null,label:'beyond horizon',daysOut:maxDays};
}

// ===== Seed data (real numbers from screenshots) =====
const today=new Date();
const iso=d=>d.toISOString().slice(0,10);
const addDays=(base,n)=>{const d=new Date(base);d.setDate(d.getDate()+n);return iso(d);};

let events=[
  {id:1,type:'inbound',ship:'Cyclops',po:'EA 757',l1:4.38,l2:15.9,l3:3.26,pallets:null,weight:null,date:addDays(today,1)},
  {id:2,type:'inbound',ship:'Moon Knight',po:'KLN 760 + Tuffy\'s 761',l1:10.28,l2:9.24,l3:6.58,date:addDays(today,2)},
  {id:3,type:'inbound',ship:'Namor',po:'KLN 759',l1:13.13,l2:7.13,l3:8.5,date:addDays(today,2)},
  {id:4,type:'ib_tent',ship:'Mantis',po:'EA 763',l1:11.06,l2:11.77,l3:3.44,date:addDays(today,4)},
  {id:5,type:'ib_tent',ship:'Mantis',po:'ILLY 770 PT.1',l1:0,l2:0,l3:15.63,date:addDays(today,4)},
  {id:6,type:'ib_tent',ship:'Mantis',po:'ILLY 770 PT.2',l1:0,l2:0,l3:4.06,date:addDays(today,4)},
  {id:7,type:'ob_tent',ship:'Truck A',bol:'BOL-1029',pallets:14,weight:18400,notes:'SCK4, FTW1, AVP1',date:addDays(today,1)},
  {id:8,type:'ob_sched',ship:'Truck B',bol:'BOL-1030',pallets:22,weight:26100,notes:'MDW2, RDU2',date:addDays(today,3)},
];
// manual inbound (no calendar placement / no PO)
let manualInbound=[
  {id:101,ship:'Knuckles',po:'RTS',l1:1.02,l2:1.89,l3:0.03,pallets:6,weight:3200},
  {id:102,ship:'Knuckles',po:'EA 758',l1:4.81,l2:15.03,l3:2.01,pallets:18,weight:12400},
];
// posted per-line tracker (Line1=L1, Line2=L2, Line3=L3)
let posted={
  1:[{id:'p1',ship:'Storm',arc:'AVP1',hrs:0.38,pallets:10.22},{id:'p2',ship:'Storm',arc:'FTW1',hrs:4.77,pallets:8.54},{id:'p3',ship:'She-Ra',arc:'SCK4',hrs:2.34,pallets:3.77},{id:'p4',ship:'She-Ra',arc:'FTW1',hrs:1.77,pallets:2.67},{id:'p5',ship:'She-Ra',arc:'AVP1',hrs:3.08,pallets:5.48},{id:'p6',ship:'She-Ra',arc:'MDW2',hrs:2.5,pallets:3.74},{id:'p7',ship:'She-Ra',arc:'RDU2',hrs:1.93,pallets:2.91}],
  2:[{id:'p8',ship:'She-Ra',arc:'SCK4',hrs:0.35,pallets:3.77},{id:'p9',ship:'She-Ra',arc:'FTW1',hrs:2.78,pallets:2.67},{id:'p10',ship:'She-Ra',arc:'AVP1',hrs:3.08,pallets:5.48},{id:'p11',ship:'She-Ra',arc:'MDW2',hrs:3.32,pallets:3.74},{id:'p12',ship:'She-Ra',arc:'RDU2',hrs:2.93,pallets:2.91},{id:'p13',ship:'She-Ra',arc:'GEU3',hrs:0.98,pallets:0.46}],
  3:[{id:'p14',ship:'Thanos',arc:'FTW1',hrs:1.57,pallets:4.95},{id:'p15',ship:'Thanos',arc:'FWA4',hrs:2.58,pallets:4.86},{id:'p16',ship:'She-Ra',arc:'SCK4',hrs:1.59,pallets:3.77},{id:'p17',ship:'She-Ra',arc:'FTW1',hrs:1.16,pallets:2.67},{id:'p18',ship:'She-Ra',arc:'AVP1',hrs:2.29,pallets:5.48},{id:'p19',ship:'She-Ra',arc:'MDW2',hrs:1.48,pallets:3.74},{id:'p20',ship:'She-Ra',arc:'RDU2',hrs:1.28,pallets:2.91},{id:'p21',ship:'She-Ra',arc:'GEU3',hrs:0.41,pallets:0.46},{id:'p22',ship:'Winston',arc:'SCK8',hrs:0.63,pallets:0.63},{id:'p23',ship:'Winston',arc:'TCY1',hrs:0.31,pallets:0.31}],
};
let dockPallets=6.86, dockUpdated=null, queueCount=14, queueUpdated=null;
// Pallets belong to the whole ARC (shipment+arc), not a single line. Keyed map avoids double-counting.
const arcKey=(ship,arc)=>`${(ship||'').trim()}|${(arc||'').trim()}`;
const TRUCK_PALLET_TARGET=28;  // pallets — comfortable max per truck
const TRUCK_PALLET_MAX=30;     // pallets — hard ceiling; over this is too many
// Within-day event sort priority (lower = higher on the tile / list).
const evRankFor=e=>{
  if(e.type==='tentpole')return -1;  // spans the whole range — always leads the day
  if(e.type==='shipment')return 0;
  if(e._bid)return 1;
  return {inbound:2,ob_sched:3,ib_tent:4,ob_tent:5}[e.type]??6;
};
// Category icons — meaning carried by shape, not just color (color-blind friendly).
// ▼ inbound (arriving) · ▲ outbound (leaving) · ◆ shipment (in-house) · ● bid reminder
const TYPE_ICON={inbound:'▼',ib_tent:'▽',ob_sched:'▲',ob_tent:'△',shipment:'◆',tentpole:'◈'};
const iconFor=e=>e._bid?'●':(TYPE_ICON[e.type]||'');
let arcPallets={};
// seed: collect pallet value from each unique ARC once (the seed rows still carry .pallets; migrate then strip)
[1,2,3].forEach(line=>posted[line].forEach(r=>{
  const k=arcKey(r.ship,r.arc);
  if(arcPallets[k]==null && r.pallets!=null) arcPallets[k]=r.pallets;
  delete r.pallets; // pallets no longer live on the row
}));
const getArcPallets=(ship,arc)=>arcPallets[arcKey(ship,arc)]||0;
let completed=[];
let role='admin', calRef=new Date(today.getFullYear(),today.getMonth(),1), editingEvId=null;
// Shared across every browser (app_state.show_hours_tracker). OFF = calendar only.
let showHoursTracker=false;
let promoteManualId=null;
let linkedPlanId=null;
let editingTruckArcs=[];  // ARC keys selected onto the truck while editing an outbound event
let dragActive=false, dragLine=null, dragId=null;
let nowOverride=null; // for live clock; null=real time

// ===== Line Hours tab state (separate tables — supabase/04_line_hours.sql) =====
let lhItems=[];
let lhPeople=[];
let lhBlackouts=[];
let lhAvailable=false;      // false until loadLineHours() confirms the tables exist
let lhMonthRef=null;        // {year,month} shown on the Line Hours calendar; null = this month
let lhEditingAs='';         // not persisted — just stamps updatedBy on this browser's edits
function tplEditor(){return lhEditingAs||'Calendar';} // 3PL edits: same stamp rule as Line Hours drags
let lhFocusId=null;         // id of the shipment focused on the calendar (null = none); keyed by item id so it survives re-renders
// True once we've seen evidence supabase/08_po_status.sql hasn't been run yet (a loaded row
// lacking the po_status key, or a save that had to retry without it) — disables the Arrival
// status control in the edit dialog with a hint, rather than silently failing to save it.
let lhPoStatusMissing=false;
// Same idea for supabase/09_hold_until.sql — true once a loaded row lacks the hold_until key,
// or a hold save had to retry (really: fail) without it.
let lhHoldMissing=false;
// ===== Drag-select hour tiles + Sum bar (view-only — no Supabase writes) =====
let lhSelected=new Set();       // Set<LHSEL.SelKey>, keys are `${itemId}:${line}`
let lhSelAnchor=null;           // {itemId,line} — the last plain-clicked/drag-started tile; shift-click extends from here
let lhDragging=false;
let lhPendingStart=null;        // {tile,x,y,el} — mousedown landed on an hours input; becomes a real drag only once the pointer leaves that tile or travels far enough while the button is held

// ===== 3PL Inbound tab state (separate tables — supabase/12_tpl_inbound.sql) =====
// Edit access same as the rest of the app (not admin-gated) — spec has no admin/viewer split
// for this tab, same carve-out as Line Hours.
let tplItems=[];
let tplLocations=[];
let tplAvailable=false;    // false until loadTplInbound() confirms the tables exist
let tplRef=new Date(today.getFullYear(),today.getMonth(),today.getDate());
let tplView='month';       // 'month' | 'week'
let tplHiddenLocations=new Set();  // legend click toggles a code in/out — view filter only, never persisted
let tplEditingPo=null;
let tplEditingLegendCode=null;
// ===== Add-event popup (new row by hand) state =====
let tplAddExistingItem=null;  // the already-loaded tplItems row matching the typed PO#, or null
let tplAddLookupTimer=null;   // debounce handle for the ~300ms-after-typing PO-info lookup
let tplAddLookupSeq=0;        // guards a slow lookupPo() response against a PO# typed after it fired
// Free-text search (TASK.md): view-only filter, never persisted — a reload always starts empty.
let tplFilter={q:''};
let tplResultsDismissed=false;  // outside click hid the dropdown without clearing the query
// ===== Duplicate-PO flag (TASK.md: a PO shouldn't be on both the ARC calendar and 3PL Inbound) =====
// Pure matching lives in lib/dupo.ts; recomputed from the live `events`/`tplItems` arrays on every
// renderAll() so the flag disappears the moment either side is fixed — no persisted state, no writes.
let dupPoEntries=[];           // DUPO.DuplicatePo[] for the current render
let dupEventPoMap=new Map();   // event object -> array of duplicated PO strings it carries
let dupTplPoMap=new Map();     // tpl item object -> array of duplicated PO strings (always length 1)
let dupCalTooltipByPo=new Map();  // po -> tooltip text for the calendar event's ⚠ badge
let dupTplTooltipByPo=new Map();  // po -> tooltip text for the 3PL chip's ⚠ badge
// ===== Line Hours archive (supabase/13_lh_archive.sql) — read-only + restore, never a delete.
// Loaded lazily (only when the Archive panel is opened), never on page load — see
// lhOpenArchive. An empty/missing array is shown as "nothing archived yet", never an error.
let lhArchiveItems=[];
let lhArchiveOpen=false;
let lhArchiveQuery='';

const $=s=>document.querySelector(s);
const $$=s=>document.querySelectorAll(s);
const fmtNum=n=>n==null?'':(Math.round(n*100)/100).toString();
const escH=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

// ===== Clock =====
function getNow(){return nowOverride||new Date();}
function isTypingPosted(){
  const a=document.activeElement;
  if(a&&(a.dataset.addShip!==undefined||a.dataset.addArc!==undefined||a.dataset.addHrs!==undefined||a.dataset.addPal!==undefined||a.dataset.hrs!==undefined||a.dataset.pal!==undefined))return true;
  if(a&&(a.id==='queueIn'||a.dataset.arcpal!==undefined))return true;
  return [...$$('[data-add-ship],[data-add-arc],[data-add-hrs],[data-add-pal]')].some(i=>i.value.trim()!=='');
}
function isTypingLH(){
  const a=document.activeElement;
  return !!(a&&a.closest&&(a.closest('#lhItemsTbl')||a.closest('#lhNamesOverlay')));
}
function tickClock(){
  const n=getNow();
  $('#clockT').textContent=n.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',second:'2-digit'});
  $('#clockD').textContent=n.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'});
  if($('#panel-posted').classList.contains('on')&&!isTypingPosted()&&!dragActive){renderDockSummary();renderPosted();}
  if($('#panel-linehours').classList.contains('on')&&lhAvailable)renderLineHoursCalendar();
}
setInterval(tickClock,1000);

// ===== Role =====
$('#roleToggle').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  role=b.dataset.role;
  $$('#roleToggle button').forEach(x=>x.classList.toggle('on',x===b));
  $('#app').classList.toggle('admin',role==='admin');
  if(role!=='admin'){
    if($('#panel-completed').classList.contains('on'))switchTab('cal');
    ['#evOverlay','#inOverlay'].forEach(s=>$(s).classList.remove('on')); // close any open edit form
  }
  renderAll();
});

// ===== Shared "Show hours tracker" toggle =====
// One app-wide value in app_state — flipping it hides/reveals the Posted Hours,
// Inbound Hours, ARC Pallets and Completed ARCs panels for EVERYONE, not just this
// browser. Other tabs pick the change up on their next 10s poll.
function applyHoursTracker(){
  const app=$('#app'); if(!app)return;
  app.classList.toggle('hours-off',!showHoursTracker);
  const ck=$('#hoursToggleCk'); if(ck)ck.checked=showHoursTracker;
  if(!showHoursTracker){
    const open=$('#tabs button.on');
    if(open&&open.dataset.tab!=='cal')switchTab('cal');
  }
}
$('#hoursToggleCk')?.addEventListener('change',e=>{
  showHoursTracker=e.target.checked;
  applyHoursTracker();
  db.setShowHoursTracker(showHoursTracker).catch(err=>{
    // eslint-disable-next-line no-console
    console.error('setShowHoursTracker failed',err);
    alert('Could not save this setting for everyone. If the site was just deployed, supabase/03_show_hours_tracker.sql may not have been run yet — your view changed locally only.');
  });
});

// ===== Tabs =====
function switchTab(t){
  if(!showHoursTracker&&t!=='cal'&&t!=='linehours'&&t!=='tpl')t='cal';  // the ops tabs don't exist while the tracker is hidden; Line Hours and 3PL Inbound are their own tabs, not gated by it
  armedDel=null;  // clear any pending delete confirmation when leaving the tab
  $$('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));
  $$('.panel').forEach(p=>p.classList.remove('on'));
  $('#panel-'+t).classList.add('on');
  renderAll();
}
$('#tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)switchTab(b.dataset.tab);});

// ===== Calendar =====
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const TYPE_LABEL={inbound:'Inbound Scheduled',ib_tent:'Inbound Tentative',ob_tent:'Outbound Tentative',ob_sched:'Outbound Scheduled',shipment:'Shipment',tentpole:'Tent Pole'};
// Inbound-class types carry L1/L2/L3 build hours and flow into Posted hours / the pallet pipeline.
// "Shipment" is in-house inventory that's already on-site but still needs building — same math as inbound.
const isInboundType=t=>t==='inbound'||t==='ib_tent'||t==='shipment';
// Calendar filter state: which categories show, whether shipped trucks show, and a text query.
const calFilter={cats:new Set(['inbound','ib_tent','ob_sched','ob_tent','shipment','tentpole','_bid']),showShipped:true,q:''};
function passesFilter(e){
  const cat=e._bid?'_bid':e.type;
  if(!calFilter.cats.has(cat))return false;
  if(!calFilter.showShipped&&!isInboundType(e.type)&&e.shipped)return false;
  if(calFilter.q){
    const q=calFilter.q.toLowerCase();
    const hay=[e.ship,e.po,e.arc,...(e.truckArcs||[])].filter(Boolean).join(' ').toLowerCase();
    if(!hay.includes(q))return false;
  }
  return true;
}
function renderCal(){
  $('#dowRow').innerHTML=DOW.map(d=>`<div class="dow">${d}</div>`).join('');
  $('#calMonth').textContent=MONTHS[calRef.getMonth()]+' '+calRef.getFullYear();
  const first=new Date(calRef.getFullYear(),calRef.getMonth(),1);
  const start=new Date(first);start.setDate(1-first.getDay());
  // Tent poles span a range, so they're resolved once for the whole grid rather than
  // per-day. Colors are assigned globally so a pole keeps one color across every cell,
  // and two poles that share any day never share a color.
  const tentPoles=events.filter(e=>passesFilter(e)).map(e=>tpole.toTentPole(e)).filter(Boolean);
  const tpColors=tpole.assignTentPoleColors(tentPoles);
  let html='';
  for(let i=0;i<42;i++){
    const d=new Date(start);d.setDate(start.getDate()+i);
    const ds=iso(d);
    const dim=d.getMonth()!==calRef.getMonth();
    const isToday=ds===iso(today);
    // Tent poles draw as strips, never as tiles — same predicate as toTentPole so a
    // legacy row flagged only by is_tent_pole doesn't slip through as a tile too.
    const dayEvents=events.filter(e=>e.date===ds&&!tpole.toTentPole(e)&&passesFilter(e)).slice().sort((a,b)=>evRankFor(a)-evRankFor(b));
    const dayPoles=tpole.polesForDate(tentPoles,ds);
    const stripsHtml=dayPoles.length?`<div class="tp-strips">${dayPoles.map(tp=>{
      const cont=tp.start!==ds;  // continuation day — same color, dialled back
      const range=`${tp.start} → ${tp.end}`;
      return `<div class="tp-strip tp-c${tpColors[tp.id]??0}${cont?' tp-cont':''}" data-tp="${tp.id}" title="Tent Pole: ${escH(tp.name)} · ${range}${tp.cutoff?' · cut-off '+tp.cutoff:''}">${cont?'':'◈ '}${escH(tp.name)}</div>`;
    }).join('')}</div>`:'';
    const cutoffHtml=tentPoles.filter(tp=>tp.cutoff===ds).map(tp=>
      `<div class="tp-cutoff" data-tp="${tp.id}" title="${escH(tp.name)} — Amazon cut-off, tent pole starts ${tp.start}">${escH(tpole.cutoffLabel(tp.cutoff,tp.start))}</div>`
    ).join('');
    html+=`<div class="cell ${dim?'dim':''} ${isToday?'today':''}" data-date="${ds}">
      ${stripsHtml}
      <div class="dnum">${d.getDate()}</div>
      ${cutoffHtml}
      ${dayEvents.map(e=>{
        const isIB=isInboundType(e.type);
        const label=(isIB&&e.type!=='shipment')?((e.po&&e.po.trim())||e.ship||TYPE_LABEL[e.type]):(e.ship||TYPE_LABEL[e.type]);
        const shippedCls=(!isIB&&e.shipped)?' shipped':'';
        const shipMark=(!isIB&&e.shipped)?'✓ ':'';
        const shipTitle=(!isIB&&e.shipped)?` · Shipped${e.shippedAt?' '+e.shippedAt:''}`:'';
        const dragAttr=(role==='admin'&&!e._bid)?'draggable="true" data-draggable="1"':'';
        const dupBadge=dupPoBadgeHtml(dupEventPoMap.get(e),dupCalTooltipByPo);
        return `<div class="ev ${e._bid?'bid':e.type}${shippedCls}" data-ev="${e.id}" ${dragAttr} title="${e._bid?'Reminder':TYPE_LABEL[e.type]}: ${e.ship||''}${(isIB&&e.type!=='shipment'&&e.po)?' · PO '+e.po:''}${shipTitle}"><span class="ev-ic">${iconFor(e)}</span>${shipMark}${label}${dupBadge}</div>`;
      }).join('')}
    </div>`;
  }
  $('#calGrid').innerHTML=html;
}
$('#prevM').onclick=()=>{calRef.setMonth(calRef.getMonth()-1);renderCal();};
$('#nextM').onclick=()=>{calRef.setMonth(calRef.getMonth()+1);renderCal();};
$('#todayBtn').onclick=()=>{calRef=new Date(today.getFullYear(),today.getMonth(),1);renderCal();};
$('#calGrid').addEventListener('click',e=>{
  const tpEl=e.target.closest('[data-tp]');
  if(tpEl){openEventView(+tpEl.dataset.tp);return;}
  const evEl=e.target.closest('.ev');
  if(evEl){const id=+evEl.dataset.ev;role==='admin'?openEvent(id):openEventView(id);return;}
  if(role!=='admin')return;
  const cell=e.target.closest('.cell');
  if(cell)openEvent(null,cell.dataset.date);
});
$('#addEventBtn').onclick=()=>openEvent(null,iso(today));

// ===== Calendar filters =====
function syncFilterBtnLabel(){
  const allCats=['inbound','ib_tent','ob_sched','ob_tent','shipment','tentpole','_bid'];
  const allOn=allCats.every(c=>calFilter.cats.has(c));
  $('#fReset').textContent = allOn ? 'clear' : 'check all';
}
$('#calFilters').addEventListener('click',e=>{
  const cat=e.target.closest('[data-fcat]');
  if(cat){
    const c=cat.dataset.fcat;
    if(calFilter.cats.has(c))calFilter.cats.delete(c);else calFilter.cats.add(c);
    cat.classList.toggle('on');syncFilterBtnLabel();renderCal();return;
  }
  const hs=e.target.closest('[data-fhideshipped]');
  if(hs){
    calFilter.showShipped=!calFilter.showShipped;
    hs.classList.toggle('on',calFilter.showShipped);
    hs.textContent=calFilter.showShipped?'Show shipped':'Hide shipped';
    renderCal();return;
  }
  if(e.target.id==='fReset'){
    const allCats=['inbound','ib_tent','ob_sched','ob_tent','shipment','tentpole','_bid'];
    const allOn=allCats.every(c=>calFilter.cats.has(c));
    if(allOn){
      // everything's on → turn all categories OFF so you can pick just a few
      calFilter.cats=new Set();
      $$('#calFilters .fchip[data-fcat]').forEach(ch=>ch.classList.remove('on'));
    } else {
      // something's filtered → restore all ON (and clear search)
      calFilter.cats=new Set(allCats);
      calFilter.q='';$('#calSearch').value='';
      $$('#calFilters .fchip[data-fcat]').forEach(ch=>ch.classList.add('on'));
    }
    e.target.textContent = allOn ? 'check all' : 'clear';
    renderCal();
    syncFilterBtnLabel();
  }
});
$('#calSearch').addEventListener('input',e=>{calFilter.q=e.target.value.trim();renderCal();});

// ===== Drag an event tile to another day to reschedule (admin only) =====
let dragEvId=null;
$('#calGrid').addEventListener('dragstart',e=>{
  if(role!=='admin')return;
  const tile=e.target.closest('.ev[data-draggable]');
  if(!tile){e.preventDefault();return;}
  dragEvId=+tile.dataset.ev;
  e.dataTransfer.effectAllowed='move';
  try{e.dataTransfer.setData('text/plain',String(dragEvId));}catch(_){}
  tile.style.opacity='.4';
});
$('#calGrid').addEventListener('dragend',e=>{
  const tile=e.target.closest('.ev');if(tile)tile.style.opacity='';
  $$('.cell.drop-target').forEach(c=>c.classList.remove('drop-target'));
});
$('#calGrid').addEventListener('dragover',e=>{
  if(role!=='admin'||dragEvId==null)return;
  const cell=e.target.closest('.cell');if(!cell)return;
  e.preventDefault();e.dataTransfer.dropEffect='move';
  $$('.cell.drop-target').forEach(c=>{if(c!==cell)c.classList.remove('drop-target');});
  cell.classList.add('drop-target');
});
$('#calGrid').addEventListener('drop',e=>{
  if(role!=='admin'||dragEvId==null)return;
  const cell=e.target.closest('.cell');if(!cell)return;
  e.preventDefault();
  const ev=events.find(x=>x.id===dragEvId);
  if(ev&&cell.dataset.date&&ev.date!==cell.dataset.date){
    const beforeEv={type:ev.type,date:ev.date,ship:ev.ship,po:ev.po};
    ev.date=cell.dataset.date;
    void db.upsertEvent(ev);
    void lhHandleEventDateWriteThrough(beforeEv,ev);
    renderAll();
  }
  dragEvId=null;
});

// ===== Event modal =====
function syncTypeFields(){
  const t=$('#evType').value;
  const isTP=t==='tentpole';
  const isIB=!isTP&&isInboundType(t);
  const isOB=!isTP&&!isIB;
  $$('.ib-fields').forEach(x=>x.style.display=isIB?'block':'none');
  $$('.ob-fields').forEach(x=>x.style.display=isOB?'block':'none');
  $$('.tp-fields').forEach(x=>x.style.display=isTP?'block':'none');
  if(isOB)renderTruckArcPicker();
  $('#evDateLbl').textContent=isTP?'Start date':'Date';
  $('#evShipLbl').textContent=isTP?'Tent pole name':(isIB?'Shipment name':'Truck name');
  $('#evShip').placeholder=isTP?'e.g. Black Friday':(isIB?'e.g. Mantis':'e.g. Truck A');
  const swatchVar={inbound:'--inbound',ib_tent:'--ib-tent',ob_tent:'--ob-tent',ob_sched:'--ob-sched',shipment:'--shipment',tentpole:'--tp0'}[t];
  $('#evTypeSwatch').style.background=`var(${swatchVar})`;
  updateLinkField(isIB);
  if(isTP)validateTpFields();else showTpMsg('');
}

// ===== Tent pole dialog helpers =====
function showTpMsg(text,kind){
  const box=$('#evTpMsg'); if(!box)return;
  if(!text){box.style.display='none';box.textContent='';return;}
  const isErr=kind==='error';
  box.style.display='block';
  box.style.background=isErr?'rgba(239,68,68,.12)':'rgba(245,158,11,.12)';
  box.style.border=`0.5px solid ${isErr?'var(--danger)':'var(--warn)'}`;
  box.style.color=isErr?'#fca5a5':'#fcd88a';
  box.textContent=(isErr?'⚠ ':'')+text;
}
// Live feedback while the dates are being picked. Returns the validation result so
// the save handler can reuse it (errors block, warnings don't).
function validateTpFields(){
  const v=tpole.validateTentPole({
    name:$('#evShip').value.trim(),
    start:$('#evDate').value,
    end:$('#evEndDate').value,
    cutoff:$('#evCutoffDate').value||null,
  });
  if(v.error)showTpMsg(v.error,'error');
  else if(v.warning)showTpMsg(v.warning,'warn');
  else showTpMsg('');
  return v;
}
['#evDate','#evEndDate','#evCutoffDate'].forEach(sel=>{
  $(sel)?.addEventListener('change',()=>{ if($('#evType').value==='tentpole')validateTpFields(); });
});
function updateLinkField(isIB){
  // Show the "link existing plan" picker only for inbound categories, only when promoting isn't active,
  // only when there are manual plans available, and only if this event isn't already linked.
  const alreadyLinked=editingEvId && (events.find(e=>e.id===editingEvId)||{}).linkedFrom;
  const avail=manualInbound.filter(m=>!m.completed);
  const show=isIB && !promoteManualId && !alreadyLinked && avail.length>0;
  $('#evLinkField').style.display=show?'block':'none';
  if(!show){linkedPlanId=null;$('#evLinkPlan').value='';return;}
  if(show){
    const cur=$('#evLinkPlan').value;
    $('#evLinkPlan').innerHTML='<option value="">— none —</option>'+
      avail.map(m=>`<option value="${m.id}">${m.ship||'(no name)'}${m.po?' · '+m.po:''} — L1 ${fmtNum(m.l1||0)} / L2 ${fmtNum(m.l2||0)} / L3 ${fmtNum(m.l3||0)}</option>`).join('');
    if(avail.some(m=>String(m.id)===cur))$('#evLinkPlan').value=cur;
  }
}
$('#evLinkPlan').addEventListener('change',e=>{
  const id=e.target.value;
  if(!id){linkedPlanId=null;return;}
  const m=manualInbound.find(x=>String(x.id)===id);
  if(!m)return;
  linkedPlanId=id;
  $('#evShip').value=m.ship||'';
  $('#evPO').value=m.po||'';
  $('#evL1').value=fmtNum(m.l1);$('#evL2').value=fmtNum(m.l2);$('#evL3').value=fmtNum(m.l3);
  $('#evPallets').value=m.pallets!=null?m.pallets:'';
  $('#evWeight').value=m.weight!=null?m.weight:'';
});
$('#evType').addEventListener('change',syncTypeFields);
function setObOptions(visible){
  // Promoting a manual inbound row can only produce an inbound-class event, so the
  // outbound and tent pole categories are taken off the menu.
  $$('#evType .ob-opt').forEach(o=>{o.hidden=!visible;o.disabled=!visible;});
  const tp=$('#evType option[value="tentpole"]');
  if(tp){tp.hidden=!visible;tp.disabled=!visible;}
}
// Build the checklist of completed ARCs available to load on THIS truck.
// Shows: ARCs not on any truck (available) + ARCs already on this truck (so you can uncheck).
function renderTruckArcPicker(){
  const box=$('#evTruckArcs'); if(!box)return;
  const onThis=new Set(editingTruckArcs);
  const seen=new Set(); const cands=[];
  // 1) completed (built) ARCs — available, or already on this truck
  completed.forEach(c=>{
    const k=arcKey(c.ship,c.arc);
    if(seen.has(k))return; seen.add(k);
    const other=assignedToTruckOther(c.ship,c.arc,editingEvId);
    if(c.shipped&&!onThis.has(k))return;
    if(other&&!onThis.has(k))return;
    cands.push({k,ship:c.ship,arc:c.arc,pal:arcPallets[k]||0,building:false});
  });
  // 2) still-building ARCs — selectable for planning; flagged building
  const bld=buildingArcs();
  Object.entries(bld).forEach(([k,b])=>{
    if(seen.has(k))return; seen.add(k);
    const other=assignedToTruckOther(b.ship,b.arc,editingEvId);
    if(other&&!onThis.has(k))return;  // planned on another truck
    cands.push({k,ship:b.ship,arc:b.arc,pal:arcPallets[k]||0,building:true,finish:b.finish});
  });
  if(!cands.length){box.innerHTML=`<div style="color:var(--txt3);font-size:12px">No ARCs available. Add ARCs in the Posted tab first.</div>`;$('#evTruckSum').textContent='';return;}
  // Selected (on this truck) float to the top for visibility; stable within each group.
  cands.sort((a,b)=>{const av=onThis.has(a.k)?0:1, bv=onThis.has(b.k)?0:1; return av-bv;});
  box.innerHTML=cands.map(c=>{
    const finTxt=c.building&&c.finish?` <span class="ta-building">building · ${c.finish.toLocaleDateString('en-US',{month:'short',day:'numeric'})}</span>`:'';
    return `<label class="truck-arc-row ${onThis.has(c.k)?'on':''} ${c.building?'building':''}">
    <input type="checkbox" data-truck-arc="${c.k}" ${onThis.has(c.k)?'checked':''}>
    <span class="ta-name">${c.ship} <span style="color:var(--txt3)">${c.arc}</span>${finTxt}</span>
    <span class="ta-pal">${fmtNum(c.pal)} pal</span>
  </label>`;}).join('');
  updateTruckSum();
}
// Split the selected ARCs into ready (completed) vs building (planned) for the summary.
function updateTruckSum(){
  const completedKeys=new Set(completed.map(c=>arcKey(c.ship,c.arc)));
  let ready=0, readyN=0, planned=0, plannedN=0;
  editingTruckArcs.forEach(k=>{
    const pal=arcPallets[k]||0;
    if(completedKeys.has(k)){ready+=pal;readyN++;}
    else{planned+=pal;plannedN++;}
  });
  ready=Math.round(ready*100)/100; planned=Math.round(planned*100)/100;
  const totalPal=Math.round((ready+planned)*100)/100;
  let txt;
  if(!editingTruckArcs.length){txt='No ARCs selected yet — check the boxes above to load this truck.';}
  else{
    txt=`${readyN} ready · ${fmtNum(ready)} pallets`;
    if(plannedN)txt+=`  ·  ${plannedN} still building · ${fmtNum(planned)} planned`;
  }
  const [cap,capColor,capLbl]=truckPalletStatus(totalPal);
  let warn='';
  if(editingTruckArcs.length&&cap==='over')warn=`<div style="margin-top:6px;color:${capColor};font-weight:600;font-size:11.5px">⚠ ${fmtNum(totalPal)} pallets — over the ${TRUCK_PALLET_MAX}-pallet truck cap</div>`;
  else if(editingTruckArcs.length&&cap==='full')warn=`<div style="margin-top:6px;color:${capColor};font-size:11.5px">${fmtNum(totalPal)} pallets — near truck capacity (${TRUCK_PALLET_TARGET}–${TRUCK_PALLET_MAX})</div>`;
  $('#evTruckSum').innerHTML=txt+warn;
}
// is this ARC on a truck OTHER than the one we're editing?
function assignedToTruckOther(ship,arc,exceptId){
  const k=arcKey(ship,arc);
  for(const e of events){
    if(e.id===exceptId)continue;
    if(e.truckArcs&&e.truckArcs.includes(k)&&!e.shipped)return e.ship||'truck';
  }
  return null;
}
$('#evTruckArcs')?.addEventListener('change',e=>{
  const c=e.target.closest('[data-truck-arc]'); if(!c)return;
  const k=c.dataset.truckArc;
  if(c.checked){if(!editingTruckArcs.includes(k))editingTruckArcs.push(k);}
  else{editingTruckArcs=editingTruckArcs.filter(x=>x!==k);}
  const row=c.closest('.truck-arc-row'); if(row)row.classList.toggle('on',c.checked);
  updateTruckSum();
});
function openEvent(id,date){
  promoteManualId=null;
  linkedPlanId=null;
  $('#evLinkPlan').value='';
  setObOptions(true);
  editingEvId=id;
  const ev=id?events.find(e=>e.id===id):null;
  $('#evTitle').textContent=id?'Edit event':'Add event';
  $('#evType').value=ev?ev.type:'ib_tent';
  $('#evDate').value=ev?ev.date:(date||iso(today));
  $('#evShip').value=ev?(ev.ship||''):'';
  $('#evPO').value=ev?(ev.po||''):'';
  $('#evL1').value=ev?fmtNum(ev.l1):'';$('#evL2').value=ev?fmtNum(ev.l2):'';$('#evL3').value=ev?fmtNum(ev.l3):'';
  $('#evPallets').value=ev&&ev.pallets!=null?ev.pallets:'';$('#evWeight').value=ev&&ev.weight!=null?ev.weight:'';
  $('#evBOL').value=ev?(ev.bol||''):'';
  $('#evPalletsOB').value=ev&&ev.pallets!=null?ev.pallets:'';$('#evWeightOB').value=ev&&ev.weight!=null?ev.weight:'';
  $('#evNotes').value=ev?(ev.notes||''):'';
  $('#evEndDate').value=ev&&ev.endDate?ev.endDate:'';
  $('#evCutoffDate').value=ev&&ev.cutoffDate?ev.cutoffDate:'';
  showTpMsg('');
  editingTruckArcs = ev&&Array.isArray(ev.truckArcs) ? ev.truckArcs.slice() : [];
  $('#evShipped').checked = !!(ev&&ev.shipped);
  renderTruckArcPicker();
  $('#evDelete').style.display=id?'block':'none';
  if(ev&&ev.linkedFrom){
    $('#evLinkedText').textContent=`Linked from plan: ${ev.linkedFrom} (merged into this event)`;
    $('#evLinkedBanner').style.display='flex';
  }else{
    $('#evLinkedBanner').style.display='none';
  }
  syncTypeFields();
  $('#evOverlay').classList.add('on');
}
function openEventView(id){
  const ev=events.find(e=>e.id===id);if(!ev)return;
  const tp=tpole.toTentPole(ev);
  if(tp){openTentPoleView(ev,tp);return;}
  $('#evViewEdit').style.display='none';
  const isIB=isInboundType(ev.type);
  const dateStr=ev.date?new Date(ev.date+'T00:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'}):'';
  const has=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&!(typeof v==='number'&&isNaN(v));
  const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const lines=[];
  const add=(label,val)=>{if(has(val))lines.push(`<div style="display:flex;justify-content:space-between;gap:16px;padding:8px 0;border-bottom:0.5px solid var(--line)"><span style="color:var(--txt2);font-size:12px">${label}</span><span style="font-weight:500;text-align:right">${esc(val)}</span></div>`);};
  const addList=(label,raw)=>{
    if(!has(raw))return;
    const items=String(raw).split(/[\n,]+/).map(s=>s.trim()).filter(Boolean);
    const body=items.length<=1
      ? `<div style="font-weight:500;margin-top:6px">${esc(items[0]||raw)}</div>`
      : `<div style="margin-top:8px;display:flex;flex-direction:column;gap:4px">${items.map(it=>`<div style="display:flex;align-items:center;gap:8px"><span style="width:5px;height:5px;border-radius:50%;background:var(--ob-tent);flex:0 0 auto"></span><span style="font-weight:500">${esc(it)}</span></div>`).join('')}</div>`;
    lines.push(`<div style="padding:8px 0;border-bottom:0.5px solid var(--line)"><div style="color:var(--txt2);font-size:12px">${label}</div>${body}</div>`);
  };
  add('Category',TYPE_LABEL[ev.type]);
  add('Date',dateStr);
  add(isIB?'Shipment':'Truck',ev.ship);
  if(isIB){
    add('PO number(s)',ev.po);
    add('L1 hours',has(ev.l1)&&ev.l1!==0?fmtNum(ev.l1):null);
    add('L2 hours',has(ev.l2)&&ev.l2!==0?fmtNum(ev.l2):null);
    add('L3 hours',has(ev.l3)&&ev.l3!==0?fmtNum(ev.l3):null);
    add('Pallets',ev.pallets);
    add('Weight',has(ev.weight)?Number(ev.weight).toLocaleString():null);
  }else{
    // Shipped status — visible to viewers so they know if the truck has already gone out.
    const shippedBadge = ev.shipped
      ? `<span style="display:inline-flex;align-items:center;gap:6px;color:var(--ok);font-weight:600"><span style="width:7px;height:7px;border-radius:50%;background:var(--ok)"></span>Shipped${ev.shippedAt?` <span style="color:var(--txt3);font-weight:400">· ${ev.shippedAt}</span>`:''}</span>`
      : `<span style="display:inline-flex;align-items:center;gap:6px;color:var(--txt2)"><span style="width:7px;height:7px;border-radius:50%;background:var(--txt3)"></span>Not yet shipped</span>`;
    lines.push(`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:0.5px solid var(--line)"><span style="color:var(--txt2);font-size:12px">Status</span>${shippedBadge}</div>`);
    add('BOL number',ev.bol);
    const tp=truckPalletTotal(ev);
    if(tp!=null){
      const [cap,capColor,capLbl]=truckPalletStatus(tp);
      const capNote = cap!=='ok' ? ` <span style="color:${capColor};font-size:11px;font-weight:600">${cap==='over'?'⚠ over cap':capLbl}</span>` : '';
      lines.push(`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:0.5px solid var(--line)"><span style="color:var(--txt2);font-size:12px">Pallets</span><span style="font-weight:500">${fmtNum(tp)}${capNote}</span></div>`);
    }
    add('Weight',has(ev.weight)?Number(ev.weight).toLocaleString():null);
    // Assigned ARCs on this truck, each tagged ready (built) or still building.
    if(Array.isArray(ev.truckArcs)&&ev.truckArcs.length){
      const completedKeys=new Set(completed.map(c=>arcKey(c.ship,c.arc)));
      const bld=buildingArcs();
      // Sort: ready first; then building by soonest finish (no-date building last).
      const sortedKeys=ev.truckArcs.slice().sort((ka,kb)=>{
        const ra=completedKeys.has(ka), rb=completedKeys.has(kb);
        if(ra!==rb)return ra?-1:1;            // ready before building
        if(ra&&rb)return 0;                    // both ready → keep order
        const fa=bld[ka]&&bld[ka].finish?bld[ka].finish.getTime():Infinity;
        const fb=bld[kb]&&bld[kb].finish?bld[kb].finish.getTime():Infinity;
        return fa-fb;                          // both building → soonest finish first
      });
      const items=sortedKeys.map(k=>{
        const[ship,arc]=k.split('|');
        const pal=arcPallets[k]||0;
        const ready=completedKeys.has(k);
        const finish=bld[k]&&bld[k].finish?bld[k].finish.toLocaleDateString('en-US',{month:'short',day:'numeric'}):null;
        const tag=ready
          ? `<span style="color:var(--ok);font-size:10.5px;margin-left:6px">ready</span>`
          : `<span style="color:var(--warn);font-size:10.5px;font-style:italic;margin-left:6px">building${finish?' · '+finish:''}</span>`;
        const dot=ready?'var(--ok)':'var(--warn)';
        return `<div style="display:flex;align-items:center;gap:8px"><span style="width:6px;height:6px;border-radius:50%;background:${dot};flex:0 0 auto"></span><span style="font-weight:500;flex:1">${esc(ship)} <span style="color:var(--txt3)">${esc(arc)}</span>${tag}</span><span style="color:var(--txt2);font-size:12px">${fmtNum(pal)} pal</span></div>`;
      }).join('');
      const readyN=ev.truckArcs.filter(k=>completedKeys.has(k)).length;
      lines.push(`<div style="padding:8px 0;border-bottom:0.5px solid var(--line)"><div style="color:var(--txt2);font-size:12px;margin-bottom:8px">ARCs on this truck <span style="color:var(--txt3)">(${readyN}/${ev.truckArcs.length} ready)</span></div><div style="display:flex;flex-direction:column;gap:6px">${items}</div></div>`);
    }
    if(has(ev.notes)){
      lines.push(`<div style="padding:8px 0;border-bottom:0.5px solid var(--line)"><div style="color:var(--txt2);font-size:12px;margin-bottom:4px">Notes</div><div style="font-weight:500;white-space:pre-wrap">${esc(ev.notes)}</div></div>`);
    }
  }
  $('#evViewTitle').textContent=ev.ship||TYPE_LABEL[ev.type];
  $('#evViewBody').innerHTML=lines.join('')||'<p style="color:var(--txt3)">No additional details.</p>';
  $('#evViewOverlay').classList.add('on');
}
// Tent pole detail card — same shell as the read-only event card, plus the range,
// the cut-off, and a live status line.
function openTentPoleView(ev,tp){
  const pretty=d=>d?new Date(d+'T00:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'}):'';
  const row=(label,val)=>`<div style="display:flex;justify-content:space-between;gap:16px;padding:8px 0;border-bottom:0.5px solid var(--line)"><span style="color:var(--txt2);font-size:12px">${label}</span><span style="font-weight:500;text-align:right">${escH(val)}</span></div>`;
  const days=tpole.daysBetween(tp.start,tp.end)+1;
  const lines=[
    row('Category','Tent Pole'),
    row('Start date',pretty(tp.start)),
    row('End date',pretty(tp.end)),
    row('Length',`${days} day${days===1?'':'s'}`),
  ];
  if(tp.cutoff){
    lines.push(`<div style="display:flex;justify-content:space-between;gap:16px;padding:8px 0;border-bottom:0.5px solid var(--line)"><span style="color:var(--txt2);font-size:12px">Cut-off date</span><span style="text-align:right"><span style="font-weight:500">${escH(pretty(tp.cutoff))}</span><br><span style="color:var(--warn);font-size:11.5px">${escH(tpole.cutoffLabel(tp.cutoff,tp.start))}</span></span></div>`);
  }else{
    lines.push(row('Cut-off date','— not set —'));
  }
  lines.push(`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0"><span style="color:var(--txt2);font-size:12px">Status</span><span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--tp0)"><span style="width:7px;height:7px;border-radius:50%;background:var(--tp0)"></span>${escH(tpole.tentPoleStatus(tp,iso(getNow())))}</span></div>`);
  $('#evViewTitle').textContent=tp.name;
  $('#evViewBody').innerHTML=lines.join('');
  const editBtn=$('#evViewEdit');
  editBtn.style.display=role==='admin'?'block':'none';
  editBtn.dataset.evId=String(ev.id);
  $('#evViewOverlay').classList.add('on');
}
$('#evViewEdit').onclick=()=>{
  const id=+$('#evViewEdit').dataset.evId;
  $('#evViewOverlay').classList.remove('on');
  if(role==='admin'&&id)openEvent(id);
};
$('#evViewClose').onclick=()=>$('#evViewOverlay').classList.remove('on');
function openEventFromManual(manId){
  const m=manualInbound.find(x=>String(x.id)===String(manId));
  if(!m)return;
  promoteManualId=manId;
  setObOptions(false);                    // inbound rows can only become inbound events
  editingEvId=null;                       // creating a NEW event from this row
  $('#evTitle').textContent='Schedule onto calendar';
  $('#evType').value='ib_tent';           // default to tentative; user can pick Inbound
  $('#evDate').value=iso(today);
  $('#evShip').value=m.ship||'';
  $('#evPO').value=m.po||'';              // carry PO forward if the manual row had one
  $('#evL1').value=fmtNum(m.l1);$('#evL2').value=fmtNum(m.l2);$('#evL3').value=fmtNum(m.l3);
  $('#evPallets').value=m.pallets!=null?m.pallets:'';$('#evWeight').value=m.weight!=null?m.weight:'';
  $('#evBOL').value='';$('#evPalletsOB').value='';$('#evWeightOB').value='';$('#evNotes').value='';
  $('#evEndDate').value='';$('#evCutoffDate').value='';showTpMsg('');
  $('#evDelete').style.display='none';
  syncTypeFields();
  $('#evOverlay').classList.add('on');
}
$('#evCancel').onclick=()=>{promoteManualId=null;linkedPlanId=null;$('#evOverlay').classList.remove('on');};
// Tent poles carry a range instead of hours or a truck load, so they save down their
// own path rather than threading three more branches through the main handler.
function saveTentPole(){
  const v=validateTpFields();
  if(v.error)return;  // inline error is already showing
  const data={
    type:'tentpole',isTentPole:true,
    date:$('#evDate').value,
    endDate:$('#evEndDate').value,
    cutoffDate:$('#evCutoffDate').value||null,
    ship:$('#evShip').value.trim(),
    po:null,l1:null,l2:null,l3:null,pallets:null,weight:null,
    bol:null,notes:null,truckArcs:[],shipped:false,shippedAt:null,
  };
  if(editingEvId){
    const ev=events.find(e=>e.id===editingEvId);
    if(!ev)return;
    Object.assign(ev,data);
    delete ev._bid;
    void db.upsertEvent(ev);
  }else{
    data.id=Date.now();
    events.push(data);
    void db.upsertEvent(data);
  }
  promoteManualId=null;linkedPlanId=null;
  $('#evOverlay').classList.remove('on');renderAll();
}
$('#evSave').onclick=()=>{
  const t=$('#evType').value;
  if(t==='tentpole'){saveTentPole();return;}
  const isIB=isInboundType(t);
  const num=v=>v===''?null:parseFloat(v);
  if(!$('#evDate').value){alert('A date is required to place this on the calendar.');return;}
  const data={type:t,date:$('#evDate').value,ship:$('#evShip').value.trim()};
  // Editing a tent pole into an ordinary category clears its range so the DB flag
  // and the two dates don't linger on a row that isn't a tent pole any more.
  const wasTP=editingEvId&&tpole.toTentPole(events.find(e=>e.id===editingEvId)||{id:0});
  if(wasTP){data.isTentPole=false;data.endDate=null;data.cutoffDate=null;}
  if(isIB){data.po=$('#evPO').value.trim();data.l1=num($('#evL1').value)||0;data.l2=num($('#evL2').value)||0;data.l3=num($('#evL3').value)||0;data.pallets=num($('#evPallets').value);data.weight=num($('#evWeight').value);}
  else{data.bol=$('#evBOL').value.trim();data.weight=num($('#evWeightOB').value);data.notes=$('#evNotes').value.trim();
    // Truck assignment: which completed ARCs are loaded. Pallet count auto-sums from them.
    data.truckArcs=editingTruckArcs.slice();
    data.shipped=$('#evShipped').checked;
    const palSum=editingTruckArcs.reduce((s,k)=>s+(arcPallets[k]||0),0);
    data.pallets=editingTruckArcs.length?Math.round(palSum*100)/100:num($('#evPalletsOB').value);
  }
  let linkedName=null;
  if(linkedPlanId&&isIB){
    const lp=manualInbound.find(m=>String(m.id)===String(linkedPlanId));
    if(lp)linkedName=lp.ship||lp.po||'a plan';
  }
  if(linkedName)data.linkedFrom=linkedName;
  if(editingEvId){
    const ev=events.find(e=>e.id===editingEvId);
    const beforeEv={type:ev.type,date:ev.date,ship:ev.ship,po:ev.po};
    Object.assign(ev,data);
    // If this was the auto bid marker and the user edited it, they're claiming it as a real
    // event — detach it so the auto-logic stops managing (and stops clearing) it.
    delete ev._bid;
    void db.upsertEvent(ev);
    void lhHandleEventDateWriteThrough(beforeEv,ev);
  }
  else{data.id=Date.now();events.push(data);void db.upsertEvent(data);}
  // Sync shipped state from the truck onto its assigned completed ARC records:
  // a shipped truck ships all its ARCs; un-shipping returns them to the floor.
  if(!isIB){
    const shipped=$('#evShipped').checked;
    editingTruckArcs.forEach(k=>{
      completed.forEach(c=>{ if(arcKey(c.ship,c.arc)===k){ c.shipped=shipped; c.shippedAt=shipped?getNow().toLocaleString():null; if(c._dbId!=null)void db.updateCompletedShipped(c._dbId,!!c.shipped,c.shippedAt??null); } });
    });
  }
  if(promoteManualId){void db.deleteManualInbound(parseInt(promoteManualId));manualInbound=manualInbound.filter(m=>String(m.id)!==String(promoteManualId));promoteManualId=null;}
  if(linkedPlanId&&isIB){void db.deleteManualInbound(parseInt(linkedPlanId));manualInbound=manualInbound.filter(m=>String(m.id)!==String(linkedPlanId));}
  linkedPlanId=null;
  $('#evOverlay').classList.remove('on');renderAll();
};
$('#evDelete').onclick=()=>{void db.deleteEvent(editingEvId);events=events.filter(e=>e.id!==editingEvId);$('#evOverlay').classList.remove('on');renderAll();};
$('#evUnlinkBtn').onclick=()=>{
  const ev=events.find(e=>e.id===editingEvId);
  if(!ev||!ev.linkedFrom)return;
  if(!confirm(`Unlink "${ev.linkedFrom}"? Its shipment and hours move back to Inbound Hours as a manual row. The calendar event keeps its PO# and date.`))return;
  // recreate a manual row from the event's plan data
  manualInbound.push({
    id:Date.now(),
    ship:ev.linkedFrom||ev.ship||'',
    po:ev.po||'',
    l1:ev.l1||0,l2:ev.l2||0,l3:ev.l3||0,
    pallets:ev.pallets??null,weight:ev.weight??null,
    completed:false
  });
  // strip plan data off the event, keep PO# + date + category
  ev.ship='';
  ev.l1=0;ev.l2=0;ev.l3=0;
  ev.pallets=null;ev.weight=null;
  delete ev.linkedFrom;
  const newMan=manualInbound[manualInbound.length-1];
  void db.upsertManualInbound(newMan);
  void db.upsertEvent(ev);
  $('#evOverlay').classList.remove('on');renderAll();
};

// Still-building ARCs (have active, not-done rows) with their latest finish date across lines.
function buildingArcs(){
  const now=getNow();
  const arcFinish={}; const info={};
  [1,2,3].forEach(line=>{
    let cursor=new Date(now);
    (posted[line]||[]).forEach(r=>{
      if(r.done)return;
      const res=calcFinish(cursor,r.hrs);
      if(res.finish){
        cursor=res.finish;
        const k=arcKey(r.ship,r.arc);
        if(!arcFinish[k]||res.finish>arcFinish[k]){arcFinish[k]=res.finish;}
        info[k]={ship:r.ship,arc:r.arc,finish:res.finish};
      }
    });
  });
  // use the latest finish per key
  Object.keys(info).forEach(k=>info[k].finish=arcFinish[k]);
  return info; // {key:{ship,arc,finish}}
}

// ===== Posted tracker =====
// Projected 7-day load = pallets lines 1-3 still must build within 7 days (building-only).
// Bid day = the day AVAILABLE + projected building pallets first EXCEEDS 60.
// Floor starts at available (built, un-committed) pallets day-0; each building ARC adds on its
// finish day. Committed pallets are excluded (already bid). 48-60 is the comfortable sweet spot;
// over 60 is when a bid package should go out.
function computeProjection(threshold=60, windowDays=7){
  const now=getNow();
  const windowEnd=new Date(now); windowEnd.setDate(windowEnd.getDate()+windowDays);
  // For each active ARC (shipment+arc), find its LATEST finish across all lines it appears on.
  const arcFinish={};  // key -> latest finish Date
  [1,2,3].forEach(line=>{
    let cursor=new Date(now);
    (posted[line]||[]).forEach(r=>{
      if(r.done)return;  // line finished — doesn't consume future build time or project pallets
      const res=calcFinish(cursor,r.hrs);
      if(res.finish){
        cursor=res.finish;
        const k=arcKey(r.ship,r.arc);
        if(!arcFinish[k]||res.finish>arcFinish[k]) arcFinish[k]=res.finish;
      }
    });
  });
  const items=[];  // building ARCs landing within the window
  Object.entries(arcFinish).forEach(([k,finish])=>{
    items.push({finish,pallets:arcPallets[k]||0});
  });
  const inWin=items.filter(it=>it.finish<=windowEnd).sort((a,b)=>a.finish-b.finish);
  const projectedTotal=Math.round(inWin.reduce((s,it)=>s+it.pallets,0)*100)/100;  // building-only (display)

  // Bid day: available (un-committed) day-0, then building ARCs stack on by finish day; first day >60.
  const dock=dockTotal();  // available pallets only (committed excluded)
  let bidDay=null;
  if(dock>threshold){
    bidDay=new Date(now);  // already over 60 with available pallets today
  } else {
    let running=dock;
    for(const it of inWin){running+=it.pallets;if(running>threshold){bidDay=it.finish;break;}}
  }
  return {total:projectedTotal, bidDay, combined:Math.round((dock+projectedTotal)*100)/100};
}

// Stage 2 will populate this from outbound events' assigned ARCs. Stage 1: nothing is on a truck.
function assignedToTruck(ship,arc){
  for(const e of events){
    if(e.truckArcs&&e.truckArcs.some(k=>k===arcKey(ship,arc))&&!e.shipped){
      return e.ship||'truck';
    }
  }
  return null;
}
// A truck's live pallet total = current sum of its assigned ARCs' pallet counts (reflects true-ups).
// Falls back to the event's stored pallets only if it has no assigned ARCs.
function truckPalletTotal(ev){
  if(Array.isArray(ev.truckArcs)&&ev.truckArcs.length){
    return Math.round(ev.truckArcs.reduce((s,k)=>s+(arcPallets[k]||0),0)*100)/100;
  }
  return ev.pallets!=null?ev.pallets:null;
}
// Truck pallet capacity status vs the 28 target / 30 hard cap.
function truckPalletStatus(total){
  if(total>TRUCK_PALLET_MAX)return['over','var(--danger)',`over ${TRUCK_PALLET_MAX}`];
  if(total>=TRUCK_PALLET_TARGET)return['full','var(--ob-tent)',`near cap (${TRUCK_PALLET_TARGET}-${TRUCK_PALLET_MAX})`];
  return['ok','var(--ok)',''];
}
// Pallets at dock (available) = completed ARCs not shipped AND not assigned to a truck.
function floorPalletSum(){
  const counted=new Set();
  let sum=0;
  completed.filter(c=>!c.shipped).forEach(c=>{
    const k=arcKey(c.ship,c.arc);
    if(counted.has(k))return;
    if(assignedToTruck(c.ship,c.arc))return;  // committed to a truck → not "available at dock"
    counted.add(k);
    sum+=arcPallets[k]||0;
  });
  return Math.round(sum*100)/100;
}
// Committed = completed ARCs assigned to an unshipped truck (still on floor, spoken for).
function committedPalletSum(){
  const counted=new Set();
  let sum=0;
  completed.filter(c=>!c.shipped).forEach(c=>{
    const k=arcKey(c.ship,c.arc);
    if(counted.has(k))return;
    if(!assignedToTruck(c.ship,c.arc))return;
    counted.add(k);
    sum+=arcPallets[k]||0;
  });
  return Math.round(sum*100)/100;
}
// Available pallets at dock (drives next-bid floor). No manual base anymore.
function dockTotal(){ return floorPalletSum(); }
// Everything physically on the floor (available + committed) — drives dock STATUS.
function floorOccupancy(){ return Math.round((floorPalletSum()+committedPalletSum())*100)/100; }

// Dock status reflects AVAILABLE pallets (built, un-committed). 48-60 is the comfortable sweet
// spot; over 60 is over capacity (the bid marker handles telling you when to bid). No bid advice here.
function dockStatusLabel(p){
  if(p>60)return['Over capacity','var(--danger)'];
  if(p>=48)return['Sweet spot','var(--ok)'];
  return['Building up','var(--ob-tent)'];
}

// The "Submit Bid Package" marker is a single, always-auto-updating event.
// Every render we remove the existing auto-marker (still flagged _bid) and recompute it
// from dock + projected. If the floor reaches 48, place one marker on the crossing day;
// otherwise none. Claimed events (category changed → _bid stripped) are never touched here,
// so stale/duplicate markers can't accumulate.
// Stable ID for the auto bid marker so concurrent clients all upsert THE SAME row instead of
// creating duplicates. With surgical writes there's no truncate-then-insert to clean up dupes.
const BID_MARKER_ID = -1;
function syncBidMarker(){
  if(role!=='admin')return;  // only admin's session manages the marker (avoids cross-viewer dupes)
  if(!db.isReadyToWrite())return;  // never derive + write a marker from unloaded/demo data
  // Prefer the stable-id row: prod also holds an old timestamp-id marker (2026-06-23) from before
  // BID_MARKER_ID existed, and seeding the cache from that would re-write on every load.
  const existingMarker = events.find(e=>e._bid&&e.id===BID_MARKER_ID) || events.find(e=>e._bid);
  // Seed the write-cache from whatever was already persisted, so a fresh page load (where this
  // module-level cache starts empty) doesn't re-send an identical marker that's already in the DB —
  // only a render that actually changes the bid day should write.
  if(_lastBidDayWritten === undefined) _lastBidDayWritten = existingMarker ? existingMarker.date : null;
  const hadMarker = !!existingMarker;
  // remove any existing auto-marker locally (we'll re-push the fresh one below if needed)
  events=events.filter(e=>!e._bid);
  const {bidDay}=computeProjection();
  if(bidDay){
    const marker={id:BID_MARKER_ID,type:'ob_tent',date:iso(bidDay),ship:'Submit Bid Package',_bid:true};
    events.push(marker);
    // Don't write the marker to DB on every render — only when the date actually changes.
    // We track this via a module-level cache.
    if(_lastBidDayWritten !== marker.date){
      void db.upsertEvent(marker);
      _lastBidDayWritten = marker.date;
    }
  } else if(hadMarker || _lastBidDayWritten !== null){
    void db.deleteEvent(BID_MARKER_ID);
    _lastBidDayWritten = null;
  }
}
let _lastBidDayWritten: string | null | undefined = undefined;

function renderDockSummary(){
  const proj=computeProjection();
  const dock=dockTotal();           // available built pallets (not shipped, not on truck)
  const committed=committedPalletSum();
  const occupancy=floorOccupancy(); // available + committed (physical floor)
  const [statusTxt,statusColor]=dockStatusLabel(dock);  // status reflects AVAILABLE, not committed
  // Dock status subtext: what's physically on the floor and how much is already committed/leaving.
  const floorSub = committed>0
    ? `<div style="font-size:11.5px;color:var(--txt2);margin-top:4px">${fmtNum(occupancy)} on floor · <span style="color:var(--ob-sched)">${fmtNum(committed)} committed (leaving)</span></div>`
    : `<div style="font-size:11.5px;color:var(--txt2);margin-top:4px">${fmtNum(occupancy)} on floor</div>`;
  $('#dockSummary').innerHTML=`
    <div class="metric"><div class="lbl">Pallets at dock (available)</div><div class="val">${fmtNum(dock)}</div>${committed>0?`<div style="font-size:10.5px;color:var(--txt3);margin-top:2px">${fmtNum(committed)} more committed to trucks</div>`:''}</div>
    <div class="metric"><div class="lbl">Dock status</div><div class="val" style="font-size:18px;color:${statusColor}">${statusTxt}</div>${floorSub}<div style="font-size:10.5px;color:var(--txt3);margin-top:2px">sweet spot 48–60 available</div></div>
    <div class="metric"><div class="lbl">Total shipments in queue</div><div class="val">${queueCount}</div>${queueUpdated?`<div style="font-size:10.5px;color:var(--txt3);margin-top:2px">updated ${queueUpdated}</div>`:''}</div>
    <div class="metric"><div class="lbl">Projected 7-day load (pallets)</div><div class="val" style="color:${proj.combined>60?'var(--ob-tent)':'inherit'}">${fmtNum(proj.total)}</div><div style="font-size:10.5px;color:var(--txt3);margin-top:2px">+ ${fmtNum(dock)} available = ${fmtNum(proj.combined)} projected${proj.bidDay?`<br><span style="color:var(--ob-tent)">exceeds 60 on ${proj.bidDay.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}</span>`:''}</div></div>`;
  $('#dockEditors').innerHTML=`
    <div><label style="font-size:11px;color:var(--txt2);display:block;margin-bottom:4px">Shipments in queue</label><input id="queueIn" type="number" value="${queueCount}" style="width:120px;padding:6px 8px"></div>
    <button class="act" id="dockSaveBtn">Update</button>`;
}
$('#app')?.addEventListener('click',e=>{
  if(e.target.id==='dockSaveBtn'&&role==='admin'){
    const q=parseInt($('#queueIn').value,10);
    if(!isNaN(q)){queueCount=q;queueUpdated=getNow().toLocaleString();void db.setAppStateFields({queueCount,queueUpdated});}
    renderDockSummary();
  }
});

// ===== ARC pallet counts (one row per unique shipment+ARC) =====
function uniqueArcs(){
  // ordered, de-duped list of ARCs that still have at least one ACTIVE row (still building).
  // Fully-completed ARCs drop out — their pallets move to "Pallets at dock".
  const seen=new Map();
  [1,2,3].forEach(line=>(posted[line]||[]).forEach(r=>{
    const k=arcKey(r.ship,r.arc);
    if(!seen.has(k))seen.set(k,{ship:r.ship,arc:r.arc,key:k,state:'active'});
  }));
  return [...seen.values()];
}
function renderArcPallets(){
  const arcs=uniqueArcs();
  // ARCs missing a pallet count sink to the bottom (stable within each group) and get a warning cue.
  const sorted=arcs.slice().sort((a,b)=>{
    const az=(arcPallets[a.key]||0)===0, bz=(arcPallets[b.key]||0)===0;
    return az===bz?0:(az?1:-1);
  });
  let html='<thead><tr><th>Shipment</th><th>ARC</th><th class="num">Pallets</th></tr></thead><tbody>';
  if(!sorted.length)html+='<tr><td colspan="3" style="color:var(--txt3)">No ARCs in build. Add ARCs in the tracker above.</td></tr>';
  sorted.forEach(a=>{
    const pal=arcPallets[a.key]||0;
    const needs=pal===0;
    const palCell=`<span class="viewer-only">${fmtNum(pal)}</span><input class="admin-only hrs-edit" type="number" step="0.01" min="0" data-arcpal="${a.key}" value="${fmtNum(pal)}" style="width:80px;padding:4px 8px;text-align:right" title="Total pallets for this ARC">`;
    html+=`<tr class="${needs?'needs-pal':''}"><td>${needs?`<span style="color:var(--warn);font-weight:600">${a.ship}</span><span class="needs-tag">needs count</span>`:a.ship}</td><td>${a.arc}</td><td class="num">${palCell}</td></tr>`;
  });
  html+='</tbody>';
  $('#arcPalTbl').innerHTML=html;
}
$('#arcPalTbl')?.addEventListener('change',e=>{
  const inp=e.target.closest('[data-arcpal]');
  if(!inp||role!=='admin')return;
  const k=inp.dataset.arcpal;
  const v=parseFloat(inp.value);
  if(isNaN(v)||v<0){inp.value=fmtNum(arcPallets[k]||0);return;}
  arcPallets[k]=v;
  void db.setArcPalletsCount(k,v);
  renderArcPallets();renderDockSummary();
});

function renderPosted(){
  const now=getNow();let html='<thead><tr><th>Shipment</th><th>ARC</th><th class="num">Remaining hrs</th><th>Projected finish</th><th></th></tr></thead><tbody>';
  let metrics=[];
  [1,2,3].forEach(line=>{
    const rows=posted[line];const total=rows.reduce((s,r)=>s+(r.done?0:r.hrs),0);
    metrics.push(total);
    html+=`<tr class="line-hdr"><td colspan="5">Line ${line} <span style="color:var(--txt3);font-weight:400">(L${line} work)</span></td></tr>`;
    let cursor=new Date(now);
    rows.forEach((r,i)=>{
      if(r.done){
        html+=`<tr class="prow line-done" draggable="false" data-line="${line}" data-id="${r.id}">
          <td><span class="drag-h admin-only" title="Drag to reorder within line">⠿</span>${r.ship}</td>
          <td>${r.arc}</td>
          <td class="num"><span class="viewer-only">0</span><input class="admin-only hrs-edit" type="number" value="0" style="width:72px;padding:4px 6px;text-align:right" disabled title="Line complete — 0 hours remaining (original ${fmtNum(r.hrs)}h; undo to restore)"></td>
          <td class="finish"><span style="color:var(--ok)">line done</span></td>
          <td class="admin-only" style="text-align:right"><button class="icon" data-done="${line}:${r.id}" title="Undo — mark this line not done" style="color:var(--ok)">↩</button></td></tr>`;
        return;
      }
      const res=calcFinish(cursor,r.hrs);
      let finishTxt;
      if(res.label==='Complete'){finishTxt='—';}
      else if(res.finish){
        const fd=res.finish, isToday=fd.toDateString()===now.toDateString();
        if(isToday){finishTxt=res.label;}
        else{
          const dayLbl=fd.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
          finishTxt=`${dayLbl} · ${res.label}`+(res.daysOut>0?` <span style="color:var(--txt3)">(+${res.daysOut}d)</span>`:'');
        }
      } else {finishTxt=res.label;}
      if(res.finish)cursor=res.finish;
      html+=`<tr class="prow" draggable="false" data-line="${line}" data-id="${r.id}">
        <td><span class="drag-h admin-only" title="Drag to reorder within line">⠿</span><span class="viewer-only">${r.ship}</span><input class="admin-only name-edit" data-rename="${line}:${r.id}:ship" value="${(r.ship||'').replace(/"/g,'&quot;')}" title="Rename shipment (updates this ARC across all lines)"></td>
        <td><span class="viewer-only">${r.arc}</span><input class="admin-only name-edit" data-rename="${line}:${r.id}:arc" value="${(r.arc||'').replace(/"/g,'&quot;')}" title="Rename ARC (updates across all lines, keeps pallet/truck links)"></td>
        <td class="num"><span class="viewer-only">${fmtNum(r.hrs)}</span><input class="admin-only hrs-edit" type="number" step="0.01" min="0" data-hrs="${line}:${r.id}" value="${fmtNum(r.hrs)}" style="width:72px;padding:4px 6px;text-align:right" title="Edit remaining hours"></td>
        <td class="finish ${i===0?'next':''}">${finishTxt}</td>
        <td class="admin-only" style="text-align:right"><button class="icon" data-done="${line}:${r.id}" title="Mark this line done">✓</button></td></tr>`;
    });
    html+=`<tr class="total-row"><td colspan="2">Line ${line} total</td><td class="num">${fmtNum(total)}</td><td colspan="2"></td></tr>`;
    html+=`<tr class="add-row admin-only"><td><input data-add-ship="${line}" placeholder="Shipment" style="width:100%;padding:5px 8px"></td>
      <td><input data-add-arc="${line}" placeholder="ARC" style="width:100%;padding:5px 8px"></td>
      <td class="num"><input data-add-hrs="${line}" type="number" step="0.01" placeholder="hrs" style="width:80px;padding:5px 8px;text-align:right"></td>
      <td></td><td style="text-align:right"><button class="icon" data-add="${line}" title="Add to Line ${line}" style="color:var(--ok);font-size:16px">+</button></td></tr>`;
  });
  html+='</tbody>';
  $('#postedTbl').innerHTML=html;
  $('#postedMetrics').innerHTML=[1,2,3].map((l,i)=>`<div class="metric"><div class="lbl">L${l} posted hours</div><div class="val">${fmtNum(metrics[i])}</div></div>`).join('');
  if(typeof enableHandleDrag==='function')enableHandleDrag();
}
$('#postedTbl').addEventListener('click',e=>{
  const done=e.target.closest('[data-done]');
  if(done&&role==='admin'){
    const[line,id]=done.dataset.done.split(':');
    const r=posted[line].find(x=>x.id===id);
    if(!r)return;
    r.done=!r.done;  // toggle this line's done state
    void db.upsertPostedRow(Number(line) as 1|2|3, r, posted[line].indexOf(r));
    // If ALL rows for this ARC (across all lines) are now done, aggregate into Completed.
    const k=arcKey(r.ship,r.arc);
    const allRows=[];
    [1,2,3].forEach(L=>(posted[L]||[]).forEach(x=>{if(arcKey(x.ship,x.arc)===k)allRows.push({L,x});}));
    const allDone=allRows.length>0 && allRows.every(o=>o.x.done);
    if(allDone){
      // snapshot the line rows (line + original hours) so an undo can rebuild them exactly
      const snapshot=allRows.map(o=>({line:o.L,id:o.x.id,ship:o.x.ship,arc:o.x.arc,hrs:o.x.hrs}));
      const newCompleted={ship:r.ship,arc:r.arc,arcK:k,completedAt:getNow().toLocaleString(),shipped:false,rows:snapshot};
      completed.push(newCompleted);
      // Surgical: insert into completed_arcs (get DB id back) + bulk-delete the posted rows for this ARC.
      const insertedIdx=completed.length-1;
      void db.addCompleted(newCompleted, insertedIdx).then(dbId=>{ if(completed[insertedIdx])completed[insertedIdx]._dbId=dbId; });
      void db.deletePostedRowsByArc(r.ship, r.arc);
      // remove all of this ARC's rows from the active tracker
      [1,2,3].forEach(L=>{posted[L]=(posted[L]||[]).filter(x=>arcKey(x.ship,x.arc)!==k);});
    }
    renderAll();
    return;
  }
  const add=e.target.closest('[data-add]');
  if(add&&role==='admin'){
    const line=add.dataset.add;
    const ship=$(`[data-add-ship="${line}"]`).value.trim();
    const arc=$(`[data-add-arc="${line}"]`).value.trim();
    const hrs=parseFloat($(`[data-add-hrs="${line}"]`).value);
    if(!ship||!arc||isNaN(hrs)){alert('Enter shipment, ARC, and hours.');return;}
    const newRow={id:'p'+Date.now(),ship,arc,hrs};
    posted[line].push(newRow);
    void db.upsertPostedRow(Number(line) as 1|2|3, newRow, posted[line].length-1);
    renderPosted();renderArcPallets();
  }
});

$('#postedTbl').addEventListener('change',e=>{
  if(role!=='admin')return;
  const hi=e.target.closest('[data-hrs]');
  if(hi){
    const[line,id]=hi.dataset.hrs.split(':');
    const r=posted[line]?.find(x=>String(x.id)===String(id));
    if(!r)return;
    const v=parseFloat(hi.value);
    if(isNaN(v)||v<0){hi.value=fmtNum(r.hrs);return;}
    r.hrs=v;
    void db.upsertPostedRow(Number(line) as 1|2|3, r, posted[line].indexOf(r));
    renderPosted();return;
  }
  // Rename ship/arc — propagates across ALL lines of that ARC and migrates pallet + truck links.
  const ri=e.target.closest('[data-rename]');
  if(ri){
    const[line,id,field]=ri.dataset.rename.split(':');
    const r=posted[line]?.find(x=>String(x.id)===String(id));
    if(!r)return;
    const oldShip=r.ship, oldArc=r.arc, oldKey=arcKey(oldShip,oldArc);
    const newVal=ri.value.trim();
    const newShip=field==='ship'?newVal:oldShip;
    const newArc =field==='arc' ?newVal:oldArc;
    const newKey=arcKey(newShip,newArc);
    if(newKey===oldKey){renderPosted();return;}  // no real change (or only whitespace)
    if(!newShip){ri.value=oldShip;return;}        // don't allow blank shipment
    // 1) update every posted row that was this same ARC (all lines)
    [1,2,3].forEach(L=>(posted[L]||[]).forEach(x=>{
      if(arcKey(x.ship,x.arc)===oldKey){x.ship=newShip;x.arc=newArc;}
    }));
    void db.renamePostedArc(oldShip,oldArc,newShip,newArc);
    // 2) update any completed records for this ARC (in case some lines done, some not)
    const renamedCompleted: typeof completed = [];
    completed.forEach(c=>{ if(arcKey(c.ship,c.arc)===oldKey){c.ship=newShip;c.arc=newArc;c.arcK=newKey;renamedCompleted.push(c);} });
    if(renamedCompleted.length)void db.renameCompletedArc(oldShip,oldArc,newShip,newArc,newKey);
    // 3) migrate pallet count (merge onto new key if one already exists)
    if(arcPallets[oldKey]!=null){
      const merged=(arcPallets[newKey]||0)+arcPallets[oldKey];
      arcPallets[newKey]=merged;
      if(newKey!==oldKey){
        delete arcPallets[oldKey];
        void db.deleteArcPalletsByKey(oldKey);
      }
      void db.setArcPalletsCount(newKey,merged);
    }
    // 4) migrate truck assignments — bulk update events that had the old key
    const eventsTouched: typeof events = [];
    events.forEach(ev=>{
      if(Array.isArray(ev.truckArcs)&&ev.truckArcs.includes(oldKey)){
        ev.truckArcs=ev.truckArcs.map(k=>k===oldKey?newKey:k);
        ev.truckArcs=[...new Set(ev.truckArcs)];  // dedupe in case of merge
        eventsTouched.push(ev);
      }
    });
    if(eventsTouched.length)void db.upsertEvents(eventsTouched);
    renderAll();
    return;
  }
});

// ===== Drag-to-reorder within a line (admin only) =====
function enableHandleDrag(){
  $$('.prow .drag-h').forEach(h=>{
    h.onmousedown=()=>{const tr=h.closest('.prow');if(tr)tr.setAttribute('draggable','true');};
    h.onmouseup=()=>{const tr=h.closest('.prow');if(tr)tr.setAttribute('draggable','false');};
  });
}
$('#postedTbl').addEventListener('dragstart',e=>{
  const tr=e.target.closest('.prow');if(!tr||role!=='admin')return;
  dragActive=true;dragLine=tr.dataset.line;dragId=tr.dataset.id;
  tr.classList.add('dragging');
  e.dataTransfer.effectAllowed='move';
});
$('#postedTbl').addEventListener('dragover',e=>{
  if(!dragActive)return;
  const tr=e.target.closest('.prow');
  if(!tr||tr.dataset.line!==dragLine){e.dataTransfer.dropEffect='none';return;} // same line only
  e.preventDefault();e.dataTransfer.dropEffect='move';
  $$('.prow').forEach(r=>r.classList.remove('drop-above','drop-below'));
  const rect=tr.getBoundingClientRect();
  const below=(e.clientY-rect.top)>rect.height/2;
  tr.classList.add(below?'drop-below':'drop-above');
});
$('#postedTbl').addEventListener('drop',e=>{
  if(!dragActive)return;
  const tr=e.target.closest('.prow');
  if(!tr||tr.dataset.line!==dragLine){cleanupDrag();return;}
  e.preventDefault();
  const arr=posted[dragLine];
  const from=arr.findIndex(r=>r.id===dragId);
  let to=arr.findIndex(r=>r.id===tr.dataset.id);
  if(from<0||to<0||from===to){cleanupDrag();return;}
  const rect=tr.getBoundingClientRect();
  const below=(e.clientY-rect.top)>rect.height/2;
  const[moved]=arr.splice(from,1);
  to=arr.findIndex(r=>r.id===tr.dataset.id);   // recompute after removal
  arr.splice(below?to+1:to,0,moved);
  const lineNum=Number(dragLine) as 1|2|3;
  void db.setPostedRowOrder(lineNum, arr.map(r=>String(r.id)));
  cleanupDrag();renderPosted();enableHandleDrag();
});
$('#postedTbl').addEventListener('dragend',cleanupDrag);
function cleanupDrag(){
  dragActive=false;dragLine=null;dragId=null;
  $$('.prow').forEach(r=>{r.classList.remove('dragging','drop-above','drop-below');r.setAttribute('draggable','false');});
}

// ===== Drag-to-reorder manual inbound rows (admin, unfiltered only) =====
let ibDragId=null;
function enableInboundDrag(){
  $$('#inboundTbl .ibrow[data-mid] .drag-h').forEach(h=>{
    h.onmousedown=()=>{const tr=h.closest('.ibrow');if(tr)tr.setAttribute('draggable','true');};
    h.onmouseup=()=>{const tr=h.closest('.ibrow');if(tr)tr.setAttribute('draggable','false');};
  });
}
$('#inboundTbl').addEventListener('dragstart',e=>{
  const tr=e.target.closest('.ibrow[data-mid]');if(!tr||role!=='admin')return;
  dragActive=true;ibDragId=tr.dataset.mid;tr.classList.add('dragging');
  e.dataTransfer.effectAllowed='move';
});
$('#inboundTbl').addEventListener('dragover',e=>{
  if(!dragActive||ibDragId===null)return;
  const tr=e.target.closest('.ibrow[data-mid]');
  if(!tr){e.dataTransfer.dropEffect='none';return;}            // only drop onto other manual rows
  e.preventDefault();e.dataTransfer.dropEffect='move';
  $$('#inboundTbl .ibrow').forEach(r=>r.classList.remove('drop-above','drop-below'));
  const rect=tr.getBoundingClientRect();
  const below=(e.clientY-rect.top)>rect.height/2;
  tr.classList.add(below?'drop-below':'drop-above');
});
$('#inboundTbl').addEventListener('drop',e=>{
  if(!dragActive||ibDragId===null)return;
  const tr=e.target.closest('.ibrow[data-mid]');
  if(!tr){cleanupInboundDrag();return;}
  e.preventDefault();
  const from=manualInbound.findIndex(m=>String(m.id)===String(ibDragId));
  let to=manualInbound.findIndex(m=>String(m.id)===String(tr.dataset.mid));
  if(from<0||to<0||from===to){cleanupInboundDrag();return;}
  const rect=tr.getBoundingClientRect();
  const below=(e.clientY-rect.top)>rect.height/2;
  const[moved]=manualInbound.splice(from,1);
  to=manualInbound.findIndex(m=>String(m.id)===String(tr.dataset.mid));   // recompute after removal
  manualInbound.splice(below?to+1:to,0,moved);
  void db.setManualInboundOrder(manualInbound.map(m=>Number(m.id)));
  cleanupInboundDrag();renderInbound();
});
$('#inboundTbl').addEventListener('dragend',cleanupInboundDrag);
function cleanupInboundDrag(){
  dragActive=false;ibDragId=null;
  $$('#inboundTbl .ibrow').forEach(r=>{r.classList.remove('dragging','drop-above','drop-below');r.setAttribute('draggable','false');});
}
function inboundRows(){
  const cal=events.filter(e=>isInboundType(e.type)).map(e=>({src:'calendar',ship:e.ship,po:e.po||'',l1:e.l1||0,l2:e.l2||0,l3:e.l3||0,pallets:e.pallets,weight:e.weight,date:e.date,evId:e.id,completed:!!e.completed}));
  const man=manualInbound.map(m=>({src:'manual',ship:m.ship,po:m.po||'',l1:m.l1||0,l2:m.l2||0,l3:m.l3||0,pallets:m.pallets,weight:m.weight,date:null,id:m.id,completed:!!m.completed}));
  return cal.concat(man);
}
function renderInbound(){
  const srcF=$('#srcFilter').value, q=$('#shipSearch').value.toLowerCase();
  let rows=inboundRows().filter(r=>(srcF==='all'||r.src===srcF)&&(!q||(r.ship||'').toLowerCase().includes(q)||(r.po||'').toLowerCase().includes(q)));
  // Sort by calendar date so the list reflects the order work arrives.
  // Dated (calendar) rows come first in chronological order; undated (manual) rows fall to the
  // bottom, where their manual drag order is preserved by the stable sort.
  rows=rows.slice().sort((a,b)=>{
    if(a.date&&b.date)return a.date<b.date?-1:a.date>b.date?1:0;
    if(a.date&&!b.date)return -1;
    if(!a.date&&b.date)return 1;
    return 0;
  });
  const active=rows.filter(r=>!r.completed);
  const tot=active.reduce((a,r)=>({l1:a.l1+r.l1,l2:a.l2+r.l2,l3:a.l3+r.l3}),{l1:0,l2:0,l3:0});
  const wip=rows.filter(r=>r.completed).reduce((a,r)=>({l1:a.l1+r.l1,l2:a.l2+r.l2,l3:a.l3+r.l3}),{l1:0,l2:0,l3:0});
  const wipTotal=wip.l1+wip.l2+wip.l3;
  $('#inboundMetrics').innerHTML=`
    <div class="metric"><div class="lbl">L1 pending hours</div><div class="val">${fmtNum(tot.l1)}</div></div>
    <div class="metric"><div class="lbl">L2 pending hours</div><div class="val">${fmtNum(tot.l2)}</div></div>
    <div class="metric"><div class="lbl">L3 pending hours</div><div class="val">${fmtNum(tot.l3)}</div></div>`;
  const unfiltered=(srcF==='all'&&!q);
  let html='<thead><tr><th class="admin-only" style="width:42px">Done</th><th>Shipment</th><th>Date</th><th>PO#</th><th>Source</th><th class="num">L1</th><th class="num">L2</th><th class="num">L3</th><th class="num">Pallets</th><th class="num">Weight</th><th class="admin-only"></th></tr></thead><tbody>';
  rows.forEach(r=>{
    const idKey=r.src==='calendar'?('cal:'+r.evId):('man:'+r.id);
    const canDrag=(r.src==='manual'&&unfiltered);
    html+=`<tr class="ibrow ${r.completed?'ib-done':''}" ${canDrag?`data-mid="${r.id}"`:''}>
      <td class="admin-only" style="text-align:center"><input type="checkbox" data-chk="${idKey}" ${r.completed?'checked':''} title="Working — exclude from pending"></td>
      <td>${canDrag?'<span class="drag-h admin-only" title="Drag to reorder manual rows">⠿</span>':''}${r.ship||''}</td>
      <td style="white-space:nowrap">${r.date?new Date(r.date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'}):'<span style="color:var(--txt3)">—</span>'}</td>
      <td>${r.po||'<span style="color:var(--txt3)">—</span>'}</td>
      <td><span class="tag ${r.src==='calendar'?'cal':'man'}">${r.src}</span></td>
      <td class="num">${fmtNum(r.l1)}</td><td class="num">${fmtNum(r.l2)}</td><td class="num">${fmtNum(r.l3)}</td>
      <td class="num">${r.pallets??''}</td><td class="num">${r.weight?r.weight.toLocaleString():''}</td>
      <td class="admin-only" style="text-align:right;white-space:nowrap">
        ${r.src==='manual'?`<button class="icon" data-sched="${r.id}" title="Schedule onto calendar" style="color:var(--ob-sched)">📅</button>`:''}
        <button class="icon" data-edit="${idKey}" title="Edit" style="color:var(--txt2)">✎</button>
        <button class="icon" data-del="${idKey}" title="Delete shipment">✕</button></td></tr>`;
  });
  html+=`<tr class="total-row"><td class="admin-only"></td><td colspan="4">Pending total (${active.length} of ${rows.length} rows)${wipTotal>0?` · ${fmtNum(wipTotal)} hrs in progress`:''}</td><td class="num">${fmtNum(tot.l1)}</td><td class="num">${fmtNum(tot.l2)}</td><td class="num">${fmtNum(tot.l3)}</td><td colspan="2" class="admin-only"></td><td></td></tr></tbody>`;
  $('#inboundTbl').innerHTML=html;
  if(typeof enableInboundDrag==='function')enableInboundDrag();
}
$('#inboundTbl').addEventListener('click',e=>{
  if(role!=='admin')return;
  const chk=e.target.closest('[data-chk]');
  if(chk){
    const[kind,idRaw]=chk.dataset.chk.split(':');
    if(kind==='cal'){const ev=events.find(x=>String(x.id)===idRaw);if(ev){ev.completed=chk.checked;void db.upsertEvent(ev);}}
    else{const m=manualInbound.find(x=>String(x.id)===idRaw);if(m){m.completed=chk.checked;void db.upsertManualInbound(m, manualInbound.indexOf(m));}}
    renderInbound();
    return;
  }
  const schedBtn=e.target.closest('[data-sched]');
  if(schedBtn){openEventFromManual(schedBtn.dataset.sched);return;}
  const editBtn=e.target.closest('[data-edit]');
  if(editBtn){
    const[kind,idRaw]=editBtn.dataset.edit.split(':');
    if(kind==='cal'){openEvent(+idRaw);}        // reuse calendar event modal
    else{openManualInbound(idRaw);}              // manual edit modal
    return;
  }
  const b=e.target.closest('[data-del]');if(!b)return;
  const[kind,idRaw]=b.dataset.del.split(':');
  if(kind==='man'){
    void db.deleteManualInbound(Number(idRaw));
    manualInbound=manualInbound.filter(m=>String(m.id)!==idRaw);
    renderInbound();
  }else{
    const ev=events.find(e=>String(e.id)===idRaw);
    const name=ev&&ev.ship?ev.ship:'this shipment';
    if(confirm(`"${name}" is a calendar event. Deleting it here will also remove it from the calendar. Continue?`)){
      void db.deleteEvent(Number(idRaw));
      events=events.filter(e=>String(e.id)!==idRaw);
      renderAll();
    }
  }
});
$('#srcFilter').addEventListener('change',renderInbound);
$('#shipSearch').addEventListener('input',renderInbound);
let editingManualId=null;
function openManualInbound(id){
  editingManualId=id?String(id):null;
  const m=id?manualInbound.find(x=>String(x.id)===String(id)):null;
  $('#inOverlay').querySelector('h3').textContent=m?'Edit inbound row':'Add manual inbound row';
  $('#inShip').value=m?(m.ship||''):'';
  $('#inPO').value=m?(m.po||''):'';
  $('#inL1').value=m?fmtNum(m.l1):'';$('#inL2').value=m?fmtNum(m.l2):'';$('#inL3').value=m?fmtNum(m.l3):'';
  $('#inPallets').value=m&&m.pallets!=null?m.pallets:'';
  $('#inWeight').value=m&&m.weight!=null?m.weight:'';
  $('#inOverlay').classList.add('on');
}
$('#addInboundBtn').onclick=()=>openManualInbound(null);
$('#inCancel').onclick=()=>$('#inOverlay').classList.remove('on');
$('#inSave').onclick=()=>{
  const num=v=>v===''?null:parseFloat(v);
  const data={ship:$('#inShip').value.trim(),po:$('#inPO').value.trim(),l1:num($('#inL1').value)||0,l2:num($('#inL2').value)||0,l3:num($('#inL3').value)||0,pallets:num($('#inPallets').value),weight:num($('#inWeight').value)};
  let saved;
  if(editingManualId){const m=manualInbound.find(m=>String(m.id)===editingManualId); if(m){Object.assign(m,data); saved=m;}}
  else{saved={id:Date.now(),...data}; manualInbound.push(saved);}
  if(saved)void db.upsertManualInbound(saved, manualInbound.indexOf(saved));
  editingManualId=null;
  ['#inShip','#inPO','#inL1','#inL2','#inL3','#inPallets','#inWeight'].forEach(s=>$(s).value='');
  $('#inOverlay').classList.remove('on');renderInbound();
};

// ===== Completed =====
function renderCompleted(){
  let html='<thead><tr><th>Shipment</th><th>ARC</th><th class="num">Pallets</th><th>Completed at</th><th>Shipped out</th><th class="admin-only"></th></tr></thead><tbody>';
  if(!completed.length)html+='<tr><td colspan="6" style="color:var(--txt3)">No completed ARCs yet. Mark all of an ARC\'s lines done in the Posted tab.</td></tr>';
  completed.slice().reverse().forEach((c,ri)=>{
    const idx=completed.length-1-ri;  // real index into completed[]
    const pal=getArcPallets(c.ship,c.arc);
    const onTruck=assignedToTruck(c.ship,c.arc);  // committed to an outbound event?
    const shipNote=c.shipped&&c.shippedAt?` <span style="color:var(--txt3);font-size:10.5px">${c.shippedAt}</span>`:'';
    const truckNote=onTruck?` <span style="color:var(--ob-sched);font-size:10.5px">on ${onTruck}</span>`:'';
    const palCell=`<span class="viewer-only">${fmtNum(pal)}</span><input class="admin-only hrs-edit" type="number" step="0.01" min="0" data-cpal="${arcKey(c.ship,c.arc)}" value="${fmtNum(pal)}" style="width:72px;padding:4px 6px;text-align:right" title="Actual finished pallet count (replaces the estimate everywhere)">`;
    html+=`<tr class="${c.shipped?'ib-done':''}"><td>${c.ship}</td><td>${c.arc}</td><td class="num">${palCell}</td><td style="color:var(--txt2)">${c.completedAt}</td>
      <td style="text-align:center"><input type="checkbox" data-shipped="${idx}" ${c.shipped?'checked':''} title="Mark shipped — removes pallets from floor count">${shipNote}${truckNote}</td>
      <td class="admin-only" style="text-align:right;white-space:nowrap">${(!c.shipped&&!onTruck&&Array.isArray(c.rows)&&c.rows.length)?`<button class="icon" data-undoc="${idx}" title="Undo complete — send this ARC back to Posted hours" style="color:var(--ok);margin-right:4px">↩</button>`:''}<button class="icon" data-delc="${idx}" title="Delete this completed record (testing / fix mistakes)" style="color:var(--danger)${armedDel===idx?';font-weight:700;font-size:11px':''}">${armedDel===idx?'click again ✕':'✕'}</button></td></tr>`;
  });
  html+='</tbody>';$('#completedTbl').innerHTML=html;
}
let armedDel=null;  // idx of the completed row armed for deletion
$('#completedTbl').addEventListener('click',e=>{
  if(role!=='admin')return;
  // Undo complete: rebuild the ARC's line rows back into Posted hours and drop the completed record.
  const undo=e.target.closest('[data-undoc]');
  if(undo){
    const ci=+undo.dataset.undoc;
    const c=completed[ci];
    if(!c||!Array.isArray(c.rows))return;
    if(c.shipped||assignedToTruck(c.ship,c.arc))return;  // safety: don't undo shipped/committed
    c.rows.forEach(row=>{
      posted[row.line]=posted[row.line]||[];
      const rebuilt={id:row.id,ship:row.ship,arc:row.arc,hrs:row.hrs};
      posted[row.line].push(rebuilt);
      void db.upsertPostedRow(Number(row.line) as 1|2|3, rebuilt, posted[row.line].length-1);
    });
    if(c._dbId!=null)void db.deleteCompleted(c._dbId);
    completed.splice(ci,1);
    armedDel=null;
    renderAll();
    return;
  }
  const del=e.target.closest('[data-delc]');
  if(!del)return;
  const i=+del.dataset.delc;
  const c=completed[i];
  if(!c)return;
  if(armedDel!==i){
    armedDel=i;
    renderCompleted();
    return;
  }
  const k=arcKey(c.ship,c.arc);
  if(c._dbId!=null)void db.deleteCompleted(c._dbId);
  if(arcPallets[k]!=null)void db.deleteArcPalletsByKey(k);
  completed.splice(i,1);
  delete arcPallets[k];
  armedDel=null;
  renderAll();
});
$('#completedTbl').addEventListener('change',e=>{
  if(role!=='admin')return;
  const cpal=e.target.closest('[data-cpal]');
  if(cpal){
    const k=cpal.dataset.cpal;
    const v=parseFloat(cpal.value);
    if(isNaN(v)||v<0){cpal.value=fmtNum(arcPallets[k]||0);return;}  // reject bad input
    arcPallets[k]=v;   // real finished count replaces the estimate everywhere (dock, trucks, projection)
    void db.setArcPalletsCount(k,v);
    renderAll();
    return;
  }
  const chk=e.target.closest('[data-shipped]');
  if(chk){
    const i=+chk.dataset.shipped;
    if(completed[i]){
      completed[i].shipped=chk.checked;
      completed[i].shippedAt=chk.checked?getNow().toLocaleString():null;
      if(completed[i]._dbId!=null)void db.updateCompletedShipped(completed[i]._dbId, completed[i].shipped, completed[i].shippedAt ?? null);
      renderAll();
    }
  }
});

// ===== Line Hours tab =====
// Separate Supabase tables (line_hours_items / line_hours_people), loaded and saved
// independently of the rest of the app's data — see loadLineHours() / lhSaveItem().
// "Edit access: same as the rest of the app" per the spec here means NOT admin-gated —
// unlike every other tab, Line Hours inputs stay enabled for viewers too.
// main's sync.py matches OB workbooks by row name, so a stray \n/\r (Shift+Enter or a multi-line
// paste into the name textarea — see lhw-name below) would quietly break that match. Used before
// every save, on render (for names already saved with a break), and on paste.
function lhCleanName(s){return String(s==null?'':s).replace(/[\r\n]/g,' ').replace(/\s+/g,' ').trim();}
async function loadLineHours(){
  // Line Hours lives in its own tables, loaded via its own code path — a test harness
  // (or an old deploy) mocking/missing just ../lib/db's other exports shouldn't crash
  // the rest of the app, so every access to the loader is inside this one try/catch.
  try{
    const loader=db.loadLineHoursData;
    if(typeof loader!=='function'){lhAvailable=false;return;}
    const d=await loader();
    lhItems=d.items;
    lhPeople=d.people;
    lhAvailable=true;
    // supabase/08_po_status.sql not run yet: real rows simply lack the key (Supabase
    // select('*') omits missing columns rather than erroring). An empty work list tells us
    // nothing, so leave the previous verdict (default: assume present) alone in that case.
    if(lhItems.length>0)lhPoStatusMissing=lhItems.every(it=>!('po_status' in it));
    if(lhItems.length>0)lhHoldMissing=lhItems.every(it=>!('hold_until' in it));
    if(!lhPeople.includes(lhEditingAs))lhEditingAs=lhPeople[0]||'';
    // Days off live in their own table; if it's missing (or the db layer is an older stub) the
    // calendar just runs with no blackouts.
    try{lhBlackouts=await db.loadLineHoursBlackouts();}catch(e2){lhBlackouts=[];}
    if(!Array.isArray(lhBlackouts))lhBlackouts=[];
    LH.setBlackouts(lhBlackouts);
  }catch(e){
    lhAvailable=false;
    if(!e||e.name!=='LineHoursTablesMissingError'){
      // eslint-disable-next-line no-console
      console.error('loadLineHours failed',e);
    }
  }
}
function lhTouch(it){
  it.updatedAt=getNow().toISOString();
  if(lhEditingAs)it.updatedBy=lhEditingAs;
}
function lhSaveItem(it){
  // Prefer the item's own sortOrder (floor order — see lhFloorOrder/lhStampFloorOrder) over its
  // position in lhItems: lhItems isn't kept in floor order, so the array index would otherwise
  // clobber a reorder/stamp the moment any other field on the item is edited.
  const idx=typeof it.sortOrder==='number'?it.sortOrder:lhItems.indexOf(it);
  void db.upsertLineHoursItem(it, idx<0?lhItems.length:idx).then(()=>{
    // The save may have had to silently retry without po_status (column not migrated yet) —
    // pick that signal up so the dialog disables the control even without a reload.
    if(typeof db.isPoStatusColumnMissing==='function'&&db.isPoStatusColumnMissing()&&!lhPoStatusMissing){
      lhPoStatusMissing=true;
      renderLineHoursItems();
    }
  });
}
// Hold fields are saved ONLY through this surgical update — never through lhSaveItem/upsert
// (see supabase/09_hold_until.sql). On a missing-column failure, disable the hold UI with a hint
// instead of silently dropping the edit.
function lhSaveHold(it){
  void db.updateLineHoursItemHold(it.id, it.hold_until??null, it.hold_reason??null, it.updatedBy??null, it.updatedAt)
    .catch(()=>{
      if(typeof db.isHoldColumnsMissing==='function'&&db.isHoldColumnsMissing()&&!lhHoldMissing){
        lhHoldMissing=true;
        renderLineHoursItems();
      }
    });
}
// Calendar PO event date/type write-through -> Line Hours incoming date. User edits only (see
// call sites in the event save handler and calendar drag/drop) — never wired into automatic or
// bulk event paths. Pure matching/date math lives in lib/eventsync.ts; this just applies the plan.
async function lhHandleEventDateWriteThrough(before,after){
  if(!lhAvailable)await loadLineHours();
  if(!lhAvailable)return;
  const updates=planDateWriteThrough(before,after,lhItems,getNow());
  if(!updates.length)return;
  updates.forEach(({item,date})=>{
    item.date=date;
    item.updatedBy='Calendar';
    item.updatedAt=getNow().toISOString();
    void db.updateLineHoursItemDate(item.id,item.date,item.updatedBy,item.updatedAt);
  });
  showToast(`Updated Line Hours: ${updates.map(u=>u.item.name).join(', ')}`);
  renderLineHoursItems();renderLineHoursCalendar();
}
// ===== CONFIRMED vs TENTATIVE incoming POs (view-only; see lib/poconfirm.ts) =====
// Source of truth is the main calendar's `events` (already-loaded state, read-only here).
// Nothing here ever writes to line_hours_items or events — effective arrival is a per-render
// substitution fed into the existing scheduling functions, never persisted.
function lhPoStatus(it,now){
  return LHPO.poStatus(it, events, now);
}
// A view copy of an item with its effective arrival substituted in place of its own date, for
// feeding into LH.scheduleLane / LH.lineSummary / LH.readyTime. Display code that needs the
// shipment's own (editable) date — e.g. the date input itself — must keep using the raw item.
function lhViewItem(it,now){
  const st=lhPoStatus(it,now);
  return st.effectiveArrival?{...it,date:st.effectiveArrival.toISOString()}:it;
}
function lhViewItems(now){
  return lhItems.map(it=>lhViewItem(it,now));
}
// Splits a line's queued hours (same inclusion rule as LH.lineSummary's queuedHours) into
// confirmed (incl. confirmed-no-time) vs tentative buckets, so the two always sum to the total.
function lhConfirmSplit(line,now){
  let conf=0,tent=0;
  for(const it of lhItems){
    if(it.done&&it.done[line])continue;
    const h=+(it.hours&&it.hours[line])||0;
    if(h<=0)continue;
    const vIt=lhViewItem(it,now);
    if(it.type!=='Current'&&!vIt.date)continue;
    const contribution=it.type==='Current'?LH.remainingHours(it,line,now):h;
    if(lhPoStatus(it,now).status==='tentative')tent+=contribution; else conf+=contribution;
  }
  return {conf,tent};
}
// "Wed 12/09 11:00" for the work-list status pill.
function lhFmtDateShort(dt){
  const p=LH.laParts(dt);
  return `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][p.weekday]} ${p.month}/${p.day} ${lhClock(dt)}`;
}
// "Held · until Tue 12/16 · listings not live" — never changes date/po_status/effectiveArrival,
// only the workable moment (see LH.workableTime). Past hold dates stay shown, just greyed —
// the hold is never auto-cleared.
function lhHoldTagHtml(it,now){
  if(!it.hold_until)return '';
  const held=new Date(it.hold_until);
  const passed=held.getTime()<=now.getTime();
  const reason=it.hold_reason?` · ${escH(it.hold_reason)}`:'';
  const passedNote=passed?' · hold passed':'';
  return ` <span class="lh-pill-hold${passed?' lh-pill-hold-passed':''}" title="Workable date pushed back${passed?' — hold date has passed':''}">Held · until ${escH(lhFmtDateShort(held))}${reason}${passedNote}</span>`;
}
// Inline hold controls on the work-list row (PO/Scrape only — see renderLineHoursItems). Saved
// only via lhSaveHold -> db.updateLineHoursItemHold, never through lhSaveItem/upsert.
function lhHoldFieldsHtml(it){
  const val=it.hold_until?LH.toLAInputValue(new Date(it.hold_until)):'';
  const disabled=lhHoldMissing;
  const hint=disabled?'<span class="lh-hold-hint">waiting for database update (09) — deploys automatically on merge</span>':'';
  return `<div class="lhw-hold-row">
    <input type="datetime-local" data-lh-field="hold_until" value="${val}" class="lh-dt-hold" ${disabled?'disabled':''} title="Hold until: push the workable moment later without changing arrival">
    <input type="text" data-lh-field="hold_reason" value="${escH(it.hold_reason||'')}" class="lhw-holdreason" placeholder="Reason (optional)" ${disabled?'disabled':''}>
    ${it.hold_until?`<button type="button" class="lh-hold-clear" data-lh-holdclear="${escH(String(it.id))}" title="Clear hold">×</button>`:''}
    ${hint}
  </div>`;
}
function lhPoPillHtml(it,now){
  if(it.type==='Current')return '';
  const res=lhPoStatus(it,now);
  let main,extra='';
  if(res.arrivalUnknown){
    main='<span class="lh-pill lh-pill-tent">Arrival unknown</span>';
  }else if(res.status==='confirmed'){
    main='<span class="lh-pill lh-pill-conf">Confirmed</span>';
    if(res.effectiveArrival)extra=' · '+escH(lhFmtDateShort(res.effectiveArrival));
  }else if(res.status==='confirmed_tba'){
    main='<span class="lh-pill lh-pill-conf">Confirmed</span>';
    extra=' · time TBA';
  }else{
    main='<span class="lh-pill lh-pill-tent">Tentative</span>';
  }
  if(res.manual)extra+=' <span class="lh-pill-manual">· manual ✋</span>';
  // Scrape/Current never need a calendar match — don't tell the user one's "missing".
  const link=it.type==='Scrape'?'':(res.event
    ?`<button type="button" class="lh-pill-link" data-lh-openev="${res.event.id}">calendar event</button>`
    :'<span class="lh-pill-noev">no calendar event</span>');
  const mismatch=res.dateMismatch?` <span class="lh-pill-mismatch">calendar says ${escH(res.dateMismatch)}</span>`:'';
  const revert=res.manual?` <button type="button" class="lh-pill-auto" data-lh-poauto="${escH(String(it.id))}" title="Back to automatic (calendar-based) status">↺ auto</button>`:'';
  const hold=lhHoldTagHtml(it,now);
  return `<div class="lh-pill-row">${main}${extra} ${link}${mismatch}${revert}${hold}</div>`;
}
function renderLineHoursShell(){
  const missingEl=$('#lhMissing'), bodyEl=$('#lhBody');
  if(!missingEl||!bodyEl)return;
  missingEl.style.display=lhAvailable?'none':'';
  bodyEl.style.display=lhAvailable?'':'none';
  if(!lhAvailable)return;
  const sel=$('#lhEditingAs');
  if(!lhPeople.includes(lhEditingAs))lhEditingAs=lhPeople[0]||'';
  sel.innerHTML=lhPeople.map(p=>`<option value="${escH(p)}" ${p===lhEditingAs?'selected':''}>${escH(p)}</option>`).join('');
  sel.value=lhEditingAs;
}
function renderLineHoursItems(){
  const tbl=$('#lhItemsTbl'); if(!tbl)return;
  if(!lhAvailable){tbl.innerHTML='';return;}
  const now=getNow();
  const typeOpts=t=>['PO','Scrape','Current'].map(o=>`<option value="${o}" ${o===t?'selected':''}>${o==='Current'?'On floor':o}</option>`).join('');
  const hrs=(it,l)=>it.hours&&it.hours[l]?Number(it.hours[l]):0;
  const isDoneL=(it,l)=>!!(it.done&&it.done[l]);
  const left=(it,l)=>isDoneL(it,l)?0:hrs(it,l);
  const fmtH=v=>(Math.round(v*100)/100).toString();
  const row=it=>{
    const vIt=lhViewItem(it,now);
    const stale=LH.isStale(vIt,now);
    const incoming=it.type!=='Current', unknown=incoming&&!vIt.date;
    const tot=[1,2,3,4].reduce((t,l)=>t+left(it,l),0);
    const allDone=[1,2,3,4].some(l=>hrs(it,l)>0)&&tot===0;
    let when;
    if(!incoming)when='<span class="lhw-now">● On the floor now</span>';
    else{
      const dateVal=it.date?LH.toLAInputValue(new Date(it.date)):'';
      const ready=unknown?'<span class="lh-unk">Arrival unknown · not on calendar</span>'
        :`<span class="lhw-ready">Workable <b>${escH(lhFmtDate(LH.workableTime(vIt,now)))}</b></span>`;
      // "Incoming" next to the date input, so it doesn't get mistaken for "Workable" (arrival + working hours) below it.
      const incLabel=it.type!=='Scrape'?'<span class="lhw-inc-label">Incoming</span>':'';
      when=`${incLabel}<input type="datetime-local" data-lh-field="date" value="${dateVal}" class="lh-dt" title="${it.type==='Scrape'?'Verify / upload starts':'Incoming date & time'}">
        <div class="lhw-when2">${ready}<label class="lh-unk-l" title="Waiting on the vendor for a date. Keeps it off the calendar until a date is entered."><input type="checkbox" data-lh-unknown ${unknown?'checked':''}>Unknown</label></div>
        ${lhPoPillHtml(it,now)}
        ${lhHoldFieldsHtml(it)}`;
    }
    const upd=it.updatedAt?`Updated ${escH(lhFmtDate(new Date(it.updatedAt)))}${it.updatedBy?' · '+escH(it.updatedBy):''}`:'';
    const cells=[1,2,3,4].map(l=>{
      const h=hrs(it,l), d=isDoneL(it,l);
      return `<td class="lhw-h${h?'':' lhw-zero'}${d?' lhw-done':''}" style="--c:var(--lh${l})" data-lh-line="${l}"><div class="lhw-chip"><span class="lhw-ln">L${l}</span>
        <input type="number" step="0.25" min="0" data-lh-hrs="${l}" value="${h||''}" placeholder="–" aria-label="Line ${l} hours">
        <label class="lhw-dbtn" title="${d?'Done — untick to put the hours back':'Mark line '+l+' done'}"><input type="checkbox" data-lh-done="${l}" ${d?'checked':''}><span>${d?'✓ Done':'Done'}</span></label>
      </div></td>`;}).join('');
    const focused=lhFocusId===String(it.id);
    // "On the floor" rows get drag + ↑/↓ reorder controls; incoming/unknown order is driven by
    // workable time / arrival instead (see lhFloorOrder / the sort below).
    const reorderCtl=!incoming?`<span class="lh-drag-h" title="Drag to reorder on the floor">⠿</span><span class="lhw-updown"><button class="icon" data-lh-up title="Move up">▲</button><button class="icon" data-lh-down title="Move down">▼</button></span>`:'';
    const focusBtn=`<button class="icon lh-focus-btn${focused?' lh-focus-on':''}" data-lh-focus-row title="${focused?'Clear highlight':'Highlight these hours on the board'}">◎</button>`;
    return `<tr class="lhrow lhw-${it.type.toLowerCase()}${!incoming?' lhw-st-floor':unknown?' lhw-st-unk':' lhw-st-inc'}${stale?' lh-stale':''}${allDone?' lh-done-all':''}${focused?' lh-row-active':''}" data-id="${escH(it.id)}">
      <td class="lhw-main">
        <div class="lhw-top">${reorderCtl}${focusBtn}<textarea data-lh-field="name" rows="1" class="lhw-name" placeholder="PO #, scrape, ARC…">${escH(lhCleanName(it.name))}</textarea></div>
        <div class="lhw-badges">
          <select data-lh-field="type" class="lhw-type">${typeOpts(it.type)}</select>
          ${it.type==='PO'?`<select data-lh-field="po_status" class="lhw-postatus" ${lhPoStatusMissing?'disabled title="waiting for database update (08) — deploys automatically on merge"':'title="Arrival status: Auto follows the main calendar"'}><option value="auto"${!it.po_status?' selected':''}>Arrival: Auto</option><option value="confirmed"${it.po_status==='confirmed'?' selected':''}>Arrival: Confirmed</option><option value="tentative"${it.po_status==='tentative'?' selected':''}>Arrival: Tentative</option></select>`:''}
          <label class="lhw-star" title="Priority: jump ahead of non-priority items ready at the same moment"><input type="checkbox" data-lh-field="priority" ${it.priority?'checked':''}><span>★</span></label></div>
        <input data-lh-field="note" value="${escH(it.note||'')}" class="lhw-note" placeholder="Add a note…" title="${escH(it.note||'')}">
        <div class="lhw-upd">${upd}${stale?'<span class="lh-stale-mark">⚠ stale</span>':''}</div>
      </td>
      <td class="lhw-when">${when}</td>
      ${cells}
      <td class="lhw-tot">${tot?fmtH(tot)+'h':'<span class="lhw-dash">–</span>'}</td>
      <td class="lhw-del"><button class="icon" data-lh-delete title="Delete">✕</button></td>
    </tr>`;
  };
  const cur=lhFloorOrder();
  const dated=lhItems.filter(it=>it.type!=='Current'&&lhViewItem(it,now).date)
    .map(it=>({it,t:LH.workableTime(lhViewItem(it,now),now).getTime()})).sort((x,y)=>x.t-y.t).map(x=>x.it);
  const unk=lhItems.filter(it=>it.type!=='Current'&&!lhViewItem(it,now).date);
  const sec=(title,sub,list,cls)=>{
    if(!list.length)return '';
    const sums=[1,2,3,4].map(l=>list.reduce((t,it)=>t+left(it,l),0));
    const all=sums.reduce((a,b)=>a+b,0);
    return `<tr class="lhw-sec ${cls}"><td colspan="2"><i class="lhw-sw lhw-sw-${cls}"></i><b>${title}</b> <span>${list.length} · ${sub}</span></td>
      ${sums.map((v,i)=>`<td class="lhw-secsum" style="--c:var(--lh${i+1})">${v?fmtH(v)+'h':''}</td>`).join('')}<td class="lhw-secsum">${all?fmtH(all)+'h':''}</td><td></td></tr>`
      +list.map(row).join('');
  };
  const sumAll=[1,2,3,4].map(l=>lhItems.reduce((t,it)=>t+(it.type!=='Current'&&!lhViewItem(it,now).date?0:left(it,l)),0));
  let html='<colgroup><col style="width:320px"><col style="width:215px"><col style="width:96px"><col style="width:96px"><col style="width:96px"><col style="width:96px"><col style="width:70px"><col style="width:36px"></colgroup>';
  html+=`<thead><tr><th>Shipment</th><th>Arrival / start</th>${[1,2,3,4].map(l=>`<th class="lhw-lh" style="--c:var(--lh${l})"><span class="lhw-dot"></span>Line ${l}</th>`).join('')}<th class="lhw-tot">Total</th><th></th></tr></thead><tbody>`;
  html+=sec('On the floor','in work now',cur,'lhw-s-cur');
  html+=sec('Incoming','in the order they become workable',dated,'lhw-s-inc');
  html+=sec('Arrival unknown','not on the calendar until a date is set',unk,'lhw-s-unk');
  html+=`<tr class="lhw-grand"><td colspan="2">Total on the calendar</td>${sumAll.map((v,i)=>`<td style="--c:var(--lh${i+1})">${fmtH(v)}h</td>`).join('')}<td>${fmtH(sumAll.reduce((a,b)=>a+b,0))}h</td><td></td></tr>`;
  html+=`<tr class="add-row"><td class="lhw-main"><div class="lhw-top"><input id="lhAddName" placeholder="+ New shipment name" class="lhw-name">
      <select id="lhAddType" class="lhw-type"><option value="PO">PO</option><option value="Scrape">Scrape</option><option value="Current">On floor</option></select></div></td>
    <td class="lhw-when"><input type="datetime-local" id="lhAddDate" class="lh-dt" title="Leave blank if the arrival date is unknown"><div class="lhw-when2"><span class="lhw-dash">blank date = unknown</span></div></td>
    ${[1,2,3,4].map(l=>`<td class="lhw-h" style="--c:var(--lh${l})"><div class="lhw-chip"><span class="lhw-ln">L${l}</span><input type="number" step="0.25" min="0" id="lhAddHrs${l}" placeholder="0"></div></td>`).join('')}
    <td></td><td class="lhw-del"><button class="icon" id="lhAddItemBtn" title="Add item" style="color:var(--ok);font-size:18px">+</button></td></tr>`;
  html+='</tbody>';
  tbl.innerHTML=html;
  enableFloorDrag();
  lhGrowAllNames();
  lhRenderSelection();
}
// ===== Line Hours archive (supabase/13_lh_archive.sql) =====
// Search matches name, note and any parsed PO number — all plain substring matches, case-insensitive.
function lhArchiveMatches(it,q){
  if(!q)return true;
  const hay=`${it.name||''} ${it.note||''} ${(it.pos||[]).join(' ')}`.toLowerCase();
  return hay.includes(q.toLowerCase());
}
function renderLineHoursArchive(){
  const tbl=$('#lhArchiveTbl'); if(!tbl)return;
  const q=lhArchiveQuery.trim();
  const list=lhArchiveItems.filter(it=>lhArchiveMatches(it,q));
  if(!list.length){
    tbl.innerHTML=`<tr><td class="note" style="padding:10px 0">${lhArchiveItems.length?'No matches.':'Nothing archived yet.'}</td></tr>`;
    return;
  }
  const hoursText=it=>[1,2,3,4].map(l=>it.hours&&it.hours[l]?`L${l}: ${fmtNum(it.hours[l])}`:'').filter(Boolean).join(' · ');
  const row=it=>`<tr class="lharow" data-archive-id="${it.archiveId}">
    <td>${escH(lhFmtDate(new Date(it.clearedAt)))}</td>
    <td>${escH(it.name)}</td>
    <td>${escH(it.type||'')}</td>
    <td>${escH((it.pos||[]).join(', '))}</td>
    <td>${escH(hoursText(it))}</td>
    <td class="lharow-note" style="white-space:pre-wrap">${escH(it.note||'')}</td>
    <td style="white-space:nowrap">
      ${it.restoredAt?`<span class="note">restored ${escH(lhFmtDate(new Date(it.restoredAt)))}</span>`:`<button class="act" data-lh-archive-restore="${it.archiveId}">Restore</button>`}
      <button class="act" data-lh-archive-copy="${it.archiveId}" title="Copy note">Copy note</button>
    </td>
  </tr>`;
  tbl.innerHTML=`<thead><tr><th>Cleared</th><th>Name</th><th>Type</th><th>POs</th><th>Hours</th><th>Note</th><th></th></tr></thead><tbody>${list.map(row).join('')}</tbody>`;
}
// Fetches on open only — never on page load, and never again while already open (search just
// re-filters the already-loaded list client-side; close/reopen refreshes it).
// The toggle shows its state: highlighted "Close archive ▴" while open, plain "Archive ▾" when shut.
function lhSyncArchiveToggle(){
  const b=$('#lhArchiveToggle'); if(!b)return;
  b.classList.toggle('primary',lhArchiveOpen);
  b.setAttribute('aria-expanded',String(lhArchiveOpen));
  b.textContent=lhArchiveOpen?'Close archive ▴':'Archive ▾';
}
async function lhOpenArchive(){
  lhArchiveOpen=true;
  lhSyncArchiveToggle();
  const panel=$('#lhArchivePanel'); if(panel){panel.style.display='';panel.scrollIntoView?.({behavior:'smooth',block:'start'});}
  try{
    lhArchiveItems=await db.listLineHoursArchive();
  }catch(e){
    console.error('failed to load Line Hours archive',e);
    lhArchiveItems=[];
  }
  renderLineHoursArchive();
}
function lhCloseArchive(){
  lhArchiveOpen=false;
  lhSyncArchiveToggle();
  const panel=$('#lhArchivePanel'); if(panel)panel.style.display='none';
}
$('#lhArchiveToggle')?.addEventListener('click',()=>{
  if(lhArchiveOpen)lhCloseArchive(); else void lhOpenArchive();
});
$('#lhArchiveSearch')?.addEventListener('input',e=>{
  lhArchiveQuery=e.target.value;
  renderLineHoursArchive();
});
$('#lhArchiveTbl')?.addEventListener('click',e=>{
  const restoreBtn=e.target.closest('[data-lh-archive-restore]');
  if(restoreBtn){
    const archiveId=Number(restoreBtn.dataset.lhArchiveRestore);
    void (async()=>{
      try{
        const restored=await db.restoreLineHoursArchive(archiveId);
        lhItems.push(restored);
        const archived=lhArchiveItems.find(a=>a.archiveId===archiveId);
        if(archived)archived.restoredAt=new Date().toISOString();
        renderLineHoursItems();renderLineHoursCalendar();renderLineHoursArchive();
      }catch(err){
        console.error('restore from archive failed',err);
        alert('Restore failed — see console.');
      }
    })();
    return;
  }
  const copyBtn=e.target.closest('[data-lh-archive-copy]');
  if(copyBtn){
    const archiveId=Number(copyBtn.dataset.lhArchiveCopy);
    const archived=lhArchiveItems.find(a=>a.archiveId===archiveId);
    const text=archived?archived.note||'':'';
    if(navigator.clipboard&&navigator.clipboard.writeText)void navigator.clipboard.writeText(text).catch(()=>{});
  }
});
// Full names must never clip (long shipment names like "Doodlebob (NS W1 Truck 1)" need it) — the
// name field is a textarea sized to its content instead of a single-line input. scrollHeight never
// includes the border, but this box is border-box, so a plain `scrollHeight+'px'` sets the height
// one border-width short of the content — add it back so the box isn't rounded down into clipping
// (or, on a one-line name, padded out with a visible phantom gap before .lhw-badges below it).
function lhGrowName(el){
  el.style.height='auto';
  const cs=getComputedStyle(el);
  const border=parseFloat(cs.borderTopWidth)+parseFloat(cs.borderBottomWidth);
  el.style.height=(el.scrollHeight+border)+'px';
}
function lhGrowAllNames(){$$('#lhItemsTbl textarea.lhw-name').forEach(lhGrowName);}
// "On the floor" rows in upload/manual-reorder order (see supabase/11_lh_floor_order.sql and
// lhStampFloorOrder/lhReorderFloor below). The single source of truth for both the list section
// above and scheduleLane's Current-item order (lib/linehours.ts), so list order == board order.
function lhFloorOrder(){
  return lhItems.filter(it=>it.type==='Current').slice().sort((a,b)=>(a.sortOrder??0)-(b.sortOrder??0));
}
// Persists a full "On the floor" reorder with one targeted sort_order write per row (never a
// full-row upsert — see the "writes are targeted" rule in TASK.md) and re-renders the list and
// the board together so they can never show two different orders.
function lhReorderFloor(curInNewOrder){
  curInNewOrder.forEach((it,i)=>{it.sortOrder=i;});
  void db.setLineHoursItemOrder(curInNewOrder.map(it=>String(it.id)));
  renderLineHoursItems();renderLineHoursCalendar();
}
function lhShiftFloor(id,dir){
  const cur=lhFloorOrder();
  const i=cur.findIndex(it=>String(it.id)===String(id));
  const j=i+dir;
  if(i<0||j<0||j>=cur.length)return;
  [cur[i],cur[j]]=[cur[j],cur[i]];
  lhReorderFloor(cur);
}
// One past every existing "On the floor" row's sort_order — the end-of-floor slot for a
// not-yet-saved item (excludes `self` so an already-in-lhItems item doesn't count itself).
function lhNextFloorOrder(self){
  return lhItems.reduce((m,x)=>(x.type==='Current'&&x!==self)?Math.max(m,x.sortOrder??0):m,-1)+1;
}
// New Current item goes to the end of the floor queue: bumped past every other Current row's
// sort_order with a single targeted write (never a full-row upsert).
function lhStampFloorOrder(it){
  it.sortOrder=lhNextFloorOrder(it);
  void db.updateLineHoursItemSortOrder(it.id,it.sortOrder);
}
// ===== Drag-to-reorder "On the floor" rows (same pattern as posted/inbound, L1172/L1220) =====
let lhFloorDragId=null;
function enableFloorDrag(){
  $$('#lhItemsTbl .lh-drag-h').forEach(h=>{
    h.onmousedown=()=>{const tr=h.closest('tr.lhrow');if(tr)tr.setAttribute('draggable','true');};
    h.onmouseup=()=>{const tr=h.closest('tr.lhrow');if(tr)tr.setAttribute('draggable','false');};
  });
}
$('#lhItemsTbl')?.addEventListener('dragstart',e=>{
  const tr=e.target.closest('tr.lhrow.lhw-current'); if(!tr)return;
  lhFloorDragId=tr.dataset.id; tr.classList.add('dragging');
  e.dataTransfer.effectAllowed='move';
});
$('#lhItemsTbl')?.addEventListener('dragover',e=>{
  if(!lhFloorDragId)return;
  const tr=e.target.closest('tr.lhrow.lhw-current');
  if(!tr){e.dataTransfer.dropEffect='none';return;}
  e.preventDefault();e.dataTransfer.dropEffect='move';
  $$('#lhItemsTbl tr.lhrow').forEach(r=>r.classList.remove('drop-above','drop-below'));
  const rect=tr.getBoundingClientRect();
  const below=(e.clientY-rect.top)>rect.height/2;
  tr.classList.add(below?'drop-below':'drop-above');
});
$('#lhItemsTbl')?.addEventListener('drop',e=>{
  if(!lhFloorDragId)return;
  const tr=e.target.closest('tr.lhrow.lhw-current');
  const fromId=lhFloorDragId;
  cleanupFloorDrag();
  if(!tr)return;
  e.preventDefault();
  const toId=tr.dataset.id;
  if(fromId===toId)return;
  const rect=tr.getBoundingClientRect();
  const below=(e.clientY-rect.top)>rect.height/2;
  const cur=lhFloorOrder();
  const from=cur.findIndex(it=>String(it.id)===String(fromId));
  let to=cur.findIndex(it=>String(it.id)===String(toId));
  if(from<0||to<0||from===to)return;
  const[moved]=cur.splice(from,1);
  to=cur.findIndex(it=>String(it.id)===String(toId));   // recompute after removal
  cur.splice(below?to+1:to,0,moved);
  lhReorderFloor(cur);
});
$('#lhItemsTbl')?.addEventListener('dragend',cleanupFloorDrag);
function cleanupFloorDrag(){
  lhFloorDragId=null;
  $$('#lhItemsTbl tr.lhrow').forEach(r=>{r.classList.remove('dragging','drop-above','drop-below');r.removeAttribute('draggable');});
}
// Scroll the board (calendar) into view when a work-list row's highlight is toggled on.
function lhScrollBoardIntoView(){
  const el=$('#lhCalendar');
  if(el&&el.scrollIntoView)try{el.scrollIntoView({block:'center',behavior:'smooth'});}catch(_){}
}
function lhDayBounds(d){
  const cfg=LH_SCHEDULE[d.weekday];
  return {
    ...d,cfg,
    start:LH.laTime(d.year,d.month,d.day,Math.floor(cfg.start/60),cfg.start%60),
    end:LH.laTime(d.year,d.month,d.day,Math.floor(cfg.end/60),cfg.end%60),
  };
}
const LH_MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
// Month grid (Mon–Fri only — the floor is closed weekends), same look as the Calendar tab.
function lhMonthDays(year,month){
  const first=new Date(Date.UTC(year,month-1,1));
  const back=(first.getUTCDay()+6)%7;                 // days back to the Monday on/before the 1st
  const out=[];
  for(let i=0;i<42;i++){
    const d=new Date(Date.UTC(year,month-1,1-back+i));
    if(i%7===0&&i>0&&d.getUTCMonth()!==month-1)break;  // stop once a new week starts in next month
    const wd=d.getUTCDay(); if(wd===0||wd===6)continue;
    out.push({year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate(),weekday:wd,dim:d.getUTCMonth()!==month-1});
  }
  return out;
}
function lhClock(dt){return LH.fmtLAClock(dt).replace(' AM','a').replace(' PM','p');}
// A gap only counts as "idle" if more work follows it on that line. The open-ended tail
// after the last job is shown once, as "out of work", instead of a 300-hour GAP box.
function lhLaneData(line,now){
  const segs=LH.scheduleLane(lhViewItems(now),line,now);
  const lastWork=segs.reduce((m,sg,i)=>sg.kind!=='gap'?i:m,-1);
  return segs.map((sg,i)=>{
    const o={...sg,trailing:sg.kind==='gap'&&i>lastWork,hasWork:lastWork>=0};
    if(o.trailing&&o.hasWork){
      const p=LH.laParts(sg.start), cfg=LH_SCHEDULE[p.weekday];
      if(cfg&&cfg.end-(p.hour*60+p.minute)<60){
        for(let k=1;k<8;k++){
          const nd=new Date(Date.UTC(p.year,p.month-1,p.day+k)), wd=nd.getUTCDay();
          if(wd>0&&wd<6&&LH_SCHEDULE[wd]){o.carryDay=`${nd.getUTCFullYear()}-${nd.getUTCMonth()+1}-${nd.getUTCDate()}`;break;}
        }
      }
    }
    return o;
  });
}
// Every day cell shares one time axis (7:00–4:00), drawn once in the Mon–Fri header,
// so bars sit at their real time like a clock laid flat and don't need times written on them.
const LH_AX0=7*60, LH_AX1=16*60;
function lhPct(dt){const p=LH.laParts(dt);const m=p.hour*60+p.minute+(p.second||0)/60;return Math.max(0,Math.min(100,(m-LH_AX0)/(LH_AX1-LH_AX0)*100));}
function lhPctMin(m){return (m-LH_AX0)/(LH_AX1-LH_AX0)*100;}
function lhRuler(){
  let h='';
  for(let m=LH_AX0;m<=LH_AX1;m+=60){const hr=m/60, lbl=hr>12?hr-12:hr;h+=`<span style="left:${lhPctMin(m)}%">${lbl}</span>`;}
  return `<div class="lh-ruler">${h}</div>`;
}
function lhBar(cls,l,r,attrs,label,line,inner){
  return `<div class="lhb ${cls}" style="left:${l}%;width:${Math.max(r-l,0)}%;--c:var(--lh${line})" ${attrs}><span>${label}</span>${inner||''}</div>`;
}
// "Fri 12/4 10:19 AM" — always with the date, so this Thu vs next Thu is never ambiguous.
function lhFmtDate(dt){
  const p=LH.laParts(dt);
  return `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][p.weekday]} ${p.month}/${p.day} ${LH.fmtLAClock(dt)}`;
}
// One row per line per day showing only how busy the line is. Shipments are merged into
// continuous blocks (the work list is where shipments live). Striped = estimate ran out and
// nobody has marked it done or updated it.
let lhBlockInfo={};
let lhPopLine=0;
function lhShortDate(dt){const p=LH.laParts(dt);return `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][p.weekday]} ${p.month}/${p.day} ${lhClock(dt)}`;}
function lhLinePlan(line){
  const now=getNow(), lane=lhLaneData(line,now), rows=[];
  for(const sg of lane){
    if(sg.kind!=='work'&&sg.kind!=='unconfirmed')continue;
    const last=rows[rows.length-1];
    if(last&&last.id===String(sg.itemId)){last.end=sg.end;last.unc=last.unc||sg.kind==='unconfirmed';continue;}
    rows.push({id:String(sg.itemId),start:sg.start,end:sg.end,unc:sg.kind==='unconfirmed'});
  }
  const body=rows.map(r=>{
    const it=lhItems.find(x=>String(x.id)===r.id); if(!it)return '';
    const hrs=it.type==='Current'?LH.remainingHours(it,line,now):(+(it.hours&&it.hours[line])||0);
    const tag=it.type==='Current'?'on floor':(it.type==='PO'?'PO':'Scrape');
    const on=lhFocusId===r.id?' lh-pop-row-on':'';
    return `<tr data-lh-focus="${escH(r.id)}" class="${on}" title="Focus this shipment on the calendar"><td><b>${escH(it.name||it.type)}</b>${it.priority?' ★':''} <span class="lh-dim">${tag}</span>${r.unc?' <span class="lh-warn" title="Estimate used up, not marked done">⚠</span>':''}<button class="lh-pop-showbtn" data-lh-show="${escH(r.id)}" title="Scroll to this shipment in the work list">Show in list</button><button class="icon lh-pop-editbtn" data-lh-edit="${escH(r.id)}" title="Edit this shipment">✎</button></td><td class="lh-num">${hrs.toFixed(1)}h</td><td class="lh-num">${lhShortDate(r.start)}</td><td class="lh-num">${lhShortDate(r.end)}</td></tr>`;
  }).join('');
  const tail=lane.find(sg=>sg.kind==='gap'&&sg.trailing&&sg.hasWork);
  const unk=lhItems.filter(it=>it.type!=='Current'&&!it.date&&!(it.done&&it.done[line])&&+(it.hours&&it.hours[line])>0);
  const total=rows.reduce((a,r)=>{const it=lhItems.find(x=>String(x.id)===r.id);return a+(it?(it.type==='Current'?LH.remainingHours(it,line,now):(+(it.hours&&it.hours[line])||0)):0);},0);
  return `<div class="lh-pop-h" style="--c:var(--lh${line})"><span class="lh-pop-dot"></span><b>Line ${line}</b><span class="lh-dim">· ${total.toFixed(1)}h planned</span><button class="icon" data-lh-popclose title="Close">✕</button></div>
  ${rows.length?`<table class="lh-pop-t"><thead><tr><th>Shipment</th><th>Hours</th><th>Start</th><th>Done</th></tr></thead><tbody>${body}</tbody></table>`:'<div class="lh-dim" style="padding:6px 0">Nothing planned.</div>'}
  ${tail?`<div class="lh-pop-f lh-warn">Out of work ${escH(lhShortDate(tail.start))}</div>`:''}
  ${lhPopOffs(line,now)}
  ${unk.length?`<div class="lh-pop-f lh-dim">Arrival unknown (not scheduled): ${unk.map(it=>escH(it.name)+' '+(+it.hours[line]).toFixed(1)+'h').join(', ')}</div>`:''}
  <div class="lh-pop-f lh-dim">Tap a shipment to focus it on the calendar; Show in list to jump to it below; ✎ to edit.</div>`;
}
function lhPopOffs(line,now){
  const today=LH.ymd(LH.laParts(now));
  const offs=lhBlackouts.filter(b=>(b.endDate||b.startDate)>=today&&(!b.lines.length||b.lines.includes(line))).sort((a,b)=>a.startDate.localeCompare(b.startDate)).slice(0,5);
  return offs.length?`<div class="lh-pop-f lh-dim">Days off: ${offs.map(b=>escH(`${b.label||'Off'} ${lhOffDates(b)}${b.allDay?'':' '+lhMinClock(b.startMin)+'–'+lhMinClock(b.endMin)}`)).join('; ')}</div>`:'';
}
// The Line plan is a panel docked in the page flow (above the calendar, below the line summary
// cards) rather than a floating popup, so it never covers the day the owner is looking at.
function lhOpenPop(line){
  const p=$('#lhPop'); if(!p)return;
  lhPopLine=line; p.innerHTML=lhLinePlan(line); p.style.display='block';
}
function lhClosePop(){const p=$('#lhPop');if(p){p.style.display='none';}lhPopLine=0;}
// Focus mode: id of a shipment (keyed by lhItems[].id, as a string) highlighted across every
// day/line it touches on the calendar, with everything else dimmed. Toggling the same id again,
// the "Focused ✕" chip, or Esc clears it. If the item disappears (deleted / poll no longer has
// it), renderLineHoursCalendar clears it automatically — see there.
function lhToggleFocus(id){
  id=String(id);
  lhFocusId=lhFocusId===id?null:id;
  renderLineHoursCalendar(); // also refreshes the open Line panel's rows, see its own setTimeout
  renderLineHoursItems();    // keeps the work list's active-row marker in sync too
}
function lhClearFocus(){
  if(!lhFocusId)return;
  lhFocusId=null;
  renderLineHoursCalendar();
  renderLineHoursItems();
}
// Why a row with hours entered never produced a board segment, for the focus bar's "not on the
// board" message — reads the same state scheduleLane filters on but never changes scheduling.
function lhUnscheduledReason(item,now){
  const vIt=lhViewItem(item,now);
  for(const line of [1,2,3,4]){
    const r=LH.unscheduledReason(vIt,line,now);
    if(r)return r;
  }
  return null;
}
function lhJumpToWorkListRow(id){
  const details=document.querySelector('.lh-list');
  if(details&&'open' in details)details.open=true;
  let row=null;
  for(const tr of document.querySelectorAll('#lhItemsTbl tr.lhrow'))if(tr.dataset.id===String(id)){row=tr;break;}
  if(!row)return;
  if(row.scrollIntoView)try{row.scrollIntoView({block:'center',behavior:'smooth'});}catch(_){}
  row.classList.add('lh-row-flash');
  setTimeout(()=>row.classList.remove('lh-row-flash'),1600);
}
// Detail for a tapped bar: which shipments make up those hours and where the numbers come from.
function lhBlockDetail(key){
  const b=lhBlockInfo[key]; if(!b)return '';
  const now=getNow(), line=b.line;
  const rows=b.parts.map(pt=>{
    const it=lhItems.find(x=>String(x.id)===String(pt.itemId)); if(!it)return '';
    const vIt=lhViewItem(it,now);
    const total=+(it.hours&&it.hours[line])||0;
    const thisDay=LH.workingMinutesElapsed(new Date(pt.s),new Date(pt.e),line)/60;
    let src;
    if(it.type==='Current'){
      const left=LH.remainingHours(it,line,now);
      src=`On the floor now. ${total.toFixed(2)}h entered ${escH(lhFmtDate(new Date(it.updatedAt)))}${it.updatedBy?' by '+escH(it.updatedBy):''}; <b>${left.toFixed(1)}h left</b> after counting down working time since then.`;
      if(pt.kind==='unconfirmed')src+=' <span class="lh-warn">Estimate used up. Update the hours or mark Done.</span>';
    }else if(vIt.date){
      const ready=LH.workableTime(vIt,now);
      const steps=it.type==='PO'?'5h receive + 2h verify/upload + 1h pick':'2h verify/upload + 1h pick';
      src=`${it.type==='PO'?'Arrives':'Verify/upload starts'} ${escH(lhFmtDate(new Date(vIt.date)))}.<br>`
        +`<b>Ready for production ${escH(lhFmtDate(ready))}</b> <span class="lh-dim">(${steps} by the receiving/inventory teams; this doesn't use line time)</span>.<br>`;
      if(it.hold_until)src+=`<span class="lh-dim">Held until ${escH(lhFmtDate(new Date(it.hold_until)))}${it.hold_reason?': '+escH(it.hold_reason):''} — workable date pushed back.</span><br>`;
      if(pt.segStart>ready.getTime()+60000){
        const ahead=[...new Set(LH.scheduleLane(lhViewItems(now),line,now)
          .filter(g=>(g.kind==='work'||g.kind==='unconfirmed')&&String(g.itemId)!==String(it.id)&&g.start.getTime()<pt.segStart&&g.end.getTime()>ready.getTime())
          .map(g=>{const x=lhItems.find(y=>String(y.id)===String(g.itemId));return x?(x.name||x.type):'';}).filter(Boolean))];
        src+=`Starts on line ${line} ${escH(lhFmtDate(new Date(pt.segStart)))}, once the line finishes ${escH(ahead.join(', ')||'earlier work')}.<br>`;
      }else src+=`Starts on line ${line} ${escH(lhFmtDate(new Date(pt.segStart)))}.<br>`;
      src+=`${total.toFixed(2)}h of line ${line} work → done ${escH(lhFmtDate(new Date(pt.segEnd)))}.`;
    }else src='Arrival unknown.';
    return `<tr><td><b>${escH(it.name||it.type)}</b>${it.priority?' ★':''}<div class="lh-dim">${escH(it.type)}</div></td><td class="lh-num">${thisDay.toFixed(1)}h</td><td>${src}${it.note?`<div class="lh-dim">${escH(it.note)}</div>`:''}</td><td><button class="act" data-lh-edit="${escH(String(it.id))}">Edit</button></td></tr>`;
  }).join('');
  return `<div class="lh-tap-h"><b>Line ${line}</b> · ${escH(lhFmtDate(new Date(b.s)))} → ${escH(LH.fmtLAClock(new Date(b.e)))} · <b>${b.hrs.toFixed(1)}h</b> of work<button class="icon" data-lh-tapclose title="Close">✕</button></div>
  <table class="lh-tap-t"><thead><tr><th>Shipment</th><th>This day</th><th>Where the hours come from</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}
// Merges a block's raw per-segment parts into contiguous same-shipment runs, clipped to the
// block's own (possibly blackout-trimmed) bounds — the unit a divider / focus highlight applies to.
function lhSegMerge(b){
  const out=[];
  for(const pt of b.parts){
    const s=Math.max(pt.s,b.s), e=Math.min(pt.e,b.e);
    if(e<=s)continue;
    const last=out[out.length-1];
    if(last&&String(last.itemId)===String(pt.itemId)&&s-last.e<=1000)last.e=e;
    else out.push({itemId:pt.itemId,s,e});
  }
  return out;
}
// Per-shipment overlay for a busy block: thin dividers between shipments at all times (quiet,
// no label, no color) and — when a shipment is focused — a highlighted, labeled slice with
// everything else in the block dimmed. Returns the overlay html plus whether the focused
// shipment (if any) actually lives in this block, so the caller can dim/label the whole bar.
function lhSegOverlay(b,line){
  const segs=lhSegMerge(b);
  let focusMatch=false, html='';
  if(segs.length>1){
    const span=b.e-b.s;
    html=segs.map((sp,i)=>{
      const l=span>0?(sp.s-b.s)/span*100:0, w=span>0?(sp.e-sp.s)/span*100:100;
      const it=lhItems.find(x=>String(x.id)===String(sp.itemId));
      const name=it?(it.name||it.type):'';
      const hrs=LH.workingMinutesElapsed(new Date(sp.s),new Date(sp.e),line)/60;
      const isOn=!!(lhFocusId&&String(sp.itemId)===lhFocusId);
      if(isOn)focusMatch=true;
      const dim=!!(lhFocusId&&!isOn);
      const tip=`${name||'Shipment'}${it?' · '+it.type:''} · ${hrs.toFixed(1)}h · ${lhFmtDate(new Date(sp.s))} → ${LH.fmtLAClock(new Date(sp.e))}`;
      const divCls=i<segs.length-1?' lh-seg-div':'';
      // Focused slices show hours only, never the name (the name lives in the tooltip and the
      // "Focused" chip) — and never by a percent cutoff: lhFitFocusLabels measures real pixels.
      const lblTxt=`${hrs.toFixed(1)}h`;
      return `<i class="lh-seg${isOn?' lh-seg-on':''}${dim?' lh-seg-dim':''}${divCls}" style="left:${l}%;width:${w}%" data-lh-seg="${escH(String(sp.itemId))}" title="${escH(tip)}">${isOn?`<span class="lh-seg-lbl" data-lh-lbl="${escH(lblTxt)}">${escH(lblTxt)}</span>`:''}</i>`;
    }).join('');
  }else if(segs.length===1){
    focusMatch=!!(lhFocusId&&String(segs[0].itemId)===lhFocusId);
  }
  return {html,focusMatch,segs};
}
function lhChipsForDay(line,lane,d,now){
  const ds=d.start.getTime(), de=d.end.getTime();
  const blocks=[], out=[];
  const dimCls=lhFocusId?' lhb-dim':'';
  for(const sg of lane){
    const st=sg.start.getTime(), en=sg.end.getTime();
    const s0=Math.max(st,ds), e0=Math.min(en,de);
    if(sg.kind==='work'||sg.kind==='unconfirmed'){
      if(e0<=s0)continue;
      const last=blocks[blocks.length-1];
      const itm=lhItems.find(x=>x.id===sg.itemId);
      const floor=!itm||itm.type==='Current';
      // Incoming PO/Scrape bars split further on confirm status so a block never straddles
      // confirmed and tentative work — see lib/poconfirm.ts.
      const confKind=floor?'floor':(itm&&lhPoStatus(itm,now).status==='tentative'?'tentative':'confirmed');
      const part={itemId:sg.itemId,kind:sg.kind,s:s0,e:e0,segStart:st,segEnd:en,segHours:sg.hours};
      if(last&&last.kind===sg.kind&&last.floor===floor&&last.confKind===confKind&&s0-last.e<=60000){last.e=e0;last.parts.push(part);} else blocks.push({kind:sg.kind,floor,confKind,s:s0,e:e0,parts:[part]});
      continue;
    }
    if(!sg.hasWork)continue;
    if(sg.trailing){
      const showHere=(st>=ds&&st<de)||sg.carryDay===`${d.year}-${d.month}-${d.day}`;
      if(showHere){
        const a=Math.max(st,ds);
        const l=lhPct(new Date(a)), r=lhPct(new Date(de)), w=r-l;
        out.push(lhBar('lhb-out'+dimCls,l,r,`data-lh-fill="${new Date(a).toISOString()}" title="Line ${line} out of work from ${escH(lhFmtDate(sg.start))}. Click to add work."`,w>=30?'out of work':(w>=12?'out':''),line));
      }
      continue;
    }
    if(e0-s0<10*60000)continue;
    const l=lhPct(new Date(s0)), r=lhPct(new Date(e0));
    out.push(lhBar('lhb-idle'+dimCls,l,r,`data-lh-fill="${new Date(s0).toISOString()}" title="Line ${line} idle ${escH(lhFmtDate(sg.start))} → ${escH(lhFmtDate(sg.end))} (${sg.hours.toFixed(1)}h). Click to add work."`,r-l>=12?'idle':'',line));
  }
  // Cut busy bars around this line's days off so a bar never runs under a blackout.
  const offW=LH.blackoutsOn(d,line).map(b=>b.allDay?[ds,de]:[LH.laTime(d.year,d.month,d.day,Math.floor(b.startMin/60),b.startMin%60).getTime(),LH.laTime(d.year,d.month,d.day,Math.floor(b.endMin/60),b.endMin%60).getTime()]);
  if(offW.length){
    const nb=[];
    for(const b of blocks){
      let pieces=[[b.s,b.e]];
      for(const [os,oe] of offW)pieces=pieces.flatMap(([a,z])=>oe<=a||os>=z?[[a,z]]:[...(os>a?[[a,os]]:[]),...(oe<z?[[oe,z]]:[])]);
      for(const [a,z] of pieces)if(z-a>=60000)nb.push({...b,s:a,e:z});
    }
    blocks.length=0; blocks.push(...nb);
  }
  let dayMatch=false;
  const bars=blocks.map(b=>{
    const l=lhPct(new Date(b.s)), r=lhPct(new Date(b.e));
    const hrs=LH.workingMinutesElapsed(new Date(b.s),new Date(b.e),line)/60;
    const unc=b.kind==='unconfirmed';
    const statusTag=(!unc&&!b.floor)?(b.confKind==='tentative'?'tentative':'confirmed'):'';
    const tip=unc
      ?`Line ${line} · ${hrs.toFixed(1)}h past its estimate, not marked done (${lhFmtDate(new Date(b.s))} → ${LH.fmtLAClock(new Date(b.e))}). Update the hours or mark Done in the work list.`
      :`Line ${line} · ${b.floor?'on the floor':'incoming'}${statusTag?' · '+statusTag:''} · busy ${lhFmtDate(new Date(b.s))} → ${LH.fmtLAClock(new Date(b.e))} · ${hrs.toFixed(1)}h of work`;
    const key=`${line}-${d.year}-${d.month}-${d.day}-${b.s}`;
    lhBlockInfo[key]={line,s:b.s,e:b.e,hrs,parts:b.parts};
    const seg=lhSegOverlay(b,line);
    if(seg.focusMatch)dayMatch=true;
    const soleFocus=seg.segs.length<=1&&seg.focusMatch;
    const dimWhole=!!(lhFocusId&&!seg.focusMatch);
    const tag=statusTag?(statusTag==='tentative'?' TENT':' ✓'):'';
    let label=r-l>=4?`${hrs.toFixed(1)}h${tag}`:'';
    let focusLbl='';
    // A tap on a single-shipment bar focuses that one shipment, same as tapping a slice does.
    const soleItem=seg.segs.length===1?`data-lh-sole="${escH(String(seg.segs[0].itemId))}"`:'';
    if(soleFocus){
      label='';
      const lblTxt=`${hrs.toFixed(1)}h`;
      focusLbl=`<span class="lh-seg-lbl" data-lh-lbl="${escH(lblTxt)}">${escH(lblTxt)}</span>`;
    }else if(seg.segs.length>1&&seg.focusMatch){
      label='';
    }
    const confCls=statusTag?(statusTag==='tentative'?' lhb-potent':' lhb-poconf'):'';
    const cls=(unc?'lhb-unc':(b.floor?'lhb-inc':'lhb-in'+confCls))+(dimWhole?' lhb-dim':'')+(soleFocus?' lh-seg-on':'');
    return lhBar(cls,l,r,`data-lh-busy="${key}" ${soleItem} title="${escH(tip)}"`,label,line,seg.html+focusLbl);
  });
  // Lay bars left to right so nothing ever overlaps (a sliver can't cover its neighbour's label).
  // A bar's position is never inflated to stay visible — correctness beats visibility, so a
  // sliver narrower than a pixel just stays that narrow instead of pushing its neighbours over.
  const all=bars.concat(out).map(h=>{const m=h.match(/left:([\d.]+)%;width:([\d.]+)%/);return {h,l:+m[1],w:+m[2]};}).sort((a,b)=>a.l-b.l);
  let edge=0;
  const html=all.map(x=>{
    let l=Math.max(x.l,edge), w=x.w-(l-x.l);
    if(w<=0)return '';
    edge=l+w;
    const lbl=x.h.match(/<span>([^<]*)<\/span>/)[1];
    const minW=lbl==='out of work'?30:lbl.length*1.6+4;
    return x.h.replace(/left:[\d.]+%;width:[\d.]+%/,(w<3?'padding:0;border-width:0;':'')+'left:'+l+'%;width:'+w+'%').replace('<span>'+lbl+'</span>','<span>'+(w>=minW?lbl:'')+'</span>');
  }).join('');
  return {html,focusMatch:dayMatch};
}
// Focused labels are never cut by a percent-width guess: render the full "X.Xh" text, then
// measure for real and drop it if the slice is too narrow to hold it. Re-run on resize since
// the slices are percent-wide and a window resize changes their real pixel width.
function lhFitFocusLabels(){
  for(const span of document.querySelectorAll('#lhCalendar .lh-seg-lbl')){
    span.textContent=span.dataset.lhLbl||'';
    if(span.scrollWidth>span.clientWidth)span.textContent='';
  }
  // Bar labels ("2.0h TENT" / "4.0h ✓"): measure for real. If the status tag doesn't fit, drop
  // the tag (the bar's own style still says confirmed vs tentative); if even the hours don't fit, drop all.
  // Excludes .lh-seg-lbl: that span is absolutely positioned (inset:0, full bar width) so its
  // bounding box isn't its text width — this loop would always see it as "overflowing" and blank
  // the sole-focus label the first loop just set (the unlabeled full bar on L2 12/21).
  for(const span of document.querySelectorAll('#lhCalendar .lhb > span:not(.lh-seg-lbl)')){
    if(span.dataset.lhFull==null)span.dataset.lhFull=span.textContent||'';
    // The span is inline, so compare its rendered width with the bar's inner width (minus 4px padding each side).
    const bar=span.parentElement, room=bar?bar.clientWidth-8:0;
    const over=()=>span.getBoundingClientRect().width>room+0.5;
    span.textContent=span.dataset.lhFull;
    if(!bar||bar.clientWidth===0||!over())continue; // no layout (hidden/test DOM): leave as-is
    span.textContent=span.dataset.lhFull.replace(/ (TENT|✓)$/,'');
    if(over())span.textContent='';
  }
}
addEventListener('resize',()=>lhFitFocusLabels(),{passive:true});
function lhMinClock(m){const h=Math.floor(m/60),mm=m%60,ap=h>=12?'PM':'AM',h12=h%12||12;return h12+(mm?':'+String(mm).padStart(2,'0'):'')+' '+ap;}
function lhHHMMToMin(v){const m=/^(\d{1,2}):(\d{2})/.exec(v||'');return m?Number(m[1])*60+Number(m[2]):null;}
function lhFmtYmd(s){const [y,m,d]=s.split('-').map(Number);const wd=new Date(Date.UTC(y,m-1,d)).getUTCDay();return `${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][wd]} ${m}/${d}`;}
function lhOffDates(b){return b.startDate===(b.endDate||b.startDate)?lhFmtYmd(b.startDate):`${lhFmtYmd(b.startDate)} – ${lhFmtYmd(b.endDate)}`;}
function lhOffTeams(b){const prod=b.production!==false;const t=[];if(prod)t.push(b.lines.length?'Production L'+b.lines.join(', L'):'Production');if(b.receiving)t.push('Receiving');if(b.inbound)t.push('Inbound');return prod&&b.receiving&&b.inbound&&!b.lines.length?'Everyone off':t.join(' + ')+' off';}
function lhOffWhen(b){return `${lhOffDates(b)} · ${b.allDay?'all day':lhMinClock(b.startMin)+'–'+lhMinClock(b.endMin)} · ${lhOffTeams(b)}`;}
// Days off drawn over a line's track: dark hatched block, label if it fits. Click opens Days off.
function lhOffBars(line,d){
  return LH.blackoutsOn(d,line).map(b=>{
    const s=b.allDay?d.cfg.start:Math.max(d.cfg.start,b.startMin), e=b.allDay?d.cfg.end:Math.min(d.cfg.end,b.endMin);
    if(e<=s)return '';
    const l=lhPctMin(s), r=lhPctMin(e), lbl=b.label||'Off';
    const txt=r-l>=lbl.length*1.6+4?lbl:(r-l>=8?'off':'');
    return `<i class="lh-off${lhFocusId?' lh-off-dim':''}" data-lh-off="${escH(b.id)}" style="left:${l}%;width:${r-l}%" title="${escH(lbl+': '+lhOffWhen(b))}">${escH(txt)}</i>`;
  }).join('');
}
function lhDayBackdrop(d){
  let h='';
  for(let m=LH_AX0+60;m<LH_AX1;m+=60)h+=`<i class="lh-hr" style="left:${lhPctMin(m)}%"></i>`;
  h+=d.cfg.breaks.map(([s,dur])=>`<i class="lh-brk" style="left:${lhPctMin(s)}%;width:${lhPctMin(s+dur)-lhPctMin(s)}%"></i>`).join('');
  if(d.cfg.end<LH_AX1)h+=`<i class="lh-closed" style="left:${lhPctMin(d.cfg.end)}%;right:0"></i>`;
  return h;
}
function renderLineHoursCalendar(){
  const cal=$('#lhCalendar'); if(!cal)return;
  if(!lhAvailable){cal.innerHTML='';$('#lhSummaries').innerHTML='';return;}
  if(lhFocusId&&!lhItems.some(it=>String(it.id)===lhFocusId))lhFocusId=null;
  const focusItem=lhFocusId?lhItems.find(it=>String(it.id)===lhFocusId):null;
  const now=getNow(), np=LH.laParts(now);
  const ref=lhMonthRef||{year:np.year,month:np.month};
  $('#lhWeekLabel').textContent=`${LH_MONTHS[ref.month-1]} ${ref.year}`;
  $('#lhDow').innerHTML=['Mon','Tue','Wed','Thu','Fri'].map(x=>`<div class="dow lh-dow">${x}${lhRuler()}</div>`).join('');
  const lanes={1:lhLaneData(1,now),2:lhLaneData(2,now),3:lhLaneData(3,now),4:lhLaneData(4,now)};
  lhBlockInfo={};
  let focusInMonth=false;
  cal.innerHTML=lhMonthDays(ref.year,ref.month).map(d0=>{
    const d=lhDayBounds(d0);
    const isToday=d.year===np.year&&d.month===np.month&&d.day===np.day;
    const past=d.end.getTime()<now.getTime();
    const nowLine=isToday&&now>=d.start&&now<=d.end?`<i class="lh-now" style="left:${lhPct(now)}%"></i>`:'';
    let anyMatch=false;
    const tracks=[1,2,3,4].map(line=>{
      const chips=past?{html:'',focusMatch:false}:lhChipsForDay(line,lanes[line],d,now);
      if(chips.focusMatch)anyMatch=true;
      return `<div class="lh-slot" data-lh-line="${line}" style="--c:var(--lh${line})"><span class="lh-ln">${line}</span>${chips.html}${lhOffBars(line,d)}</div>`;
    }).join('');
    if(anyMatch)focusInMonth=true;
    const closed=LH.getBlackouts().filter(b=>(!b.lines.length||b.production===false)&&b.startDate<=LH.ymd(d)&&LH.ymd(d)<=(b.endDate||b.startDate));
    const offTag=closed.length?` <span class="lh-offtag" title="${escH(lhOffWhen(closed[0]))}">${escH(closed[0].label||'Closed')}</span>`:'';
    const dayDim=lhFocusId&&!anyMatch?' lh-day-dim':'';
    return `<div class="cell lh-cell-day${d.dim?' dim':''}${isToday?' today':''}${past?' lh-past':''}" data-lh-day="${d.year}-${d.month}-${d.day}"><div class="dnum">${d.month}/${d.day}${isToday?' <span class="lh-today">today</span>':''}${offTag}</div><div class="lh-tracks${dayDim}">${lhDayBackdrop(d)}${tracks}${nowLine}</div></div>`;
  }).join('');
  const fb=$('#lhFocusBar');
  if(fb){
    if(!focusItem){fb.style.display='none';fb.innerHTML='';}
    else if(focusInMonth){
      fb.style.display='';
      fb.innerHTML=`<span class="lh-focuschip">Focused: <b>${escH(focusItem.name||focusItem.type)}</b><button class="icon" data-lh-unfocus title="Exit focus (Esc)">✕</button></span>`;
    }else{
      // No segment anywhere in the displayed month: say so honestly instead of a focus chip
      // that silently highlights nothing. lanes[] already covers the full scheduling horizon,
      // so "scheduled outside the displayed month" and "not on the board at all" are distinct.
      const focusInLane=[1,2,3,4].some(line=>lanes[line].some(sg=>(sg.kind==='work'||sg.kind==='unconfirmed')&&String(sg.itemId)===String(focusItem.id)));
      const reason=focusInLane?'scheduled outside the displayed month':(lhUnscheduledReason(focusItem,now)||'not scheduled on any line');
      fb.style.display='';
      fb.innerHTML=`<span class="lh-focuschip lh-focuschip-empty">${escH(focusItem.name||focusItem.type)} · not on the board: ${escH(reason)}<button class="icon" data-lh-unfocus title="Exit focus (Esc)">✕</button></span>`;
    }
  }
  lhFitFocusLabels();
  setTimeout(()=>{if(lhPopLine){const p=$('#lhPop');if(p&&p.style.display!=='none')p.innerHTML=lhLinePlan(lhPopLine);}},0);
  $('#lhSummaries').innerHTML=[1,2,3,4].map(line=>{
    const s=LH.lineSummary(lhViewItems(now),line,now), lane=lanes[line];
    const firstGap=lane.find(sg=>sg.kind==='gap'&&sg.hasWork);
    let status;
    if(!lane.some(sg=>sg.kind!=='gap'))status='<span class="lh-warn">No work scheduled</span>';
    else if(firstGap&&firstGap.trailing)status=`Out of work <b>${escH(lhFmtDate(firstGap.start))}</b>`;
    else if(firstGap)status=`<span class="lh-warn">Idle <b>${escH(lhFmtDate(firstGap.start))}</b> · ${firstGap.hours.toFixed(1)}h</span>`;
    else status='Fully booked';
    const split=lhConfirmSplit(line,now);
    // Confirmed is the number to staff to; tentative only shows up once there's any of it.
    const hoursHtml=split.tent>0.004
      ?`<b>${split.conf.toFixed(1)}h</b> ✓ + <b>${split.tent.toFixed(1)}h</b> tent`
      :`<b>${s.queuedHours.toFixed(1)}h</b> scheduled`;
    const unk=s.unknownHours>0?`<span class="lh-unk">+ ${s.unknownHours.toFixed(1)}h arrival unknown</span>`:'';
    return `<div class="lh-sum" data-lh-line="${line}" title="Show everything planned on line ${line}" style="--c:var(--lh${line})"><span class="lh-sum-l">Line ${line}</span><span>${hoursHtml}</span><span>${status}</span>${unk}</div>`;
  }).join('');
}
// ---- Add / edit work modal ----
let lhEditId=null;
function lhSyncModalType(){
  const type=$('#lhfType').value;
  $('#lhfDateWrap').style.display=type==='Current'?'none':'';
  $('#lhfDateLbl').textContent=type==='Scrape'?'Verify / upload starts':'Incoming date & time';
  $('#lhfPoStatusWrap').style.display=type==='PO'?'':'none';
  $('#lhfHoldWrap').style.display=type==='Current'?'none':'';
  const unk=$('#lhfUnknown').checked;
  $('#lhfDate').disabled=unk;
  const dt=LH.fromLAInputValue($('#lhfDate').value);
  const holdVal=$('#lhfHold')?.value;
  const holdDt=holdVal?LH.fromLAInputValue(holdVal):null;
  const preview=dt?{type,date:dt.toISOString(),hold_until:holdDt?holdDt.toISOString():null}:null;
  $('#lhfWorkable').textContent=type==='Current'?'':unk?'Arrival unknown: kept off the calendar until you enter a date.':(preview?`Workable ${lhFmtDate(LH.workableTime(preview,getNow()))} (${type==='PO'?'5h receive + 2h verify/upload + 1h pick':'2h verify/upload + 1h pick'}, working time)`:'Pick a date and time');
}
function lhSyncPoStatusField(it){
  $('#lhfPoStatus').value=it&&it.po_status?it.po_status:'auto';
  $('#lhfPoStatus').disabled=lhPoStatusMissing;
  $('#lhfPoStatusHint').style.display=lhPoStatusMissing?'':'none';
}
function lhSyncHoldField(it){
  $('#lhfHold').value=it&&it.hold_until?LH.toLAInputValue(new Date(it.hold_until)):'';
  $('#lhfHoldReason').value=it&&it.hold_reason?it.hold_reason:'';
  $('#lhfHold').disabled=lhHoldMissing;
  $('#lhfHoldReason').disabled=lhHoldMissing;
  $('#lhfHoldHint').style.display=lhHoldMissing?'':'none';
}
function lhOpenModal(it,prefill){
  lhEditId=it?String(it.id):null;
  $('#lhItemTitle').textContent=it?'Edit work':'Add work';
  $('#lhfName').value=it?it.name||'':'';
  $('#lhfType').value=it?it.type:(prefill?'PO':'Current');
  const dt=it&&it.date?new Date(it.date):(prefill||null);
  $('#lhfDate').value=dt?LH.toLAInputValue(dt):'';
  $('#lhfUnknown').checked=!!(it&&it.type!=='Current'&&!it.date);
  [1,2,3,4].forEach(l=>{
    $('#lhfH'+l).value=it&&it.hours&&it.hours[l]?it.hours[l]:'';
    $('#lhfD'+l).checked=!!(it&&it.done&&it.done[l]);
    $('#lhfD'+l).parentElement.style.display=it?'':'none';
  });
  $('#lhfPri').checked=!!(it&&it.priority);
  $('#lhfNote').value=it?it.note||'':'';
  const now=getNow();
  let upd='';
  if(it&&it.updatedAt){
    upd=`Updated ${escH(LH.fmtLAWeekdayClock(new Date(it.updatedAt)))}${it.updatedBy?' by '+escH(it.updatedBy):''}${LH.isStale(it,now)?' <span class="lh-warn">⚠ stale, over a working day old</span>':''}`;
  }
  $('#lhfUpdated').innerHTML=upd;
  $('#lhfDelete').style.display=it?'':'none';
  lhSyncPoStatusField(it);
  lhSyncHoldField(it);
  lhSyncModalType();
  $('#lhItemOverlay').classList.add('on');
}
function lhCloseModal(){$('#lhItemOverlay').classList.remove('on');lhEditId=null;}
function lhSaveModal(){
  const name=$('#lhfName').value.trim();
  if(!name){alert('Enter a name (PO #, scrape name, ARC…).');return;}
  const type=$('#lhfType').value;
  const unknown=type!=='Current'&&$('#lhfUnknown').checked;
  const dt=type==='Current'||unknown?null:LH.fromLAInputValue($('#lhfDate').value);
  if(type!=='Current'&&!unknown&&!dt){alert((type==='PO'?'Enter the arrival date and time':'Enter when verify/upload starts')+', or tick "Arrival unknown".');return;}
  const hours={},done={};
  [1,2,3,4].forEach(l=>{const v=parseFloat($('#lhfH'+l).value);if(!isNaN(v)&&v>0)hours[l]=v;if($('#lhfD'+l).checked)done[l]=true;});
  // The Arrival status select only applies to POs, and is read-only (so never applied) while
  // supabase/08_po_status.sql hasn't been run — either way, an existing override must survive
  // untouched rather than getting nulled out by an unrelated edit.
  const poStatusSel=$('#lhfPoStatus').value;
  const applyPoStatus=type==='PO'&&!lhPoStatusMissing;
  // Hold fields only apply to PO/Scrape rows, and only once supabase/09_hold_until.sql is run —
  // same "don't null out an existing override on an unrelated edit" rule as po_status. Hold is
  // ALWAYS saved via lhSaveHold -> db.updateLineHoursItemHold, never through lhSaveItem/upsert.
  const holdVal=$('#lhfHold').value;
  const holdDt=holdVal?LH.fromLAInputValue(holdVal):null;
  const holdReason=$('#lhfHoldReason').value.trim()||null;
  const applyHold=type!=='Current'&&!lhHoldMissing;
  const it=lhEditId?lhItems.find(x=>String(x.id)===lhEditId):null;
  if(it){
    const prevHoldUntil=it.hold_until??null, prevHoldReason=it.hold_reason??null;
    const wasCurrent=it.type==='Current';
    it.name=name;it.type=type;it.date=dt?dt.toISOString():null;it.hours=hours;it.done=done;
    it.priority=$('#lhfPri').checked;it.note=$('#lhfNote').value;
    if(applyPoStatus)it.po_status=poStatusSel==='auto'?null:poStatusSel;
    if(applyHold){it.hold_until=holdDt?holdDt.toISOString():null;it.hold_reason=holdDt?holdReason:null;}
    if(type==='Current'&&!wasCurrent)lhStampFloorOrder(it); // goes to the end of the floor
    lhTouch(it);lhSaveItem(it);
    if(applyHold&&(it.hold_until!==prevHoldUntil||it.hold_reason!==prevHoldReason))lhSaveHold(it);
  }else{
    const n={id:'lh'+Date.now(),name,type,date:dt?dt.toISOString():null,hours,priority:$('#lhfPri').checked,done:{},updatedAt:getNow().toISOString(),updatedBy:lhEditingAs||undefined,note:$('#lhfNote').value,po_status:applyPoStatus&&poStatusSel!=='auto'?poStatusSel:null,hold_until:applyHold&&holdDt?holdDt.toISOString():null,hold_reason:applyHold&&holdDt?holdReason:null};
    if(type==='Current')n.sortOrder=lhNextFloorOrder(n);
    lhItems.push(n);
    // Hold update must land AFTER the insert, or it matches 0 rows and the hold is silently lost.
    void db.upsertLineHoursItem(n, n.sortOrder??(lhItems.length-1)).then(()=>{if(n.hold_until)lhSaveHold(n);}).catch(()=>{});
  }
  lhCloseModal();renderLineHoursItems();renderLineHoursCalendar();
}
function renderLhNames(){
  $('#lhNamesList').innerHTML=lhPeople.length
    ?lhPeople.map(p=>`<div class="lh-names"><span>${escH(p)}</span><button data-lh-del-name="${escH(p)}" title="Remove">✕</button></div>`).join('')
    :'<div class="note">No names yet.</div>';
}
$('#lhEditingAs')?.addEventListener('change',e=>{lhEditingAs=e.target.value;});
$('#lhManageNames')?.addEventListener('click',()=>{renderLhNames();$('#lhNamesOverlay').classList.add('on');});
$('#lhNamesClose')?.addEventListener('click',()=>$('#lhNamesOverlay').classList.remove('on'));
$('#lhAddNameBtn')?.addEventListener('click',()=>{
  const input=$('#lhNewName'); const name=input.value.trim();
  if(!name||lhPeople.includes(name)){input.value='';return;}
  lhPeople.push(name);
  void db.upsertLineHoursPerson(name, lhPeople.length-1);
  input.value='';
  renderLhNames();renderLineHoursShell();
});
$('#lhNamesList')?.addEventListener('click',e=>{
  const b=e.target.closest('[data-lh-del-name]'); if(!b)return;
  const name=b.dataset.lhDelName;
  lhPeople=lhPeople.filter(n=>n!==name);
  void db.deleteLineHoursPerson(name);
  renderLhNames();renderLineHoursShell();
});
// ---- Days off / blackouts ----
function renderLhOff(){
  const today=LH.ymd(LH.laParts(getNow()));
  const list=lhBlackouts.slice().sort((a,b)=>a.startDate.localeCompare(b.startDate));
  $('#lhOffList').innerHTML=list.length
    ?list.map(b=>`<div class="lh-names${(b.endDate||b.startDate)<today?' lh-offpast':''}"><span><b>${escH(b.label||'Off')}</b> <span class="lh-dim">${escH(lhOffWhen(b))}</span></span><button data-lh-del-off="${escH(b.id)}" title="Remove">✕</button></div>`).join('')
    :'<div class="note">No days off yet.</div>';
}
function lhSyncOffForm(){
  $('#lhoTimes').style.display=$('#lhoAllDay').checked?'none':'flex';
  const all=$('#lhoAll').checked;
  document.querySelectorAll('[data-lh-oline]').forEach(c=>{c.disabled=all;if(all)c.checked=false;});
  $('#lhoLinesField').style.display=$('#lhoProd').checked?'':'none';
}
function lhOpenOff(){
  lhClosePop(); renderLhOff(); $('#lhoErr').textContent='';
  if(!$('#lhoFrom').value)$('#lhoFrom').value=LH.ymd(LH.laParts(getNow()));
  lhSyncOffForm(); $('#lhOffOverlay').classList.add('on');
}
function lhOffChanged(){LH.setBlackouts(lhBlackouts);renderLhOff();renderLineHoursItems();renderLineHoursCalendar();}
$('#lhDaysOff')?.addEventListener('click',e=>{e.stopPropagation();lhOpenOff();});
$('#lhoAllDay')?.addEventListener('change',lhSyncOffForm);
$('#lhoAll')?.addEventListener('change',lhSyncOffForm);
$('#lhoProd')?.addEventListener('change',lhSyncOffForm);
$('#lhoHoliday')?.addEventListener('click',()=>{$('#lhoProd').checked=true;$('#lhoRecv').checked=true;$('#lhoInb').checked=true;$('#lhoAll').checked=true;if(!$('#lhoLabel').value.trim())$('#lhoLabel').value='Holiday';lhSyncOffForm();});
$('#lhoClose')?.addEventListener('click',()=>$('#lhOffOverlay').classList.remove('on'));
$('#lhoAdd')?.addEventListener('click',()=>{
  const err=$('#lhoErr'), from=$('#lhoFrom').value, to=$('#lhoTo').value||from;
  if(!from){err.textContent='Pick a start date.';return;}
  if(to<from){err.textContent='The end date is before the start date.';return;}
  const allDay=$('#lhoAllDay').checked; let sm=7*60, em=16*60;
  if(!allDay){sm=lhHHMMToMin($('#lhoStart').value);em=lhHHMMToMin($('#lhoEnd').value);if(sm==null||em==null||em<=sm){err.textContent='The end time must be after the start time.';return;}}
  const production=$('#lhoProd').checked, receiving=$('#lhoRecv').checked, inbound=$('#lhoInb').checked;
  if(!production&&!receiving&&!inbound){err.textContent='Tick at least one team.';return;}
  const allLines=!production||$('#lhoAll').checked;
  const lines=allLines?[]:Array.from(document.querySelectorAll('[data-lh-oline]')).filter(c=>c.checked).map(c=>Number(c.dataset.lhOline));
  if(!allLines&&!lines.length){err.textContent='Pick at least one line, or All lines.';return;}
  const b={id:'lhbo-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),label:$('#lhoLabel').value.trim(),startDate:from,endDate:to,allDay,startMin:sm,endMin:em,lines,production,receiving,inbound};
  lhBlackouts.push(b);
  try{void db.upsertLineHoursBlackout(b,lhEditingAs);}catch(e2){console.error('save blackout failed',e2);}
  err.textContent='';$('#lhoLabel').value='';$('#lhoTo').value='';$('#lhoProd').checked=true;$('#lhoRecv').checked=false;$('#lhoInb').checked=false;lhSyncOffForm();
  lhOffChanged();
});
$('#lhOffList')?.addEventListener('click',e=>{
  const x=e.target.closest('[data-lh-del-off]'); if(!x)return;
  const id=x.dataset.lhDelOff; lhBlackouts=lhBlackouts.filter(b=>b.id!==id);
  try{void db.deleteLineHoursBlackout(id);}catch(e2){console.error('delete blackout failed',e2);}
  lhOffChanged();
});
function lhShiftMonth(k){
  const np=LH.laParts(getNow()); const r=lhMonthRef||{year:np.year,month:np.month};
  const m=r.month-1+k; lhMonthRef={year:r.year+Math.floor(m/12),month:((m%12)+12)%12+1};
  renderLineHoursCalendar();
}
$('#lhPrevWeek')?.addEventListener('click',()=>lhShiftMonth(-1));
$('#lhNextWeek')?.addEventListener('click',()=>lhShiftMonth(1));
$('#lhThisWeek')?.addEventListener('click',()=>{lhMonthRef=null;renderLineHoursCalendar();});
$('#lhAddWorkBtn')?.addEventListener('click',()=>lhOpenModal(null,null));
// Tap any part of a line's bar (or a line's summary card) to open that line's plan, docked above
// the calendar so it never covers a day. A shipment's own slice of a divided bar — or the whole
// bar, if it's a single shipment — also focuses that shipment; tapping it again unfocuses it.
$('#lhCalendar')?.addEventListener('click',e=>{
  if(e.target.closest('[data-lh-off]')){e.stopPropagation();lhOpenOff();return;}
  const seg=e.target.closest('[data-lh-seg]');
  const busy=e.target.closest('[data-lh-busy]');
  if(seg||busy){
    e.stopPropagation();
    lhOpenPop(Number((seg||busy).closest('[data-lh-line]').dataset.lhLine));
    const itemId=seg?seg.dataset.lhSeg:busy.dataset.lhSole;
    if(itemId)lhToggleFocus(itemId);
    return;
  }
  const fill=e.target.closest('[data-lh-fill]');
  if(fill){lhOpenModal(null,new Date(fill.dataset.lhFill));return;}
  const cell=e.target.closest('[data-lh-day]');
  if(cell&&!cell.classList.contains('lh-past')){
    const [y,m,d]=cell.dataset.lhDay.split('-').map(Number);
    let at=LH.laTime(y,m,d,7,0); const now=getNow(); if(at<now)at=now;
    lhOpenModal(null,at);
  }
});
$('#lhPop')?.addEventListener('click',e=>{
  e.stopPropagation();
  if(e.target.closest('[data-lh-popclose]')){lhClosePop();lhClearFocus();return;}
  const show=e.target.closest('[data-lh-show]');
  if(show){lhJumpToWorkListRow(show.dataset.lhShow);return;}
  const ed=e.target.closest('[data-lh-edit]');
  if(ed){const it=lhItems.find(x=>String(x.id)===ed.dataset.lhEdit);if(it){lhClosePop();lhOpenModal(it,null);}return;}
  const fr=e.target.closest('[data-lh-focus]');
  if(fr){lhToggleFocus(fr.dataset.lhFocus);}
});
$('#lhSummaries')?.addEventListener('click',e=>{
  const c=e.target.closest('[data-lh-line]'); if(!c)return;
  e.stopPropagation(); lhOpenPop(Number(c.dataset.lhLine));
});
$('#lhFocusBar')?.addEventListener('click',e=>{if(e.target.closest('[data-lh-unfocus]'))lhClearFocus();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){lhClosePop();lhClearFocus();lhClearSelection();}});
$('#lhfType')?.addEventListener('change',lhSyncModalType);
$('#lhfUnknown')?.addEventListener('change',lhSyncModalType);
$('#lhfDate')?.addEventListener('input',lhSyncModalType);
$('#lhfDate')?.addEventListener('change',lhSyncModalType);
$('#lhfHold')?.addEventListener('input',lhSyncModalType);
$('#lhfHold')?.addEventListener('change',lhSyncModalType);
$('#lhfCancel')?.addEventListener('click',lhCloseModal);
$('#lhfSave')?.addEventListener('click',lhSaveModal);
$('#lhfDelete')?.addEventListener('click',()=>{
  if(!lhEditId||!confirm('Clear this shipment? It moves to Archive.'))return;
  const id=lhEditId; lhItems=lhItems.filter(x=>String(x.id)!==id);
  void db.deleteLineHoursItem(id); lhCloseModal(); renderLineHoursItems(); renderLineHoursCalendar();
});
// Visual-only: grows the name textarea as the user types. Saving still happens on 'change' below.
// A stray \n/\r that lands here some other way than paste (e.g. a drag-and-drop) is stripped live
// too, so the textarea never shows more than one line — full whitespace-collapse/trim is applied
// on save and on paste (see lhCleanName).
$('#lhItemsTbl')?.addEventListener('input',e=>{
  const nameEl=e.target.closest('textarea.lhw-name'); if(!nameEl)return;
  if(/[\r\n]/.test(nameEl.value)){
    const pos=nameEl.value.slice(0,nameEl.selectionStart).replace(/[\r\n]/g,' ').length;
    nameEl.value=nameEl.value.replace(/[\r\n]/g,' ');
    nameEl.selectionStart=nameEl.selectionEnd=pos;
  }
  lhGrowName(nameEl);
});
// A paste can carry multi-line text (e.g. copied from a spreadsheet) — clean it the same way a
// save would, right at the paste point, so the textarea never shows more than one line.
// A name is one line of text, not a paragraph — Enter (or Shift+Enter, which a textarea would
// otherwise treat as a line break) commits the edit, same as blurring an input used to, instead
// of inserting a newline.
$('#lhItemsTbl')?.addEventListener('keydown',e=>{
  if(e.key!=='Enter')return;
  const nameEl=e.target.closest('textarea.lhw-name'); if(!nameEl)return;
  e.preventDefault(); nameEl.blur();
});
$('#lhItemsTbl')?.addEventListener('change',e=>{
  const tr=e.target.closest('tr.lhrow'); if(!tr)return;
  const it=lhItems.find(x=>String(x.id)===tr.dataset.id); if(!it)return;
  const fieldInput=e.target.closest('[data-lh-field]');
  if(fieldInput){
    const f=fieldInput.dataset.lhField;
    if(f==='priority')it.priority=fieldInput.checked;
    else if(f==='date'){const d=LH.fromLAInputValue(fieldInput.value);it.date=d?d.toISOString():null;}
    else if(f==='po_status'){if(lhPoStatusMissing)return;it.po_status=fieldInput.value==='auto'?null:fieldInput.value;}
    else if(f==='hold_until'){
      // Hold is saved ONLY via lhSaveHold -> db.updateLineHoursItemHold, never lhSaveItem/upsert.
      if(lhHoldMissing)return;
      const d=LH.fromLAInputValue(fieldInput.value);
      it.hold_until=d?d.toISOString():null;
      if(!d)it.hold_reason=null;
      lhTouch(it);lhSaveHold(it);renderLineHoursItems();renderLineHoursCalendar();
      return;
    }else if(f==='hold_reason'){
      if(lhHoldMissing)return;
      it.hold_reason=fieldInput.value.trim()||null;
      lhTouch(it);lhSaveHold(it);renderLineHoursItems();renderLineHoursCalendar();
      return;
    }
    else if(f==='type'){
      const wasCurrent=it.type==='Current';
      it.type=fieldInput.value;
      if(it.type==='Current'&&!wasCurrent)lhStampFloorOrder(it); // goes to the end of the floor
    }
    else if(f==='name')it.name=lhCleanName(fieldInput.value);
    else it[f]=fieldInput.value;
    lhTouch(it);lhSaveItem(it);renderLineHoursItems();renderLineHoursCalendar();
    return;
  }
  const hrsInput=e.target.closest('[data-lh-hrs]');
  if(hrsInput){
    const line=Number(hrsInput.dataset.lhHrs);
    const v=parseFloat(hrsInput.value);
    it.hours=it.hours||{};
    it.hours[line]=isNaN(v)?0:Math.max(0,v);
    lhTouch(it);lhSaveItem(it);renderLineHoursItems();renderLineHoursCalendar();
    return;
  }
  const unkInput=e.target.closest('[data-lh-unknown]');
  if(unkInput){
    if(unkInput.checked){it.date=null;lhTouch(it);lhSaveItem(it);renderLineHoursItems();renderLineHoursCalendar();}
    else{unkInput.checked=true;const di=tr.querySelector('[data-lh-field="date"]');if(di){di.focus();if(di.showPicker)try{di.showPicker();}catch(_){}}}
    return;
  }
  const doneInput=e.target.closest('[data-lh-done]');
  if(doneInput){
    const line=Number(doneInput.dataset.lhDone);
    it.done=it.done||{};
    it.done[line]=doneInput.checked;
    lhTouch(it);lhSaveItem(it);renderLineHoursItems();renderLineHoursCalendar();
  }
});
$('#lhItemsTbl')?.addEventListener('click',e=>{
  const up=e.target.closest('[data-lh-up]');
  if(up){lhShiftFloor(up.closest('tr.lhrow').dataset.id,-1);return;}
  const down=e.target.closest('[data-lh-down]');
  if(down){lhShiftFloor(down.closest('tr.lhrow').dataset.id,1);return;}
  const focusRow=e.target.closest('[data-lh-focus-row]');
  if(focusRow){lhToggleFocus(focusRow.closest('tr.lhrow').dataset.id);lhScrollBoardIntoView();return;}
  const openev=e.target.closest('[data-lh-openev]');
  if(openev){
    const id=+openev.dataset.lhOpenev;
    switchTab('cal');
    role==='admin'?openEvent(id):openEventView(id);
    return;
  }
  const del=e.target.closest('[data-lh-delete]');
  if(del){
    const tr=del.closest('tr.lhrow');
    const id=tr.dataset.id;
    if(!confirm('Clear this shipment? It moves to Archive.'))return;
    lhItems=lhItems.filter(x=>String(x.id)!==id);
    void db.deleteLineHoursItem(id);
    renderLineHoursItems();renderLineHoursCalendar();
    return;
  }
  const poauto=e.target.closest('[data-lh-poauto]');
  if(poauto){
    const it=lhItems.find(x=>String(x.id)===poauto.dataset.lhPoauto);
    if(it){it.po_status=null;lhTouch(it);lhSaveItem(it);renderLineHoursItems();renderLineHoursCalendar();}
    return;
  }
  const holdclear=e.target.closest('[data-lh-holdclear]');
  if(holdclear){
    const it=lhItems.find(x=>String(x.id)===holdclear.dataset.lhHoldclear);
    if(it){it.hold_until=null;it.hold_reason=null;lhTouch(it);lhSaveHold(it);renderLineHoursItems();renderLineHoursCalendar();}
    return;
  }
  const add=e.target.closest('#lhAddItemBtn');
  if(add){
    const name=lhCleanName($('#lhAddName').value);
    if(!name){alert('Enter a name.');return;}
    const type=$('#lhAddType').value;
    const dateInputVal=$('#lhAddDate').value;
    const date=type!=='Current'&&dateInputVal?(LH.fromLAInputValue(dateInputVal)||getNow()).toISOString():null;
    const hours={};
    [1,2,3,4].forEach(line=>{
      const v=parseFloat($('#lhAddHrs'+line).value);
      if(!isNaN(v)&&v>0)hours[line]=v;
    });
    const newItem={id:'lh'+Date.now(),name,type,date,hours,priority:false,done:{},updatedAt:getNow().toISOString(),updatedBy:lhEditingAs||undefined,note:''};
    if(type==='Current')newItem.sortOrder=lhNextFloorOrder(newItem);
    lhItems.push(newItem);
    void db.upsertLineHoursItem(newItem, newItem.sortOrder??(lhItems.length-1));
    renderLineHoursItems();renderLineHoursCalendar();
  }
});

// ===== Drag-select hour tiles + Excel-style Sum bar (view only — never writes) =====
// Pure rectangle/toggle/sum math lives in lib/lhselect.ts; everything here is DOM wiring:
// which tile a pointer event landed on, painting the highlight class, and the bar's text.
function lhRowOrder(){return Array.from($$('#lhItemsTbl tr.lhrow')).map(tr=>tr.dataset.id);}
function lhTileFromEl(el){
  const td=el&&el.closest&&el.closest('td.lhw-h[data-lh-line]'); if(!td)return null;
  const tr=td.closest('tr.lhrow'); if(!tr)return null;
  return {itemId:tr.dataset.id,line:Number(td.dataset.lhLine)};
}
function lhTileLookup(){
  const m=new Map();
  $$('#lhItemsTbl td.lhw-h[data-lh-line]').forEach(td=>{
    const tr=td.closest('tr.lhrow'); if(!tr)return;
    const key=LHSEL.tileKey(tr.dataset.id,Number(td.dataset.lhLine));
    const hrsInput=td.querySelector('[data-lh-hrs]');
    const doneInput=td.querySelector('[data-lh-done]');
    m.set(key,{hours:hrsInput?(parseFloat(hrsInput.value)||0):0,done:!!(doneInput&&doneInput.checked)});
  });
  return m;
}
function lhRenderSumBar(lookup){
  const bar=$('#lhSumBar'); if(!bar)return;
  if(!lhSelected.size){bar.style.display='none';bar.textContent='';return;}
  const s=LHSEL.summarize(lhSelected,k=>lookup.get(k));
  const lines=Object.keys(s.byLine).map(Number).sort((a,b)=>a-b);
  bar.textContent='';
  const sumEl=document.createElement('span');
  if(lines.length===0){
    // Only one line is selected (summarize only fills byLine when >1 lines are present) —
    // color the Sum itself in that line's color.
    const soloLine=LHSEL.parseTileKey(lhSelected.values().next().value).line;
    sumEl.classList.add('lh-sum-solo');
    sumEl.style.setProperty('--c',`var(--lh${soloLine})`);
  }
  sumEl.textContent=`Sum: ${s.sum.toFixed(1)} h`;
  bar.appendChild(sumEl);
  for(const ln of lines){
    bar.appendChild(document.createTextNode(' · '));
    const part=document.createElement('span');
    part.className='lh-sum-ln';
    part.style.setProperty('--c',`var(--lh${ln})`);
    part.textContent=`L${ln} ${s.byLine[ln].toFixed(1)}`;
    bar.appendChild(part);
  }
  bar.style.display='';
}
// Re-applies the highlight + Sum bar after every Line Hours render, dropping any selected key
// whose tile no longer exists (renderLineHoursItems rebuilds the whole table each time).
function lhRenderSelection(){
  const lookup=lhTileLookup();
  lhSelected=LHSEL.pruneSelection(lhSelected,new Set(lookup.keys()));
  $$('#lhItemsTbl td.lhw-h[data-lh-line]').forEach(td=>{
    const tr=td.closest('tr.lhrow'); if(!tr)return;
    const key=LHSEL.tileKey(tr.dataset.id,Number(td.dataset.lhLine));
    td.classList.toggle('lh-tile-sel',lhSelected.has(key));
  });
  lhRenderSumBar(lookup);
}
function lhClearSelection(){
  if(!lhSelected.size)return;
  lhSelected=new Set();lhSelAnchor=null;
  lhRenderSelection();
}
$('#lhItemsTbl')?.addEventListener('mousedown',e=>{
  const hrsInput=e.target.closest('[data-lh-hrs]');
  if(hrsInput){
    const tile=lhTileFromEl(hrsInput); if(!tile)return;
    // Cmd/Ctrl/Shift-click on the number selects/extends same as the tile body. A plain
    // mousedown here is only a *pending* start — no preventDefault, so a plain click still
    // focuses the input and lets you type; it only becomes a drag in lhDragOver below.
    if(e.metaKey||e.ctrlKey){
      e.preventDefault();
      lhSelected=LHSEL.toggleKey(lhSelected,LHSEL.tileKey(tile.itemId,tile.line));
      lhSelAnchor=tile;
      lhRenderSelection();
      return;
    }
    if(e.shiftKey&&lhSelAnchor){
      e.preventDefault();
      lhSelected=new Set(LHSEL.rectKeys(lhRowOrder(),lhSelAnchor,tile));
      lhRenderSelection();
      return;
    }
    lhPendingStart={tile,x:e.clientX,y:e.clientY,el:hrsInput};
    return;
  }
  // Never starts a selection from an input/select/textarea/button/link or the Done label —
  // those keep working exactly as before, and get no preventDefault from us.
  if(e.target.closest('input,select,textarea,button,a,label'))return;
  const tile=lhTileFromEl(e.target); if(!tile)return;
  e.preventDefault(); // blocks native text-selection drag across the table
  if(e.metaKey||e.ctrlKey){
    lhSelected=LHSEL.toggleKey(lhSelected,LHSEL.tileKey(tile.itemId,tile.line));
    lhSelAnchor=tile;
    lhRenderSelection();
    return;
  }
  if(e.shiftKey&&lhSelAnchor){
    lhSelected=new Set(LHSEL.rectKeys(lhRowOrder(),lhSelAnchor,tile));
    lhRenderSelection();
    return;
  }
  // Plain mousedown: starts a drag rectangle anchored here. A mouseup with no movement in
  // between just leaves this single tile selected — the "plain click selects one tile" case.
  lhSelAnchor=tile;
  lhDragging=true;
  document.body.classList.add('lh-no-select');
  lhSelected=new Set(LHSEL.rectKeys(lhRowOrder(),tile,tile));
  lhRenderSelection();
});
// Converts a pending start (mousedown on the hours number) into a real drag once the pointer,
// button still held, enters a different tile or travels more than ~6px from the mousedown point.
function lhMaybeConvertPendingStart(e){
  if(!lhPendingStart)return false;
  if(!(e.buttons&1)){lhPendingStart=null;return false;}
  const {tile:startTile,x,y,el}=lhPendingStart;
  const tile=lhTileFromEl(e.target);
  const movedToOtherTile=tile&&(tile.itemId!==startTile.itemId||tile.line!==startTile.line);
  const movedFar=Math.hypot(e.clientX-x,e.clientY-y)>6;
  if(!movedToOtherTile&&!movedFar)return false;
  lhPendingStart=null;
  el.blur();
  const sel=window.getSelection&&window.getSelection(); if(sel)sel.removeAllRanges();
  lhSelAnchor=startTile;
  lhDragging=true;
  document.body.classList.add('lh-no-select');
  lhSelected=new Set(LHSEL.rectKeys(lhRowOrder(),startTile,tile||startTile));
  lhRenderSelection();
  return true;
}
function lhDragOver(e){
  if(lhMaybeConvertPendingStart(e))return;
  if(!lhDragging||!lhSelAnchor)return;
  const tile=lhTileFromEl(e.target); if(!tile)return;
  lhSelected=new Set(LHSEL.rectKeys(lhRowOrder(),lhSelAnchor,tile));
  lhRenderSelection();
}
document.addEventListener('mouseover',lhDragOver);
document.addEventListener('mousemove',lhDragOver);
document.addEventListener('mouseup',()=>{
  // A mouseup before conversion cancels the pending start — nothing gets selected and the
  // input (already focused by the native mousedown) keeps focus, same as today.
  lhPendingStart=null;
  if(!lhDragging)return;
  lhDragging=false;
  document.body.classList.remove('lh-no-select');
});
// Esc (see the keydown listener above) and a mousedown outside the tiles/Sum bar both clear.
document.addEventListener('mousedown',e=>{
  if(!lhSelected.size)return;
  if(e.target.closest('#lhSumBar,td.lhw-h,input,select,textarea,button,a,label'))return;
  lhClearSelection();
});

// ===== 3PL Inbound tab =====
// Separate Supabase tables (tpl_inbound / tpl_locations), loaded and saved independently of the
// rest of the app's data — same shell pattern as Line Hours (loadLineHours/renderLineHoursShell).
// Pure logic (scope, location resolution, chip text, hold rule) lives in lib/tplinbound.ts;
// everything here is DOM-only. Every write below is a single targeted update — no full-row
// upsert — so an app edit never clobbers a field a feed run (or another edit) just wrote.
async function loadTplInbound(){
  try{
    const loader=db.loadTplInboundData;
    if(typeof loader!=='function'){tplAvailable=false;return;}
    const d=await loader();
    tplItems=d.items;
    tplLocations=d.locations&&d.locations.length?d.locations:TPL.DEFAULT_TPL_LOCATIONS;
    tplAvailable=true;
  }catch(e){
    tplAvailable=false;
    if(!e||e.name!=='LineHoursTablesMissingError'){
      // eslint-disable-next-line no-console
      console.error('loadTplInbound failed',e);
    }
  }
}
function renderTplShell(){
  const missingEl=$('#tplMissing'), bodyEl=$('#tplBody');
  if(!missingEl||!bodyEl)return;
  missingEl.style.display=tplAvailable?'none':'';
  bodyEl.style.display=tplAvailable?'':'none';
  if(!tplAvailable)return;
  renderTplLegend();
}
function tplDisplayLocations(){
  return TPL.sortLocationsForDisplay(tplLocations.length?tplLocations:TPL.DEFAULT_TPL_LOCATIONS);
}
function renderTplLegend(){
  const el=$('#tplLegend'); if(!el)return;
  const locs=tplDisplayLocations();
  const tql=locs.filter(l=>l.code==='TQL');
  const rest=locs.filter(l=>l.code!=='TQL');
  const chip=l=>{
    const hidden=tplHiddenLocations.has(l.code);
    return `<span class="tpl-leg-pair">`
      +`<button type="button" class="tpl-leg-item${hidden?' tpl-leg-hidden':''}" data-tpl-legtoggle="${escH(l.code)}" title="Click to show/hide this location on the calendar">`
      +`<i class="dot" style="background:${escH(l.color)}"></i>${escH(l.badge)} ${escH(l.name)}</button>`
      +`<button type="button" class="tpl-leg-edit" data-tpl-legedit="${escH(l.code)}" title="Rename, recolor, or set the address">✎</button>`
      +`</span>`;
  };
  el.innerHTML=tql.map(chip).join('')
    +(rest.length?`<span class="tpl-leg-group">AB</span>`:'')
    +rest.map(chip).join('');
}
// Recomputes which POs are on both the ARC calendar and 3PL Inbound right now, from the live
// `events`/`tplItems` arrays — called once per renderAll() so the flag always reflects current
// state (fixing either side, or marking a 3PL row Received, makes it disappear on the next render).
function tplRecomputeDuplicates(){
  dupPoEntries=tplAvailable?DUPO.findDuplicatePos(events,tplItems):[];
  dupEventPoMap=new Map();dupTplPoMap=new Map();dupCalTooltipByPo=new Map();dupTplTooltipByPo=new Map();
  const locs=tplDisplayLocations();
  for(const entry of dupPoEntries){
    dupCalTooltipByPo.set(entry.po,DUPO.calendarBadgeTooltip(entry.po,entry.tplItems,locs));
    dupTplTooltipByPo.set(entry.po,DUPO.tplBadgeTooltip(entry.po,entry.events));
    for(const ev of entry.events){
      const arr=dupEventPoMap.get(ev)||[];arr.push(entry.po);dupEventPoMap.set(ev,arr);
    }
    for(const it of entry.tplItems){
      const arr=dupTplPoMap.get(it)||[];arr.push(entry.po);dupTplPoMap.set(it,arr);
    }
  }
}
function dupPoBadgeHtml(pos,tooltipByPo){
  if(!pos||!pos.length)return'';
  const title=pos.map(p=>tooltipByPo.get(p)).filter(Boolean).join(' ');
  return `<span class="dup-po-badge" data-duppo="${escH(pos.join(','))}" title="${escH(title)}">⚠</span>`;
}
// Same wording as DUPO.bannerText, but with each PO number as a clickable button instead of
// plain text, so the banner can jump straight to that PO's 3PL popup.
function renderDupPoBanner(){
  const n=dupPoEntries.length;
  let html='';
  if(n){
    const list=dupPoEntries.map(d=>`<button type="button" class="dup-po-link" data-duppo-jump="${escH(d.po)}">${escH(d.po)}</button>`).join(', ');
    html=`⚠ ${n} PO${n===1?'':'s'} ${n===1?'is':'are'} on both the ARC calendar and 3PL Inbound: ${list}. Each should be in only one place.`;
  }
  for(const sel of ['#calDupBanner','#tplDupBanner']){
    const el=$(sel); if(!el)continue;
    el.innerHTML=html;
    el.style.display=html?'':'none';
  }
}
document.addEventListener('click',e=>{
  const btn=e.target&&e.target.closest&&e.target.closest('[data-duppo-jump]');
  if(!btn)return;
  switchTab('tpl');
  openTplEvent(btn.dataset.duppoJump);
});
function tplDayChipsHtml(ds,onlyLocCode){
  let dayItems=tplItems.filter(it=>it.arrivalDate===ds);
  dayItems=onlyLocCode
    ?dayItems.filter(it=>it.locationCode===onlyLocCode)
    :dayItems.filter(it=>TPL.isLocationVisible(it.locationCode,tplHiddenLocations));
  if(tplFilter.q)dayItems=dayItems.filter(it=>TPL.tplItemMatchesSearch(it,tplLocations,tplFilter.q));
  dayItems=dayItems.slice().sort((a,b)=>
    TPL.stackIndex(a.locationCode,tplLocations)-TPL.stackIndex(b.locationCode,tplLocations)
    ||a.po.localeCompare(b.po,undefined,{numeric:true})
  );
  return dayItems.map(it=>{
    const style=TPL.locationStyle(it.locationCode,tplLocations);
    const text=TPL.chipText(it,style.badge);
    const status=TPL.displayStatus(it);
    const tag=TPL.statusTag(status);
    const cls=TPL.eventVisualClass(status);
    const badge=dupPoBadgeHtml(dupTplPoMap.get(it),dupTplTooltipByPo);
    return `<div class="tpl-chip ${cls}" draggable="true" data-tplpo="${escH(it.po)}" style="--tpl-color:${escH(style.color)}" title="${escH(text)}">`
      +`<span class="tpl-chip-marker">${tag}</span><span class="tpl-chip-text">${escH(text)}</span>${badge}</div>`;
  }).join('');
}
function renderTplCalendar(){
  if(!tplAvailable)return;
  const dowEl=$('#tplDow'); if(dowEl)dowEl.innerHTML=DOW.map(d=>`<div class="dow">${d}</div>`).join('');
  const monthEl=$('#tplCalMonth'), weekEl=$('#tplCalWeek'), lblEl=$('#tplPeriodLabel');
  if(!monthEl||!weekEl)return;
  if(tplView==='month'){
    monthEl.style.display='';weekEl.style.display='none';
    if(lblEl)lblEl.textContent=MONTHS[tplRef.getMonth()]+' '+tplRef.getFullYear();
    const first=new Date(tplRef.getFullYear(),tplRef.getMonth(),1);
    const start=new Date(first); start.setDate(1-first.getDay());
    let html='';
    for(let i=0;i<42;i++){
      const d=new Date(start); d.setDate(start.getDate()+i);
      const ds=iso(d);
      const dim=d.getMonth()!==tplRef.getMonth();
      const isToday=ds===iso(today);
      html+=`<div class="cell ${dim?'dim':''} ${isToday?'today':''}" data-tpldate="${ds}"><div class="dnum">${d.getDate()}</div>${tplDayChipsHtml(ds)}</div>`;
    }
    monthEl.innerHTML=html;
  }else{
    monthEl.style.display='none';weekEl.style.display='';
    const sun=new Date(tplRef); sun.setDate(tplRef.getDate()-tplRef.getDay());
    const days=[...Array(7)].map((_,i)=>{const d=new Date(sun);d.setDate(sun.getDate()+i);return d;});
    if(lblEl)lblEl.textContent=`${MONTHS[days[0].getMonth()]} ${days[0].getDate()} – ${MONTHS[days[6].getMonth()]} ${days[6].getDate()}, ${days[6].getFullYear()}`;
    const visibleLocs=tplDisplayLocations().filter(l=>!tplHiddenLocations.has(l.code));
    let html=`<div class="tpl-week-row tpl-week-head"><div></div>${days.map(d=>`<div class="tpl-week-daylbl${iso(d)===iso(today)?' today':''}">${DOW[d.getDay()]} ${d.getMonth()+1}/${d.getDate()}</div>`).join('')}</div>`;
    html+=visibleLocs.map(loc=>`<div class="tpl-week-row">`
      +`<div class="tpl-week-lane-label"><i class="dot" style="background:${escH(loc.color)}"></i>${escH(loc.badge)}</div>`
      +days.map(d=>`<div class="tpl-week-cell" data-tpldate="${iso(d)}" data-tplloc="${escH(loc.code)}">${tplDayChipsHtml(iso(d),loc.code)}</div>`).join('')
      +`</div>`).join('');
    weekEl.innerHTML=html;
  }
  const emptyEl=$('#tplEmpty'); if(emptyEl)emptyEl.style.display=tplItems.length?'none':'';
  renderTplSearchResults();
}
// ===== Search box (TASK.md: find a PO by number/supplier/location/note) =====
// Shares TPL.tplItemMatchesSearch with the chip filter above it, so the results list and the
// chips that stay visible on the grid are always answering the exact same question.
function tplSearchMatches(){
  return tplItems.filter(it=>TPL.tplItemMatchesSearch(it,tplLocations,tplFilter.q));
}
function tplFindChipEl(po){
  const scope=tplView==='month'?'#tplCalMonth':'#tplCalWeek';
  return [...$$(scope+' .tpl-chip[data-tplpo]')].find(c=>c.dataset.tplpo===po)||null;
}
function renderTplSearchResults(){
  const el=$('#tplSearchResults'); if(!el)return;
  const q=tplFilter.q;
  if(!q||tplResultsDismissed){el.style.display='none';el.innerHTML='';return;}
  el.style.display='';
  const matches=tplSearchMatches().slice().sort((a,b)=>(a.arrivalDate||'').localeCompare(b.arrivalDate||''));
  const rows=matches.slice(0,50);
  if(!rows.length){
    el.innerHTML=`<div class="tpl-search-empty">No 3PL POs match '${escH(q)}'</div>`;
    return;
  }
  el.innerHTML=rows.map(it=>{
    const style=TPL.locationStyle(it.locationCode,tplLocations);
    const status=TPL.displayStatus(it);
    const tag=TPL.statusTag(status);
    const hidden=!TPL.isLocationVisible(it.locationCode,tplHiddenLocations);
    const dayLbl=it.arrivalDate?tplFmtDayLabel(it.arrivalDate):'No date';
    const label=TPL.searchResultLabel(it,style.badge,dayLbl);
    const hint=hidden?' <span class="tpl-search-hint">(location hidden)</span>':'';
    return `<button type="button" class="tpl-search-row${hidden?' tpl-search-row-hidden':''}" data-tplsearch-po="${escH(it.po)}" title="${escH(label)}">`
      +`<span class="tpl-chip-marker">${escH(tag)}</span> <span>${escH(label)}</span>${hint}</button>`;
  }).join('');
}
function tplSyncSearchClearBtn(){
  const btn=$('#tplSearchClear'); if(btn)btn.style.display=tplFilter.q?'':'none';
}
function tplClearSearch(){
  tplFilter.q='';
  tplResultsDismissed=false;
  const input=$('#tplSearch'); if(input)input.value='';
  tplSyncSearchClearBtn();
  renderTplCalendar();
}
function tplJumpToResult(po){
  const it=tplItems.find(i=>i.po===po); if(!it)return;
  if(it.arrivalDate){
    const[y,m,d]=it.arrivalDate.split('-').map(Number);
    tplRef=new Date(y,m-1,d);
  }
  renderTplCalendar();
  const chip=tplFindChipEl(po);
  if(chip){
    chip.classList.add('tpl-chip-flash');
    setTimeout(()=>{chip.classList.remove('tpl-chip-flash');},1600);
  }
  openTplEvent(po);
}
$('#tplSearch')?.addEventListener('input',e=>{
  tplFilter.q=e.target.value.trim();
  tplResultsDismissed=false;  // typing always reopens the dropdown
  tplSyncSearchClearBtn();
  renderTplCalendar();
});
$('#tplSearchClear')?.addEventListener('click',tplClearSearch);
$('#tplSearchResults')?.addEventListener('click',e=>{
  const row=e.target.closest('[data-tplsearch-po]'); if(!row)return;
  tplJumpToResult(row.dataset.tplsearchPo);
});
// A mousedown outside the search box/dropdown closes the dropdown but keeps the typed text
// (the chip filter on the grid is unaffected — it reads tplFilter.q directly, not this flag).
document.addEventListener('mousedown',e=>{
  if(!tplFilter.q||tplResultsDismissed)return;
  if(e.target.closest('#tplSearchWrap'))return;
  tplResultsDismissed=true;
  renderTplSearchResults();
});
// Esc on the 3PL Inbound tab (TASK.md): a popup open takes priority over the search box — closing
// it reuses the same close function its own Cancel/✕ does, so a dirty form is discarded exactly as
// clicking Cancel would discard it today, never saved. Only once no popup is open does Esc fall
// through to clearing the search box, same as before. Gated on the active tab so this never steals
// Esc from Line Hours' own handler (which clears its tile selection) when that tab is active.
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(!$('#panel-tpl')?.classList.contains('on'))return;
  if($('#tplEventOverlay')?.classList.contains('on')){tplCloseEvent();return;}
  if($('#tplAddOverlay')?.classList.contains('on')){tplAddClose();return;}
  if(tplFilter.q)tplClearSearch();
});
function tplShiftPeriod(dir){
  if(tplView==='month')tplRef=new Date(tplRef.getFullYear(),tplRef.getMonth()+dir,1);
  else{const d=new Date(tplRef);d.setDate(d.getDate()+dir*7);tplRef=d;}
  renderTplCalendar();
}
function openTplEvent(po){
  const it=tplItems.find(i=>i.po===po); if(!it)return;
  tplEditingPo=po;
  const style=TPL.locationStyle(it.locationCode,tplLocations);
  $('#tplEvTitle').textContent=`${style.badge} PO ${it.po}`;
  $('#tplEvSupplier').textContent=it.supplier||'—';
  tplRenderDupWarning(it);
  $('#tplEvDate').value=it.arrivalDate||'';
  const locs=tplDisplayLocations();
  let optsHtml=locs.map(l=>`<option value="${escH(l.code)}" ${l.code===it.locationCode?'selected':''}>${escH(l.badge)} ${escH(l.name)}</option>`).join('');
  if(it.locationCode&&!locs.some(l=>l.code===it.locationCode)){
    optsHtml+=`<option value="${escH(it.locationCode)}" selected>${escH(it.locationCode)} (unassigned)</option>`;
  }
  $('#tplEvLocation').innerHTML=optsHtml;
  tplRenderStatusControl(it);
  $('#tplEvNote').value=it.note||'';
  $('#tplEvPrivateNote').textContent=it.privateNote||'—';
  const truck=TPL.noteTruck(it.privateNote);
  const truckEl=$('#tplEvTruck');
  if(truckEl){
    if(truck){truckEl.style.display='';truckEl.textContent=`Truck ${truck.index} of ${truck.total}`;}
    else{truckEl.style.display='none';truckEl.textContent='';}
  }
  $('#tplEvPickupRef').value=it.pickupRef||'';
  $('#tplEvPallets').value=it.pallets!=null?it.pallets:'';
  $('#tplEvWeight').value=it.weightLb!=null?it.weightLb:'';
  $('#tplEvPalletDims').value=it.palletDims||'';
  $('#tplEvMeta').textContent=it.updatedBy?`Last edited by ${it.updatedBy}`:'';
  $('#tplEventOverlay').classList.add('on');
}
function tplCloseEvent(){ $('#tplEventOverlay').classList.remove('on'); tplEditingPo=null; }
// Popup warning line (TASK.md UI #3): names the matching calendar event(s) for a PO that's also
// on the ARC calendar. Reads the dup map built by the last renderAll() — never a fresh DB read.
function tplRenderDupWarning(it){
  const el=$('#tplEvDupWarning'); if(!el)return;
  const pos=dupTplPoMap.get(it);
  const entry=pos&&pos.length?dupPoEntries.find(d=>d.po===pos[0]):null;
  if(!entry){el.style.display='none';el.textContent='';return;}
  el.textContent=DUPO.popupWarningText(entry.po,entry.events);
  el.style.display='';
}
function tplRenderStatusControl(it){
  const status=TPL.displayStatus(it);
  $$('#tplEvStatusControl button').forEach(b=>b.classList.toggle('on',b.dataset.tplstatus===status));
}
// tplSetStatus/tplMoveItem only redraw the tpl+main calendars, not a full renderAll() — so they must
// recompute the duplicate-PO flag themselves (TASK.md: flag must disappear live, no reload) and
// refresh the open popup's warning line too, since the overlay can stay open through a status change.
function tplRefreshDuplicatesAfterTplChange(it){
  tplRecomputeDuplicates();
  renderCal();
  renderTplCalendar();
  renderDupPoBanner();
  if(it)tplRenderDupWarning(it);
}
// The popup's 3-button status control (spec §10a). Tentative<->Confirmed while not Received is a
// plain type flip (updateTplInboundType, never touches received_manual). Moving onto or off of
// Received goes through updateTplInboundReceived instead — see lib/db.ts for the exact payloads.
function tplSetStatus(newStatus){
  const it=tplItems.find(i=>i.po===tplEditingPo); if(!it)return;
  const current=TPL.displayStatus(it);
  if(current===newStatus)return;
  const now=getNow().toISOString();
  if(newStatus==='received'){
    it.receivedManual=true; it.receivedManualAt=now; it.updatedAt=now;
    void db.updateTplInboundReceived(it.po,true,now,tplEditor(),now).catch(()=>{});
  }else if(current==='received'){
    const typeChanged=it.type!==newStatus;
    it.receivedManual=false; it.receivedManualAt=now; it.updatedAt=now;
    if(typeChanged)it.type=newStatus;
    void db.updateTplInboundReceived(it.po,false,now,tplEditor(),now,typeChanged?newStatus:undefined).catch(()=>{});
  }else{
    it.type=newStatus; it.updatedAt=now;
    void db.updateTplInboundType(it.po,newStatus,tplEditor(),now).catch(()=>{});
  }
  tplRenderStatusControl(it);
  tplRefreshDuplicatesAfterTplChange(it);
}
function openTplLegendEdit(code){
  const loc=tplLocations.find(l=>l.code===code)||TPL.DEFAULT_TPL_LOCATIONS.find(l=>l.code===code)||{code,name:code,color:TPL.UNASSIGNED_COLOR,address:''};
  tplEditingLegendCode=code;
  $('#tplLegendTitle').textContent=`Edit ${loc.name}`;
  $('#tplLegName').value=loc.name;
  $('#tplLegColor').value=loc.color;
  $('#tplLegAddress').value=loc.address||'';
  $('#tplLegendOverlay').classList.add('on');
}
// ===== Drag a TPL chip to another day to reschedule (writes arrival_date only — never location) =====
let tplDragPo=null, tplDragSuppressClick=false;
function tplFmtDayLabel(ds){
  const[y,m,d]=ds.split('-').map(Number);
  return `${DOW[new Date(y,m-1,d).getDay()]} ${m}/${d}`;
}
function tplMoveItem(po,newDate){
  const it=tplItems.find(i=>i.po===po); if(!it)return;
  const oldDate=it.arrivalDate;
  if(oldDate===newDate)return;
  const now=getNow().toISOString();
  it.arrivalDate=newDate; it.updatedAt=now;
  void db.updateTplInboundDate(po,newDate,tplEditor(),now).catch(()=>{});
  tplRefreshDuplicatesAfterTplChange();
  showToast(`Moved PO ${po} to ${tplFmtDayLabel(newDate)}`,{onUndo:()=>{
    const now2=getNow().toISOString();
    it.arrivalDate=oldDate; it.updatedAt=now2;
    void db.updateTplInboundDate(po,oldDate,tplEditor(),now2).catch(()=>{});
    tplRefreshDuplicatesAfterTplChange();
  }});
}
function tplOnDragStart(e){
  const chip=e.target.closest('.tpl-chip[data-tplpo]');
  if(!chip){e.preventDefault();return;}
  tplDragPo=chip.dataset.tplpo;
  e.dataTransfer.effectAllowed='move';
  try{e.dataTransfer.setData('text/plain',tplDragPo);}catch(_){}
  chip.style.opacity='.4';
}
function tplOnDragEnd(e){
  const chip=e.target.closest('.tpl-chip');if(chip)chip.style.opacity='';
  $$('.tpl-drop-target').forEach(c=>c.classList.remove('tpl-drop-target'));
  tplDragPo=null;
  tplDragSuppressClick=true;
  setTimeout(()=>{tplDragSuppressClick=false;},0);
}
function tplOnDragOver(e){
  if(tplDragPo==null)return;
  const cell=e.target.closest('[data-tpldate]');if(!cell)return;
  e.preventDefault();e.dataTransfer.dropEffect='move';
  $$('.tpl-drop-target').forEach(c=>{if(c!==cell)c.classList.remove('tpl-drop-target');});
  cell.classList.add('tpl-drop-target');
}
function tplOnDrop(e){
  if(tplDragPo==null)return;
  const cell=e.target.closest('[data-tpldate]');if(!cell)return;
  e.preventDefault();
  const po=tplDragPo;
  tplMoveItem(po,cell.dataset.tpldate);
}
$('#tplCalMonth')?.addEventListener('dragstart',tplOnDragStart);
$('#tplCalMonth')?.addEventListener('dragend',tplOnDragEnd);
$('#tplCalMonth')?.addEventListener('dragover',tplOnDragOver);
$('#tplCalMonth')?.addEventListener('drop',tplOnDrop);
$('#tplCalWeek')?.addEventListener('dragstart',tplOnDragStart);
$('#tplCalWeek')?.addEventListener('dragend',tplOnDragEnd);
$('#tplCalWeek')?.addEventListener('dragover',tplOnDragOver);
$('#tplCalWeek')?.addEventListener('drop',tplOnDrop);
$('#tplCalMonth')?.addEventListener('click',e=>{
  if(tplDragSuppressClick)return;
  const chip=e.target.closest('.tpl-chip'); if(chip){openTplEvent(chip.dataset.tplpo);return;}
  if(role!=='admin')return;
  const cell=e.target.closest('[data-tpldate]'); if(cell)openTplAddEvent({date:cell.dataset.tpldate});
});
$('#tplCalWeek')?.addEventListener('click',e=>{
  if(tplDragSuppressClick)return;
  const chip=e.target.closest('.tpl-chip'); if(chip){openTplEvent(chip.dataset.tplpo);return;}
  if(role!=='admin')return;
  const cell=e.target.closest('[data-tpldate]'); if(cell)openTplAddEvent({date:cell.dataset.tpldate,locationCode:cell.dataset.tplloc});
});
$('#tplLegend')?.addEventListener('click',e=>{
  const editBtn=e.target.closest('[data-tpl-legedit]');
  if(editBtn){openTplLegendEdit(editBtn.dataset.tplLegedit);return;}
  const toggleBtn=e.target.closest('[data-tpl-legtoggle]');
  if(toggleBtn){
    const code=toggleBtn.dataset.tplLegtoggle;
    if(tplHiddenLocations.has(code))tplHiddenLocations.delete(code); else tplHiddenLocations.add(code);
    renderTplLegend();renderTplCalendar();
  }
});
$('#tplPrev')?.addEventListener('click',()=>tplShiftPeriod(-1));
$('#tplNext')?.addEventListener('click',()=>tplShiftPeriod(1));
$('#tplTodayBtn')?.addEventListener('click',()=>{tplRef=new Date(today.getFullYear(),today.getMonth(),today.getDate());renderTplCalendar();});
$('#tplViewToggle')?.addEventListener('click',e=>{
  const b=e.target.closest('button'); if(!b)return;
  tplView=b.dataset.tplview;
  $$('#tplViewToggle button').forEach(x=>x.classList.toggle('on',x===b));
  renderTplCalendar();
});
$('#tplEvCancel')?.addEventListener('click',tplCloseEvent);
$('#tplEvStatusControl')?.addEventListener('click',e=>{
  const b=e.target.closest('[data-tplstatus]'); if(!b)return;
  tplSetStatus(b.dataset.tplstatus);
});
$('#tplEvSave')?.addEventListener('click',()=>{
  const it=tplItems.find(i=>i.po===tplEditingPo); if(!it)return;
  const now=getNow().toISOString();
  const newDate=$('#tplEvDate').value||null;
  const newLoc=$('#tplEvLocation').value||null;
  const newNote=$('#tplEvNote').value.trim()||null;
  const newPickupRef=$('#tplEvPickupRef').value.trim()||null;
  const palRaw=$('#tplEvPallets').value;
  const newPallets=palRaw===''?null:Number(palRaw);
  const wtRaw=$('#tplEvWeight').value;
  const newWeight=wtRaw===''?null:Number(wtRaw);
  const newPalletDims=$('#tplEvPalletDims').value.trim()||null;

  if(newDate!==it.arrivalDate){
    it.arrivalDate=newDate; it.updatedAt=now;
    void db.updateTplInboundDate(it.po,newDate,tplEditor(),now).catch(()=>{});
  }
  if(newLoc!==it.locationCode){
    it.locationCode=newLoc; it.updatedAt=now;
    void db.updateTplInboundLocation(it.po,newLoc,tplEditor(),now).catch(()=>{});
  }
  if(newNote!==it.note){
    it.note=newNote; it.updatedAt=now;
    void db.updateTplInboundNote(it.po,newNote,tplEditor(),now).catch(()=>{});
  }
  const manual={};
  if(newPickupRef!==it.pickupRef)manual.pickupRef=newPickupRef;
  if(newPallets!==it.pallets)manual.pallets=newPallets;
  if(newWeight!==it.weightLb)manual.weightLb=newWeight;
  if(newPalletDims!==it.palletDims)manual.palletDims=newPalletDims;
  if(Object.keys(manual).length){
    if('pickupRef' in manual)it.pickupRef=manual.pickupRef;
    if('pallets' in manual)it.pallets=manual.pallets;
    if('weightLb' in manual)it.weightLb=manual.weightLb;
    if('palletDims' in manual)it.palletDims=manual.palletDims;
    it.updatedAt=now;
    void db.updateTplInboundManual(it.po,manual,tplEditor(),now).catch(()=>{});
  }
  tplCloseEvent();
  renderTplCalendar();
});
$('#tplLegCancel')?.addEventListener('click',()=>{$('#tplLegendOverlay').classList.remove('on');tplEditingLegendCode=null;});
$('#tplLegSave')?.addEventListener('click',()=>{
  const code=tplEditingLegendCode; if(!code)return;
  const name=$('#tplLegName').value.trim();
  const color=$('#tplLegColor').value;
  const address=$('#tplLegAddress').value.trim();
  const loc=tplLocations.find(l=>l.code===code);
  const patch={};
  if(!loc||name!==loc.name)patch.name=name;
  if(!loc||color!==loc.color)patch.color=color;
  if(!loc||address!==(loc.address||''))patch.address=address;
  if(Object.keys(patch).length){
    if(loc)Object.assign(loc,patch);
    else tplLocations.push({code,name,color,badge:code.slice(0,3).toUpperCase(),address,sortOrder:999});
    void db.saveTplLocation(code,patch).catch(()=>{});
  }
  $('#tplLegendOverlay').classList.remove('on');
  tplEditingLegendCode=null;
  renderTplLegend();renderTplCalendar();
});

// ===== Add event (hand-added row — docs/TPL_INBOUND_FEED.md) =====
// Ways in: the toolbar button, or clicking empty space in a month day-cell / week location-lane
// cell (role===admin only, same gate as the main calendar's "click a day to add"). Required: PO#,
// Location, Arrival date. Status defaults Tentative — no Received option here (spec: a hand-added
// row starts life the same way the feed would start one). The PO-info panel is read-only and never
// blocks Save except when the typed PO is already a loaded row (see tplAddCheckPo).
function tplAddLocationOptionsHtml(selected){
  return tplDisplayLocations().map(l=>`<option value="${escH(l.code)}" ${l.code===selected?'selected':''}>${escH(l.badge)} ${escH(l.name)}</option>`).join('');
}
function tplAddSetStatus(status){
  $$('#tplAddStatusControl button').forEach(b=>b.classList.toggle('on',b.dataset.tplstatus===status));
}
function tplAddCurrentStatus(){
  const b=$('#tplAddStatusControl button.on');
  return b?b.dataset.tplstatus:'tentative';
}
function tplAddSyncSaveEnabled(){
  const saveBtn=$('#tplAddSave'); if(saveBtn)saveBtn.disabled=!!tplAddExistingItem;
}
function tplAddRenderInfoPanel(html){
  const el=$('#tplAddPoInfo'); if(!el)return;
  el.style.display=html?'':'none';
  el.innerHTML=html||'';
}
// Typed PO# (normalized the same way the feed normalizes Haul's po_number) matched first against
// rows already loaded on this tab — if it's already here, Save is pointless (and would 23505) so
// this disables it and offers "Open it" instead of calling the DB at all. Otherwise a best-effort,
// never-blocking read from po_lookup (supabase/15_po_lookup.sql) for display only.
async function tplAddCheckPo(){
  const po=TPL.normalizePoNumber($('#tplAddPo').value);
  tplAddExistingItem=null;
  tplAddSyncSaveEnabled();
  if(!po){tplAddRenderInfoPanel('');return;}
  const existing=tplItems.find(i=>TPL.normalizePoNumber(i.po)===po);
  if(existing){
    tplAddExistingItem=existing;
    tplAddSyncSaveEnabled();
    const style=TPL.locationStyle(existing.locationCode,tplLocations);
    const dayLbl=existing.arrivalDate?tplFmtDayLabel(existing.arrivalDate):'an unscheduled date';
    tplAddRenderInfoPanel(
      `<div class="dup-po-warning">PO ${escH(po)} is already on ${escH(dayLbl)} at ${escH(style.name)}. `
      +`<button type="button" class="act" id="tplAddOpenExisting" style="margin-left:6px">Open it</button></div>`
    );
    return;
  }
  const seq=++tplAddLookupSeq;
  const info=await db.lookupPo(po);
  if(seq!==tplAddLookupSeq)return; // the PO# field moved on since this request went out
  if(!info){
    tplAddRenderInfoPanel(`<div class="note">PO info fills in within 5 min.</div>`);
    return;
  }
  const fullNote=info.privateNote||'';
  const notePreview=fullNote.length>60?fullNote.slice(0,60)+'…':fullNote;
  tplAddRenderInfoPanel(
    `<div class="note">Supplier: ${escH(info.supplier||'—')} · Lines: ${info.lineCount??'—'} · Cases: ${info.cases??'—'} · Received: ${info.received?'Yes':'No'}`
    +(fullNote?` · <span title="${escH(fullNote)}">Note: ${escH(notePreview)}</span>`:'')
    +`</div>`
  );
}
function tplAddResetForm(){
  $('#tplAddPo').value='';
  $('#tplAddNote').value='';
  $('#tplAddPickupRef').value='';
  $('#tplAddPallets').value='';
  $('#tplAddWeight').value='';
  $('#tplAddPalletDims').value='';
  clearTimeout(tplAddLookupTimer);
  tplAddLookupSeq++;
  tplAddExistingItem=null;
  tplAddRenderInfoPanel('');
  const errEl=$('#tplAddError'); if(errEl){errEl.style.display='none';errEl.textContent='';}
  tplAddSetStatus('tentative');
  tplAddSyncSaveEnabled();
}
function openTplAddEvent(opts){
  opts=opts||{};
  tplAddResetForm();
  $('#tplAddDate').value=opts.date||iso(getNow());
  const locs=tplDisplayLocations();
  const selected=opts.locationCode||(locs[0]&&locs[0].code)||'';
  $('#tplAddLocation').innerHTML=tplAddLocationOptionsHtml(selected);
  $('#tplAddOverlay').classList.add('on');
  $('#tplAddPo').focus();
}
function tplAddClose(){
  $('#tplAddOverlay').classList.remove('on');
  clearTimeout(tplAddLookupTimer);
}
$('#tplAddEventBtn')?.addEventListener('click',()=>openTplAddEvent({date:iso(getNow())}));
$('#tplAddCancel')?.addEventListener('click',tplAddClose);
$('#tplAddStatusControl')?.addEventListener('click',e=>{
  const b=e.target.closest('[data-tplstatus]'); if(!b)return;
  tplAddSetStatus(b.dataset.tplstatus);
});
$('#tplAddPo')?.addEventListener('input',()=>{
  clearTimeout(tplAddLookupTimer);
  tplAddExistingItem=null;
  tplAddSyncSaveEnabled();
  tplAddRenderInfoPanel('');
  if(!$('#tplAddPo').value.trim())return;
  tplAddLookupTimer=setTimeout(tplAddCheckPo,300);
});
$('#tplAddPoInfo')?.addEventListener('click',e=>{
  if(!e.target.closest('#tplAddOpenExisting'))return;
  const it=tplAddExistingItem; if(!it)return;
  tplAddClose();
  openTplEvent(it.po);
});
$('#tplAddSave')?.addEventListener('click',async()=>{
  const po=TPL.normalizePoNumber($('#tplAddPo').value);
  const locationCode=$('#tplAddLocation').value||'';
  const arrivalDate=$('#tplAddDate').value||'';
  const errEl=$('#tplAddError');
  if(errEl){errEl.style.display='none';errEl.textContent='';}
  if(!po||!locationCode||!arrivalDate){
    if(errEl){errEl.textContent='PO#, location, and arrival date are required.';errEl.style.display='';}
    return;
  }
  if(tplAddExistingItem)return;
  const type=tplAddCurrentStatus()==='confirmed'?'confirmed':'tentative';
  const note=$('#tplAddNote').value.trim()||null;
  const pickupRef=$('#tplAddPickupRef').value.trim();
  const palRaw=$('#tplAddPallets').value;
  const wtRaw=$('#tplAddWeight').value;
  const palletDims=$('#tplAddPalletDims').value.trim();
  const manual={};
  if(pickupRef)manual.pickupRef=pickupRef;
  if(palRaw!=='')manual.pallets=Number(palRaw);
  if(wtRaw!=='')manual.weightLb=Number(wtRaw);
  if(palletDims)manual.palletDims=palletDims;
  const now=getNow().toISOString();
  const saveBtn=$('#tplAddSave'); if(saveBtn)saveBtn.disabled=true;
  try{
    const result=await db.insertTplInbound({
      po,locationCode,arrivalDate,type,note,
      updatedBy:tplEditor(),updatedAt:now,
      manual:Object.keys(manual).length?manual:undefined,
    });
    if(result&&result.status==='duplicate'){
      // Lost a race with another client inserting the same PO — we don't have that row's date/
      // location locally (no reload happened), so this is a best-effort generic notice rather
      // than the full "already on <day> at <location>" panel used above.
      tplAddRenderInfoPanel(`<div class="dup-po-warning">PO ${escH(po)} is already on 3PL Inbound.</div>`);
      if(saveBtn)saveBtn.disabled=true;
      return;
    }
    tplItems.push({
      po,supplier:'',locationCode,arrivalDate,type,
      cases:null,pallets:manual.pallets??null,weightLb:manual.weightLb??null,lineCount:null,
      note,privateNote:null,received:false,receivedDate:null,
      receivedManual:null,receivedManualAt:null,
      pickupRef:manual.pickupRef??null,palletDims:manual.palletDims??null,
      updatedBy:tplEditor(),updatedAt:now,
      sheetArrivalDate:null,sheetLocationCode:null,
    });
    tplAddClose();
    tplRefreshDuplicatesAfterTplChange();
  }catch(e){
    if(errEl){errEl.textContent="Couldn't save. Try again.";errEl.style.display='';}
    if(saveBtn)saveBtn.disabled=false;
  }
});

const LS_KEY='arcOpsPrototypeV1'; // retained as a no-op constant; persistence is via db.ts
const LS_BACKUP_KEY='arcOpsLastGoodBackup';
const LS_BACKUP_TS_KEY='arcOpsLastGoodBackupStamp';
function backupToLocalStorage(){
  if(!db.isReadyToWrite())return;
  const state={events,manualInbound,posted,completed,arcPallets,queueCount,queueUpdated,dockPallets,dockUpdated};
  const ts=new Date().toISOString();
  try{
    localStorage.setItem(LS_BACKUP_KEY,JSON.stringify({version:2,exportedAt:ts,...state}));
    localStorage.setItem(LS_BACKUP_TS_KEY,ts);
  }catch(e){/* quota or private-mode — ignore */}
}
// persist() is now a NO-OP for DB writes. Multi-user safety requires surgical (per-row) writes
// instead of full-state saves. Each mutation handler now calls the appropriate db.xxx surgical
// function. persist() is retained only as a localStorage backup hook for legacy call sites; the
// full-state push only happens in Import / Reset / Auto-restore via db.saveAll / db.resetAll.
function persist(){ backupToLocalStorage(); dataUpdatedAt = new Date().toISOString(); }
// Mirror state to localStorage whenever ANY surgical write fires (db dispatches this event).
if(typeof window!=='undefined'){
  window.addEventListener('arc-ops-state-changed',()=>{ backupToLocalStorage(); dataUpdatedAt = new Date().toISOString(); });
}
// ===== DB status UI =====
// Load failure: full-screen block. Without it, the page fell back to the hardcoded demo
// data and looked like an "old snapshot" — and any edit made there could not be trusted.
function showLoadBlock(detail){
  let el=document.getElementById('dbLoadBlock');
  if(!el){
    el=document.createElement('div');
    el.id='dbLoadBlock';
    el.style.cssText='position:fixed;inset:0;z-index:99999;background:rgba(15,15,20,.92);color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;font-family:-apple-system,Segoe UI,Roboto,sans-serif';
    document.body.appendChild(el);
  }
  el.innerHTML=`<div style="max-width:520px;text-align:center;line-height:1.5">
    <div style="font-size:20px;font-weight:600;margin-bottom:10px">Can't reach the Supply Chain Calendar database</div>
    <div style="font-size:14px;opacity:.9">Your saved data is safe on the server — it just can't be loaded right now.
    Don't import or edit anything yet. This page retries every 10 seconds and will unlock by itself when the connection is back.</div>
    <div style="font-size:11px;opacity:.55;margin-top:14px">${String(detail||'').replace(/[<>&]/g,'')}</div>
  </div>`;
}
function hideLoadBlock(){ const el=document.getElementById('dbLoadBlock'); if(el)el.remove(); }
// Save failure: persistent red banner. Edits are fire-and-forget, so before this a failed
// write stayed on screen and silently disappeared on the next refresh.
function showSaveFailed(err){
  let el=document.getElementById('dbSaveFailed');
  if(!el){
    el=document.createElement('div');
    el.id='dbSaveFailed';
    el.style.cssText='position:fixed;top:0;left:0;right:0;z-index:99998;background:#b91c1c;color:#fff;padding:10px 16px;font:500 13px -apple-system,Segoe UI,Roboto,sans-serif;display:flex;gap:12px;align-items:center;justify-content:center';
    document.body.appendChild(el);
  }
  const msg=String((err&&(err.message||err.code))||err||'unknown error').replace(/[<>&]/g,'');
  el.innerHTML=`<span>⚠ A change did NOT save to the database (${msg}). Reload to see what is actually saved before editing more.</span>
    <button onclick="location.reload()" style="background:#fff;color:#b91c1c;border:0;border-radius:4px;padding:4px 10px;font-weight:600;cursor:pointer">Reload</button>`;
}
if(typeof window!=='undefined'){
  window.addEventListener('arc-ops-save-failed',(ev)=>showSaveFailed(ev.detail));
}
// Transient toast (distinct from the persistent showSaveFailed banner above) — used by the
// calendar -> Line Hours date write-through to confirm which items changed.
let toastTimer=null;
function showToast(msg,opts){
  let el=document.getElementById('dbToast');
  if(!el){
    el=document.createElement('div');
    el.id='dbToast';
    el.style.cssText='position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:99998;background:#111827;color:#fff;padding:9px 16px;border-radius:8px;font:500 13px -apple-system,Segoe UI,Roboto,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.25)';
    document.body.appendChild(el);
  }
  if(opts&&opts.onUndo){
    el.textContent='';
    const span=document.createElement('span');
    span.textContent=msg+' · ';
    const btn=document.createElement('button');
    btn.textContent='Undo';
    btn.style.cssText='background:none;border:none;color:#93c5fd;font:inherit;font-weight:700;cursor:pointer;padding:0';
    btn.addEventListener('click',()=>{ el.style.display='none'; clearTimeout(toastTimer); opts.onUndo(); });
    el.appendChild(span); el.appendChild(btn);
  }else{
    el.textContent=msg;
  }
  el.style.display='';
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{ if(el)el.style.display='none'; },4000);
}
async function loadPersisted(){
  try{
    const d = await db.loadAll();
    if(Array.isArray(d.events))events=d.events;
    if(Array.isArray(d.manualInbound))manualInbound=d.manualInbound;
    if(d.posted&&d.posted[1])posted=d.posted;
    if(Array.isArray(d.completed))completed=d.completed;
    if(d.arcPallets&&typeof d.arcPallets==='object')arcPallets=d.arcPallets;
    if(typeof d.queueCount==='number')queueCount=d.queueCount;
    if(d.queueUpdated)queueUpdated=d.queueUpdated;
    if(typeof d.dockPallets==='number')dockPallets=d.dockPallets;
    if(d.dockUpdated)dockUpdated=d.dockUpdated;
    showHoursTracker=d.showHoursTracker===true;
    if(d.dataUpdatedAt)dataUpdatedAt=d.dataUpdatedAt;
  }catch(e){
    // eslint-disable-next-line no-console
    console.error('loadPersisted failed', e);
    // Never show the hardcoded demo data in place of real data.
    events=[];manualInbound=[];posted={1:[],2:[],3:[]};completed=[];arcPallets={};
    showLoadBlock(e&&(e.message||e.code));
  }
}
function renderAll(){
  $('#app').classList.toggle('admin',role==='admin');
  syncBidMarker();  // recompute the single auto bid marker before drawing anything
  tplRecomputeDuplicates();  // must run before renderCal/renderTplCalendar so their ⚠ badges are current
  renderCal();renderDockSummary();renderPosted();renderArcPallets();renderInbound();renderCompleted();
  renderLineHoursShell();renderLineHoursItems();renderLineHoursCalendar();
  renderTplShell();renderTplCalendar();
  renderDupPoBanner();
  // persist() no longer fires on every render — multi-user safety requires surgical writes
  // from each mutation handler instead of full-state pushes. backupToLocalStorage hooks into
  // the 'arc-ops-state-changed' event dispatched by every db.xxx surgical write.
}
// ===== Build stamp + diagnostic counter =====
// Bump BUILD_VERSION every deploy so we can tell at a glance whether a client is on the
// latest JS. Visible in the header next to "Supply Chain Calendar". If you don't see this version,
// you're on cached old JS — hard-refresh.
const BUILD_VERSION = '2026-12-08-v25-lh-po-confirm';
let _refreshCallCount = 0;
let _lastRefreshLog = Date.now();
function bumpRefreshCounter(){
  _refreshCallCount++;
  // Every 30 calls or every 30s, dump rate to console so we can spot a refresh storm.
  if(_refreshCallCount % 30 === 0 || (Date.now() - _lastRefreshLog) > 30000){
    // eslint-disable-next-line no-console
    console.log(`[ARC OPS] refreshFromDb call rate: ${_refreshCallCount} calls so far (build ${BUILD_VERSION})`);
    _lastRefreshLog = Date.now();
  }
}

// ===== Boot sequence (async — awaits the Supabase load before rendering) =====
(async () => {
  // Show build version in the header so users can confirm they're on the latest code.
  const stampEl=$('#buildStamp');
  if(stampEl)stampEl.textContent=`build ${BUILD_VERSION}`;
  await loadPersisted();
  await loadLineHours();
  await loadTplInbound();
  applyHoursTracker();
  tickClock();
  renderAll();
  // ===== Focus-poll sync: pick up writes from other devices =====
  async function refreshFromDb(){
    bumpRefreshCounter();
    if(isTypingPosted()||isTypingLH()||dragActive)return;
    if(db.isSyncBusy())return;  // a local save is debounced/in-flight/just-finished — don't stomp it
    try{
      const wasBlocked = !db.isReadyToWrite();  // initial load failed — must apply whatever we get
      const incoming = await db.loadAll();
      hideLoadBlock();
      if(!incoming.dataUpdatedAt)return;
      if(!wasBlocked && incoming.dataUpdatedAt <= dataUpdatedAt)return;
      events = incoming.events;
      manualInbound = incoming.manualInbound;
      posted = incoming.posted;
      completed = incoming.completed;
      arcPallets = incoming.arcPallets;
      queueCount = incoming.queueCount;
      queueUpdated = incoming.queueUpdated;
      dockPallets = incoming.dockPallets;
      dockUpdated = incoming.dockUpdated;
      dataUpdatedAt = incoming.dataUpdatedAt;
      if(incoming.showHoursTracker!==showHoursTracker){
        showHoursTracker = incoming.showHoursTracker===true;
        applyHoursTracker();
      }
      // line_hours_* / tpl_* writes also bump app_state.data_updated_at (same trigger), so this
      // gate already covers Line-Hours-only or 3PL-Inbound-only changes from other browsers.
      await loadLineHours();
      await loadTplInbound();
      renderAll();
    }catch(e){
      // eslint-disable-next-line no-console
      console.error('refreshFromDb failed', e);
    }
  }
  window.addEventListener('focus', refreshFromDb);
  setInterval(refreshFromDb, 10000);  // 10s poll — was the source of multi-user sync issues before realtime

  // Realtime is DISABLED for now — every surgical write fires a notification including our own
  // writes, causing positive-feedback loops under burst load (multiple rapid edits → many
  // refreshes piling up → browser hits ERR_INSUFFICIENT_RESOURCES → cascade of failures).
  // 10s focus poll is enough for multi-user collab and far less expensive.
  // Uncomment to re-enable after we've validated burst behavior in isolation.
  // let _refreshTimer: ReturnType<typeof setTimeout> | null = null;
  // let _refreshInFlight = false;
  // const debouncedRefresh = ()=>{
  //   if(_refreshInFlight){ return; }
  //   if(_refreshTimer)return;
  //   _refreshTimer = setTimeout(async ()=>{
  //     _refreshTimer = null;
  //     _refreshInFlight = true;
  //     try{ await refreshFromDb(); } finally { _refreshInFlight = false; }
  //   }, 2000);
  // };
  // try{ db.subscribeToChanges(debouncedRefresh); }catch(e){ /* ignore */ }
})();
$('#resetBtn').onclick=async ()=>{
  if(confirm('Clear all saved data and reload the original demo data? This cannot be undone.')){
    try{ await db.resetAll(); }catch(e){}
    location.reload();
  }
};
// ===== Print views =====
function eventPrintLine(e){
  const tp=tpole.toTentPole(e);
  if(tp){
    const bits=[`${tp.start} → ${tp.end}`];
    if(tp.cutoff)bits.push(`cut-off ${tp.cutoff} (${tpole.cutoffLabel(tp.cutoff,tp.start).replace('Cutoff — ','')})`);
    return `<div class="pl"><span class="dot" style="background:var(--tp0)"></span><b>Tent Pole:</b> ${tp.name} — ${bits.join(' · ')}</div>`;
  }
  const isIB=isInboundType(e.type);
  const cat=TYPE_LABEL[e.type]||(e._bid?'Submit Bid Package':'Event');
  const name=e.ship||'';
  const bits=[];
  if(isIB){
    if(e.type!=='shipment'&&e.po)bits.push('PO '+e.po);
    const hrs=[e.l1,e.l2,e.l3].map(x=>x||0);
    if(hrs.some(x=>x))bits.push(`L1/L2/L3 ${fmtNum(hrs[0])}/${fmtNum(hrs[1])}/${fmtNum(hrs[2])}h`);
    if(e.pallets!=null)bits.push(fmtNum(e.pallets)+' pal');
  } else if(!e._bid){
    const tp=truckPalletTotal(e); if(tp!=null)bits.push(fmtNum(tp)+' pal');
    if(e.bol)bits.push('BOL '+e.bol);
    if(Array.isArray(e.truckArcs)&&e.truckArcs.length){
      const ready=e.truckArcs.filter(k=>completed.some(c=>arcKey(c.ship,c.arc)===k)).length;
      bits.push(`${ready}/${e.truckArcs.length} ARCs ready`);
    }
    if(e.shipped)bits.push('SHIPPED'+(e.shippedAt?' '+e.shippedAt:''));
  }
  const detail=bits.length?` — ${bits.join(' · ')}`:'';
  return `<div class="pl"><span class="dot" style="background:${e._bid?'var(--bid)':`var(${({inbound:'--inbound',ib_tent:'--ib-tent',ob_tent:'--ob-tent',ob_sched:'--ob-sched',shipment:'--shipment',tentpole:'--tp0'})[e.type]||'--txt2'})`}"></span><b>${cat}:</b> ${name}${detail}</div>`;
}
function openPrint(title,bodyHtml){
  const css=`<style>
    body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#111;margin:24px;}
    h1{font-size:18px;margin:0 0 2px} .sub{color:#666;font-size:12px;margin-bottom:16px}
    .day{margin-bottom:14px;break-inside:avoid} .day h2{font-size:13px;margin:0 0 4px;padding-bottom:3px;border-bottom:1px solid #ccc}
    .pl{font-size:12px;padding:3px 0;display:flex;align-items:center;gap:7px}
    .dot{width:8px;height:8px;border-radius:50%;display:inline-block;flex:0 0 auto}
    .none{color:#999;font-size:11px;font-style:italic}
    :root{--inbound:#dc2626;--ib-tent:#06b6d4;--ob-tent:#8d7b68;--ob-sched:#2563eb;--bid:#9333ea;--shipment:#16a34a;--tp0:#e0b13a;--txt2:#666}
    table{border-collapse:collapse;width:100%} td{border:1px solid #ddd;vertical-align:top;padding:5px;width:14.28%;height:90px;font-size:10px}
    .dn{font-weight:700;font-size:11px;margin-bottom:3px} .me{margin:2px 0;padding-left:8px;position:relative}
    .me::before{content:"";position:absolute;left:0;top:4px;width:5px;height:5px;border-radius:50%}
    @media print{button{display:none}}
  </style>`;
  const w=window.open('','_blank');
  if(!w){alert('Pop-up blocked — allow pop-ups to print.');return;}
  w.document.write(`<!doctype html><html><head><title>${title}</title>${css}</head><body><h1>Supply Chain Calendar — ${title}</h1><div class="sub">Generated ${new Date().toLocaleString()}</div>${bodyHtml}<button onclick="window.print()" style="margin-top:16px;padding:8px 16px">Print</button></body></html>`);
  w.document.close();
}
function printWeek(){
  const start=getNow(); start.setHours(0,0,0,0);
  let body='';
  for(let i=0;i<7;i++){
    const day=new Date(start); day.setDate(start.getDate()+i);
    const dayEvents=events.filter(e=>e.date===iso(day)).slice().sort((a,b)=>evRankFor(a)-evRankFor(b));
    const hdr=day.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'});
    body+=`<div class="day"><h2>${hdr}</h2>${dayEvents.length?dayEvents.map(eventPrintLine).join(''):'<div class="none">No events</div>'}</div>`;
  }
  openPrint(`Week of ${start.toLocaleDateString('en-US',{month:'short',day:'numeric'})}`,body);
}
function printMonth(){
  const y=calRef.getFullYear(), m=calRef.getMonth();
  const first=new Date(y,m,1), startDow=first.getDay(), days=new Date(y,m+1,0).getDate();
  let cells='';
  for(let i=0;i<startDow;i++)cells+='<td></td>';
  for(let dnum=1;dnum<=days;dnum++){
    const day=new Date(y,m,dnum);
    const de=events.filter(e=>e.date===iso(day)).slice().sort((a,b)=>evRankFor(a)-evRankFor(b));
    const evHtml=de.map(e=>{
      const color=e._bid?'var(--bid)':`var(${({inbound:'--inbound',ib_tent:'--ib-tent',ob_tent:'--ob-tent',ob_sched:'--ob-sched',shipment:'--shipment',tentpole:'--tp0'})[e.type]||'--txt2'})`;
      const lbl=(isInboundType(e.type)&&e.type!=='shipment')?((e.po&&e.po.trim())||e.ship):(e.ship||TYPE_LABEL[e.type]);
      return `<div class="me"><span style="position:absolute;left:0;top:4px;width:5px;height:5px;border-radius:50%;background:${color}"></span>${(!isInboundType(e.type)&&e.shipped)?'✓ ':''}${lbl||''}</div>`;
    }).join('');
    cells+=`<td><div class="dn">${dnum}</div>${evHtml}</td>`;
    if((startDow+dnum)%7===0)cells+='</tr><tr>';
  }
  const monthName=first.toLocaleDateString('en-US',{month:'long',year:'numeric'});
  const body=`<table><tr><th>Sun</th><th>Mon</th><th>Tue</th><th>Wed</th><th>Thu</th><th>Fri</th><th>Sat</th></tr><tr>${cells}</tr></table>`;
  openPrint(monthName,body);
}
$('#printWeekBtn').onclick=printWeek;
$('#printMonthBtn').onclick=printMonth;

$('#exportBtn').onclick=()=>{
  const payload={version:2,exportedAt:new Date().toISOString(),events,manualInbound,posted,completed,arcPallets,queueCount,queueUpdated,dockPallets,dockUpdated};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  const stamp=new Date().toISOString().slice(0,16).replace(/[:T]/g,'-');
  a.href=url;a.download=`arc-ops-backup_${stamp}.json`;
  document.body.appendChild(a);a.click();a.remove();
  URL.revokeObjectURL(url);
};
$('#importBtn').onclick=()=>{
  if(!db.isReadyToWrite()){alert("The database isn't reachable right now, so an import can't be saved. Nothing was changed — try again once the page loads normally.");return;}
  $('#importFile').click();
};
// Import / Auto-restore must WRITE the full state to Supabase. They used to call only
// db.flushSaves(), which flushes a pending debounced save — and there never was one, so
// the import only lived in this tab and a refresh brought the old data back.
async function saveFullState(label){
  try{
    await db.resetAll({events,manualInbound,posted,completed,arcPallets,queueCount,queueUpdated,dockPallets,dockUpdated});
    dataUpdatedAt=new Date().toISOString();
    backupToLocalStorage();
    alert(label+' complete — saved to the database.');
  }catch(err){
    // eslint-disable-next-line no-console
    console.error(label+' save failed',err);
    alert(label+' did NOT save: '+((err&&err.message)||err)+'\n\nReload the page. If data looks wrong, use Snapshots to restore, or import your file again.');
  }
}
// ===== Server-side snapshots: time-travel restore =====
$('#snapshotsBtn').onclick=async ()=>{
  $('#snapList').innerHTML='Loading…';
  $('#snapOverlay').classList.add('on');
  let snaps;
  try{snaps=await db.listSnapshots(50);}catch(e){$('#snapList').innerHTML='<div style="color:var(--danger)">Failed to load snapshots: '+(e&&e.message||e)+'</div>';return;}
  if(!snaps.length){$('#snapList').innerHTML='<div style="color:var(--txt3);padding:14px;text-align:center">No snapshots yet. The first server snapshot fires within 30 minutes of deployment.</div>';return;}
  $('#snapList').innerHTML=snaps.map(s=>{
    const d=new Date(s.created_at);
    const when=d.toLocaleString('en-US',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    const ago=Math.round((Date.now()-d.getTime())/60000);
    const agoTxt=ago<60?`${ago} min ago`:ago<1440?`${Math.round(ago/60)} h ago`:`${Math.round(ago/1440)} d ago`;
    return `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-bottom:0.5px solid var(--line)">
      <div>
        <div style="font-weight:500;font-size:13px">${when}</div>
        <div style="font-size:11px;color:var(--txt3)">${agoTxt} · ${s.counts.events} events · ${s.counts.posted} posted · ${s.counts.completed} completed · ${s.counts.arc_pallets} pallets · ${s.counts.manual} manual</div>
      </div>
      <button class="act" data-snap-id="${s.id}" style="font-size:11px;padding:5px 11px;background:var(--accent);border-color:var(--accent);color:#fff">Restore</button>
    </div>`;
  }).join('');
};
$('#snapClose').onclick=()=>$('#snapOverlay').classList.remove('on');
$('#snapList').addEventListener('click',async e=>{
  const btn=e.target.closest('[data-snap-id]'); if(!btn)return;
  const id=Number(btn.dataset.snapId);
  if(!confirm(`Restore the WHOLE app from this snapshot?\n\nThis REPLACES current data with whatever was in the snapshot. Other open browsers will sync to the restored state within a second.\n\nClick OK to proceed.`))return;
  btn.textContent='Restoring…'; btn.disabled=true;
  try{
    await db.restoreFromSnapshot(id);
    alert('Restored. The page will reload to load the snapshot data.');
    location.reload();
  }catch(err){alert('Restore failed: '+(err&&err.message||err)); btn.textContent='Restore'; btn.disabled=false;}
});

// Auto-restore: pull the last good snapshot mirrored to localStorage by persist().
// Doesn't depend on a file — useful if a stale tab or bad import wipes Supabase.
$('#autoRestoreBtn').onclick=async ()=>{
  let raw;
  try{raw=localStorage.getItem(LS_BACKUP_KEY);}catch(e){raw=null;}
  if(!db.isReadyToWrite()){alert("The database isn't reachable right now, so a restore can't be saved. Nothing was changed.");return;}
  if(!raw){alert('No auto-saved snapshot found in this browser yet. Auto-backup happens every time you make a change.');return;}
  let d;
  try{d=JSON.parse(raw);}catch(err){alert('Auto-backup is corrupt — cannot restore.');return;}
  const stamp=localStorage.getItem(LS_BACKUP_TS_KEY)||'unknown';
  const cnt={events:(d.events||[]).length,posted:((d.posted&&d.posted[1])?d.posted[1].length:0)+((d.posted&&d.posted[2])?d.posted[2].length:0)+((d.posted&&d.posted[3])?d.posted[3].length:0),completed:(d.completed||[]).length,arcPallets:Object.keys(d.arcPallets||{}).length};
  if(!confirm(`Restore from this browser's auto-saved snapshot?\n\nSnapshot taken: ${stamp}\nContents: ${cnt.events} events · ${cnt.posted} posted rows · ${cnt.completed} completed ARCs · ${cnt.arcPallets} ARC pallet entries\n\nThis will REPLACE everything currently in the live database.`))return;
  events=d.events||[];
  manualInbound=Array.isArray(d.manualInbound)?d.manualInbound:[];
  posted=d.posted||{1:[],2:[],3:[]};
  completed=Array.isArray(d.completed)?d.completed:[];
  arcPallets=(d.arcPallets&&typeof d.arcPallets==='object')?d.arcPallets:{};
  if(typeof d.queueCount==='number')queueCount=d.queueCount;
  if(d.queueUpdated)queueUpdated=d.queueUpdated;
  if(typeof d.dockPallets==='number')dockPallets=d.dockPallets;
  if(d.dockUpdated)dockUpdated=d.dockUpdated;
  renderAll();
  await saveFullState('Auto-restore');
};
$('#importFile').onchange=e=>{
  const file=e.target.files[0];if(!file)return;
  const reader=new FileReader();
  reader.onload=()=>{
    let d;
    try{d=JSON.parse(reader.result);}catch(err){alert('That file is not valid JSON — import cancelled.');e.target.value='';return;}
    if(!d||!Array.isArray(d.events)||!d.posted||!d.posted[1]){
      alert('This does not look like a Supply Chain Calendar backup file — import cancelled. Nothing was changed.');e.target.value='';return;
    }
    // Safety: refuse "empty" imports that would wipe non-empty current data unless user explicitly confirms.
    const incomingCounts={
      events: Array.isArray(d.events)?d.events.length:0,
      posted: ((d.posted&&d.posted[1])?d.posted[1].length:0)
             +((d.posted&&d.posted[2])?d.posted[2].length:0)
             +((d.posted&&d.posted[3])?d.posted[3].length:0),
      completed: Array.isArray(d.completed)?d.completed.length:0,
    };
    const currentCounts={
      events: events.length,
      posted: (posted[1]?.length||0)+(posted[2]?.length||0)+(posted[3]?.length||0),
      completed: completed.length,
    };
    const incomingEmpty = incomingCounts.events===0 && incomingCounts.posted===0 && incomingCounts.completed===0;
    const currentNonEmpty = currentCounts.events>0 || currentCounts.posted>0 || currentCounts.completed>0;
    if(incomingEmpty && currentNonEmpty){
      if(!confirm(`⚠ This backup file is EMPTY (0 events, 0 posted rows, 0 completed ARCs).\n\nImporting it will WIPE your current data:\n  • ${currentCounts.events} events\n  • ${currentCounts.posted} posted rows\n  • ${currentCounts.completed} completed ARCs\n\nClick OK only if you really want to wipe everything.`)){e.target.value='';return;}
    }
    if(!confirm('Replace ALL current data with the contents of this file? Your current data will be overwritten (export first if you want to keep it).')){e.target.value='';return;}
    events=d.events;
    manualInbound=Array.isArray(d.manualInbound)?d.manualInbound:[];
    posted=d.posted;
    completed=Array.isArray(d.completed)?d.completed:[];
    arcPallets=(d.arcPallets&&typeof d.arcPallets==='object')?d.arcPallets:{};
    if(typeof d.queueCount==='number')queueCount=d.queueCount;
    if(d.queueUpdated)queueUpdated=d.queueUpdated;
    if(typeof d.dockPallets==='number')dockPallets=d.dockPallets;
    if(d.dockUpdated)dockUpdated=d.dockUpdated;
    e.target.value='';
    renderAll();
    // Force the restored state to disk RIGHT NOW — don't wait for the debounce
    // timer (which could be paused by the alert() below or out-raced by a refresh).
    void saveFullState('Import');
  };
  reader.readAsText(file);
};

}
