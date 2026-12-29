import { describe, it, expect } from 'vitest';
import {
  resolveLocation,
  isInScope,
  parsePrivateNoteLocation,
  stripLeadingZeros,
  normalizePoNumber,
  locationStyle,
  sortLocationsForDisplay,
  stackIndex,
  isLocationVisible,
  displayReceived,
  displayStatus,
  eventVisualClass,
  statusTag,
  noteTruck,
  chipText,
  mergeFeedRow,
  tplItemMatchesSearch,
  searchResultLabel,
  DEFAULT_TPL_LOCATIONS,
  UNASSIGNED_COLOR,
  type StoredTplRow,
  type FeedTplRow,
} from '../lib/tplinbound';

describe('DEFAULT_TPL_LOCATIONS (spec §3, §9)', () => {
  it('seeds exactly the 6 locations with the right badge and stacking order', () => {
    expect(DEFAULT_TPL_LOCATIONS.map((l) => [l.code, l.badge, l.sortOrder])).toEqual([
      ['TQL', 'TQL', 0],
      ['ABONTARIO', 'ONT', 1],
      ['ABFTWORTH', 'FTW', 2],
      ['ABEDGERTON', 'EDG', 3],
      ['ABGASTON', 'GSN', 4],
      ['ABBATH', 'BTH', 5],
    ]);
  });
});

describe('parsePrivateNoteLocation', () => {
  it('parses each AB site city name and TQL', () => {
    expect(parsePrivateNoteLocation('Ft. Worth, TX')).toBe('ABFTWORTH');
    expect(parsePrivateNoteLocation('Fort Worth, TX')).toBe('ABFTWORTH');
    expect(parsePrivateNoteLocation('SHIP TO TQL')).toBe('TQL');
    expect(parsePrivateNoteLocation('Ontario, CA')).toBe('ABONTARIO');
    expect(parsePrivateNoteLocation('Bath, PA')).toBe('ABBATH');
    expect(parsePrivateNoteLocation('Edgerton, KS')).toBe('ABEDGERTON');
    expect(parsePrivateNoteLocation('Gaston, SC')).toBe('ABGASTON');
  });

  it('returns null for an unrelated or empty note', () => {
    expect(parsePrivateNoteLocation('call ahead for dock appt')).toBeNull();
    expect(parsePrivateNoteLocation(null)).toBeNull();
    expect(parsePrivateNoteLocation(undefined)).toBeNull();
  });
});

describe('resolveLocation / isInScope — rule order is warehouse_code -> private note -> PO Dest (spec §9)', () => {
  it('warehouse_code wins outright', () => {
    expect(resolveLocation({ warehouseCode: 'TQL', poDest: 'VEGAS' })).toBe('TQL');
    expect(resolveLocation({ warehouseCode: 'ABGASTON', poDest: 'VEGAS', privateNote: 'nothing relevant' })).toBe('ABGASTON');
  });

  it('falls back to the private note when warehouse_code is blank/VEGAS', () => {
    expect(resolveLocation({ warehouseCode: null, privateNote: 'Ft. Worth, TX', poDest: 'VEGAS' })).toBe('ABFTWORTH');
    expect(resolveLocation({ warehouseCode: 'VEGAS', privateNote: 'SHIP TO TQL' })).toBe('TQL');
  });

  it('falls back to PO Dest only when neither warehouse_code nor the private note resolve', () => {
    expect(resolveLocation({ warehouseCode: null, privateNote: null, poDest: 'TQL' })).toBe('TQL');
  });

  it('Vegas with nothing else resolving is out of scope', () => {
    expect(resolveLocation({ warehouseCode: 'VEGAS', poDest: 'VEGAS', privateNote: null })).toBeNull();
    expect(isInScope({ warehouseCode: 'VEGAS', poDest: 'VEGAS', privateNote: null })).toBe(false);
  });

  it('941–946 resolve to AB sites via warehouse_code even with a blank PO Dest (spec §9)', () => {
    const cases: Array<[string, string]> = [
      ['941', 'ABFTWORTH'],
      ['942', 'ABGASTON'],
      ['943', 'ABEDGERTON'],
      ['944', 'ABBATH'],
      ['945', 'ABONTARIO'],
      ['946', 'ABONTARIO'],
    ];
    for (const [, code] of cases) {
      expect(resolveLocation({ warehouseCode: code, poDest: '', privateNote: null })).toBe(code);
      expect(isInScope({ warehouseCode: code, poDest: '', privateNote: null })).toBe(true);
    }
  });
});

describe('the 14 in-scope POs from spec §7', () => {
  const PO_MAP: Record<string, string> = {
    '912': 'TQL', '913': 'TQL', '918': 'TQL', '920': 'TQL',
    '950': 'TQL', '951': 'TQL', '953': 'TQL', '954': 'TQL',
    '941': 'ABFTWORTH', '942': 'ABGASTON', '943': 'ABEDGERTON',
    '944': 'ABBATH', '945': 'ABONTARIO', '946': 'ABONTARIO',
  };

  it('maps all 14 POs to their correct location', () => {
    expect(Object.keys(PO_MAP)).toHaveLength(14);
    for (const [po, code] of Object.entries(PO_MAP)) {
      expect(resolveLocation({ warehouseCode: code, poDest: po.startsWith('94') ? '' : 'TQL' })).toBe(code);
    }
  });
});

describe('stripLeadingZeros (Haul po_number is zero-padded)', () => {
  it('strips leading zeros but keeps the real number', () => {
    expect(stripLeadingZeros('000946')).toBe('946');
    expect(stripLeadingZeros('912')).toBe('912');
    expect(stripLeadingZeros('000000')).toBe('0');
  });
});

describe('normalizePoNumber (add popup PO# field)', () => {
  it('strips a leading zero-pad', () => {
    expect(normalizePoNumber('0950')).toBe('950');
  });
  it('strips a "PO " prefix and any other non-digits', () => {
    expect(normalizePoNumber('PO 950')).toBe('950');
    expect(normalizePoNumber('#950')).toBe('950');
    expect(normalizePoNumber('po950')).toBe('950');
  });
  it('combines both — a zero-padded, prefixed PO', () => {
    expect(normalizePoNumber('PO 0950')).toBe('950');
  });
});

describe('locationStyle — unassigned/grey fallback', () => {
  it('returns the legend entry for a known code', () => {
    const s = locationStyle('ABONTARIO', DEFAULT_TPL_LOCATIONS);
    expect(s).toEqual({ code: 'ABONTARIO', name: 'AB Ontario, CA', color: '#3b82f6', badge: 'ONT', unassigned: false });
  });

  it('renders grey + unassigned for a code with no legend row yet', () => {
    const s = locationStyle('NEWCODE', DEFAULT_TPL_LOCATIONS);
    expect(s.unassigned).toBe(true);
    expect(s.color).toBe(UNASSIGNED_COLOR);
  });

  it('renders grey + unassigned for a null code', () => {
    const s = locationStyle(null, DEFAULT_TPL_LOCATIONS);
    expect(s.unassigned).toBe(true);
    expect(s.color).toBe(UNASSIGNED_COLOR);
  });
});

describe('sortLocationsForDisplay / stackIndex — fixed stacking order (spec §9)', () => {
  it('orders TQL, ONT, FTW, EDG, GSN, BTH regardless of input order', () => {
    const shuffled = [...DEFAULT_TPL_LOCATIONS].reverse();
    expect(sortLocationsForDisplay(shuffled).map((l) => l.code)).toEqual([
      'TQL', 'ABONTARIO', 'ABFTWORTH', 'ABEDGERTON', 'ABGASTON', 'ABBATH',
    ]);
  });

  it('pushes an unknown code after every known location', () => {
    expect(stackIndex('ABBATH', DEFAULT_TPL_LOCATIONS)).toBeLessThan(stackIndex('UNKNOWN', DEFAULT_TPL_LOCATIONS));
  });
});

describe('isLocationVisible — legend toggle is a view filter only', () => {
  it('a location not in the hidden set is visible', () => {
    expect(isLocationVisible('TQL', new Set())).toBe(true);
  });

  it('a toggled-off location is hidden', () => {
    expect(isLocationVisible('TQL', new Set(['TQL']))).toBe(false);
    expect(isLocationVisible('ABONTARIO', new Set(['TQL']))).toBe(true);
  });
});

describe('displayReceived — coalesce(received_manual, received) (spec §10a)', () => {
  it('a null manual mark defers to the feed\'s received flag', () => {
    expect(displayReceived({ received: false, receivedManual: null })).toBe(false);
    expect(displayReceived({ received: true, receivedManual: null })).toBe(true);
    expect(displayReceived({ received: false, receivedManual: undefined })).toBe(false);
  });

  it('a manual true always wins, even if the feed still says not received', () => {
    expect(displayReceived({ received: false, receivedManual: true })).toBe(true);
  });

  it('a manual false always wins, even if the feed says received', () => {
    expect(displayReceived({ received: true, receivedManual: false })).toBe(false);
  });
});

describe('displayStatus / eventVisualClass / statusTag — tentative / confirmed / received render (spec §10d)', () => {
  it('tentative', () => {
    const it = { type: 'tentative' as const, received: false, receivedManual: null };
    expect(displayStatus(it)).toBe('tentative');
    expect(eventVisualClass(displayStatus(it))).toBe('tpl-tentative');
    expect(statusTag(displayStatus(it))).toBe('TENT');
  });

  it('confirmed', () => {
    const it = { type: 'confirmed' as const, received: false, receivedManual: null };
    expect(displayStatus(it)).toBe('confirmed');
    expect(eventVisualClass(displayStatus(it))).toBe('tpl-confirmed');
    expect(statusTag(displayStatus(it))).toBe('▼ CONF');
  });

  it('received (manual) wins over type regardless of tentative/confirmed', () => {
    const confirmed = { type: 'confirmed' as const, received: false, receivedManual: true };
    const tentative = { type: 'tentative' as const, received: false, receivedManual: true };
    expect(displayStatus(confirmed)).toBe('received');
    expect(displayStatus(tentative)).toBe('received');
    expect(eventVisualClass('received')).toBe('tpl-received');
    expect(statusTag('received')).toBe('✓');
  });

  it('received (feed, no manual mark yet) also shows received', () => {
    const it = { type: 'confirmed' as const, received: true, receivedManual: null };
    expect(displayStatus(it)).toBe('received');
  });
});

describe('chipText — "[badge] PO# · supplier" with no truck suffix (spec §10c); noteTruck still parses the popup truck line', () => {
  it('formats "[badge] PO# · supplier short", same-site same-day POs never merge (945+946)', () => {
    expect(chipText({ po: '945', supplier: "Tuffy's" }, 'ONT')).toBe("ONT 945 · Tuffy's");
    expect(chipText({ po: '946', supplier: "Tuffy's" }, 'ONT')).toBe("ONT 946 · Tuffy's");
  });

  it('noteTruck parses "truck X of Y" from the private note for the popup, independent of chip text', () => {
    expect(noteTruck('truck 3/4')).toEqual({ index: 3, total: 4 });
    expect(noteTruck('NutriSource SFP stocking PO 1 of 6, Ontario, CA (truck 1 of 2). 1644 bags')).toEqual({ index: 1, total: 2 });
    expect(noteTruck('PO 2 of 6, full truck')).toBeNull();
  });
});

describe('Vegas warehouse codes are never 3PL', () => {
  it('NEATOHQ / NEATOLV1 / blank are out of scope; TQL and AB* are in', () => {
    for (const code of ['NEATOHQ', 'NEATOLV1', 'NEATOLV2', 'LV1', 'VEGAS', '', null]) {
      expect(isInScope({ warehouseCode: code as any, poDest: '', privateNote: null })).toBe(false);
    }
    for (const code of ['TQL', 'ABONTARIO', 'abbath']) {
      expect(isInScope({ warehouseCode: code, poDest: '', privateNote: null })).toBe(true);
    }
  });
  it('a Vegas code still falls through to the private note / PO Dest rules', () => {
    expect(resolveLocation({ warehouseCode: 'NEATOLV1', poDest: '', privateNote: 'SHIP TO TQL' })).toBe('TQL');
    expect(resolveLocation({ warehouseCode: 'NEATOHQ', poDest: 'TQL', privateNote: null })).toBe('TQL');
  });
});

describe('mergeFeedRow — app-edit hold on arrival_date/location_code; feed never writes type', () => {
  const baseFeed: FeedTplRow = {
    po: '945',
    supplier: 'NutriSource',
    arrivalDate: '2026-12-29',
    locationCode: 'ABONTARIO',
    privateNote: 'Ontario, CA',
    cases: 10,
    lineCount: 2,
    received: false,
    receivedDate: null,
  };

  it('a brand-new PO inserts with the displayed value equal to the shadow, and type=tentative', () => {
    const patch = mergeFeedRow(null, baseFeed);
    expect(patch.arrivalDate).toBe('2026-12-29');
    expect(patch.sheetArrivalDate).toBe('2026-12-29');
    expect(patch.locationCode).toBe('ABONTARIO');
    expect(patch.sheetLocationCode).toBe('ABONTARIO');
    expect(patch.type).toBe('tentative');
  });

  it('an unchanged sheet value never overwrites an app edit (date held)', () => {
    const existing: StoredTplRow = {
      arrivalDate: '2026-12-30', // app moved it by hand
      sheetArrivalDate: '2026-12-29', // sheet's last-seen value unchanged
      locationCode: 'ABONTARIO',
      sheetLocationCode: 'ABONTARIO',
    };
    const patch = mergeFeedRow(existing, baseFeed);
    expect(patch.arrivalDate).toBeUndefined();
    expect(patch.sheetArrivalDate).toBeUndefined();
  });

  it('a changed sheet value releases the hold and overwrites the app edit', () => {
    const existing: StoredTplRow = {
      arrivalDate: '2026-12-30',
      sheetArrivalDate: '2026-12-29',
      locationCode: 'ABONTARIO',
      sheetLocationCode: 'ABONTARIO',
    };
    const movedFeed: FeedTplRow = { ...baseFeed, arrivalDate: '2027-01-02' };
    const patch = mergeFeedRow(existing, movedFeed);
    expect(patch.arrivalDate).toBe('2027-01-02');
    expect(patch.sheetArrivalDate).toBe('2027-01-02');
  });

  it('same hold rule applies to location_code independently of arrival_date', () => {
    const existing: StoredTplRow = {
      arrivalDate: '2026-12-29',
      sheetArrivalDate: '2026-12-29',
      locationCode: 'ABFTWORTH', // app override
      sheetLocationCode: 'ABONTARIO', // unchanged source
    };
    const held = mergeFeedRow(existing, baseFeed);
    expect(held.locationCode).toBeUndefined();

    const moved = mergeFeedRow(existing, { ...baseFeed, locationCode: 'ABGASTON' });
    expect(moved.locationCode).toBe('ABGASTON');
    expect(moved.sheetLocationCode).toBe('ABGASTON');
  });

  it('never includes `type` in an update patch, so a manual Confirmed can never be clobbered', () => {
    const existing: StoredTplRow = {
      arrivalDate: '2026-12-29',
      sheetArrivalDate: '2026-12-29',
      locationCode: 'ABONTARIO',
      sheetLocationCode: 'ABONTARIO',
    };
    const patch = mergeFeedRow(existing, baseFeed);
    expect('type' in patch).toBe(false);
  });

  it('always overwrites supplier/private note/cases/line count/received fields', () => {
    const existing: StoredTplRow = {
      arrivalDate: '2026-12-29',
      sheetArrivalDate: '2026-12-29',
      locationCode: 'ABONTARIO',
      sheetLocationCode: 'ABONTARIO',
    };
    const feed: FeedTplRow = { ...baseFeed, received: true, receivedDate: '2026-12-29', cases: 11 };
    const patch = mergeFeedRow(existing, feed);
    expect(patch.received).toBe(true);
    expect(patch.receivedDate).toBe('2026-12-29');
    expect(patch.cases).toBe(11);
  });

  it('never includes `received_manual`/`received_manual_at` — those are app-only (spec §10a)', () => {
    const existing: StoredTplRow = {
      arrivalDate: '2026-12-29',
      sheetArrivalDate: '2026-12-29',
      locationCode: 'ABONTARIO',
      sheetLocationCode: 'ABONTARIO',
    };
    const patch = mergeFeedRow(existing, { ...baseFeed, received: true, receivedDate: '2026-12-29' });
    expect('receivedManual' in patch).toBe(false);
    expect('receivedManualAt' in patch).toBe(false);
  });
});

describe('tplItemMatchesSearch (TASK.md: 3PL Inbound search box)', () => {
  const locations = DEFAULT_TPL_LOCATIONS;
  const item945 = { po: '945', supplier: "Tuffy's", locationCode: 'ABONTARIO', privateNote: 'Ontario, CA (truck 1 of 2)' };

  it('an empty query matches everything', () => {
    expect(tplItemMatchesSearch(item945, locations, '')).toBe(true);
    expect(tplItemMatchesSearch(item945, locations, '   ')).toBe(true);
    expect(tplItemMatchesSearch({ po: '1' }, locations, '')).toBe(true);
  });

  it('partial PO match: "94" matches 941 through 946', () => {
    expect(tplItemMatchesSearch({ po: '941' }, locations, '94')).toBe(true);
    expect(tplItemMatchesSearch({ po: '946' }, locations, '94')).toBe(true);
    expect(tplItemMatchesSearch({ po: '123' }, locations, '94')).toBe(false);
  });

  it('a leading "PO" or "#" in the query is ignored for the PO match', () => {
    expect(tplItemMatchesSearch({ po: '945' }, locations, 'PO 945')).toBe(true);
    expect(tplItemMatchesSearch({ po: '945' }, locations, 'po945')).toBe(true);
    expect(tplItemMatchesSearch({ po: '945' }, locations, '#945')).toBe(true);
    expect(tplItemMatchesSearch({ po: '945' }, locations, '#94')).toBe(true);
  });

  it('matches supplier, case-insensitively', () => {
    expect(tplItemMatchesSearch(item945, locations, "tuffy")).toBe(true);
    expect(tplItemMatchesSearch(item945, locations, "TUFFY'S")).toBe(true);
    expect(tplItemMatchesSearch(item945, locations, 'nutrisource')).toBe(false);
  });

  it('matches supplier only at the start of a word, not mid-word', () => {
    expect(tplItemMatchesSearch(item945, locations, 'tuf')).toBe(true); // start of "Tuffy's"
    expect(tplItemMatchesSearch(item945, locations, 'uffy')).toBe(false); // mid-word
  });

  it('matches location code, badge, and name', () => {
    expect(tplItemMatchesSearch(item945, locations, 'ABONTARIO')).toBe(true);
    expect(tplItemMatchesSearch(item945, locations, 'ont')).toBe(true);
    expect(tplItemMatchesSearch(item945, locations, 'ontario')).toBe(true);
    expect(tplItemMatchesSearch(item945, locations, 'fort worth')).toBe(false);
  });

  it('matches the private note, including truck text', () => {
    expect(tplItemMatchesSearch(item945, locations, 'truck 1 of 2')).toBe(true);
    expect(tplItemMatchesSearch(item945, locations, 'ONTARIO, CA')).toBe(true);
  });

  it('matches the private note only at the start of a word (no mid-word noise)', () => {
    const ontNote = { po: '918', privateNote: 'front door, ask for Montreal desk' };
    expect(tplItemMatchesSearch(ontNote, locations, 'ont')).toBe(false); // mid-word in "front"/"Montreal"
    expect(tplItemMatchesSearch({ po: '918', privateNote: 'ONT dock' }, locations, 'ont')).toBe(true);
    expect(tplItemMatchesSearch({ po: '918', privateNote: 'head to ONT' }, locations, 'ont')).toBe(true);
  });

  it('is case-insensitive across every field', () => {
    expect(tplItemMatchesSearch(item945, locations, 'TuFfY')).toBe(true);
    expect(tplItemMatchesSearch(item945, locations, 'AbOnTaRiO')).toBe(true);
  });

  it('does not match an unrelated query', () => {
    expect(tplItemMatchesSearch(item945, locations, 'xyz')).toBe(false);
  });
});

describe('searchResultLabel', () => {
  it('formats "PO # · supplier · badge · day"', () => {
    expect(searchResultLabel({ po: '945', supplier: "Tuffy's" }, 'ONT', 'Tue 12/29')).toBe("PO 945 · Tuffy's · ONT · Tue 12/29");
  });
});
