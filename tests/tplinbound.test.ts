import { describe, it, expect } from 'vitest';
import {
  resolveLocation,
  isInScope,
  parsePrivateNoteLocation,
  stripLeadingZeros,
  locationStyle,
  sortLocationsForDisplay,
  stackIndex,
  isLocationVisible,
  eventMarker,
  eventVisualClass,
  truckPosition,
  noteTruck,
  chipText,
  mergeFeedRow,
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

describe('eventMarker / eventVisualClass — tentative / confirmed / received render', () => {
  it('tentative = outline marker', () => {
    expect(eventMarker({ type: 'tentative', received: false })).toBe('▽');
    expect(eventVisualClass({ type: 'tentative', received: false })).toBe('tpl-tentative');
  });

  it('confirmed = solid marker', () => {
    expect(eventMarker({ type: 'confirmed', received: false })).toBe('▼');
    expect(eventVisualClass({ type: 'confirmed', received: false })).toBe('tpl-confirmed');
  });

  it('received always shows the check, dimmed, regardless of type', () => {
    expect(eventMarker({ type: 'confirmed', received: true })).toBe('✓');
    expect(eventMarker({ type: 'tentative', received: true })).toBe('✓');
    expect(eventVisualClass({ type: 'confirmed', received: true })).toBe('tpl-confirmed tpl-received');
  });
});

describe('truckPosition / chipText — same-site same-day POs never merge (945+946)', () => {
  const items = [
    { po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' },
    { po: '946', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' },
    { po: '941', locationCode: 'ABFTWORTH', arrivalDate: '2026-12-29' },
  ];

  it('numbers 945 and 946 as two distinct chips, 1/2 and 2/2', () => {
    expect(truckPosition(items, '945')).toEqual({ index: 1, total: 2 });
    expect(truckPosition(items, '946')).toEqual({ index: 2, total: 2 });
  });

  it('a lone PO at its site is 1/1', () => {
    expect(truckPosition(items, '941')).toEqual({ index: 1, total: 1 });
  });

  it('formats "[badge] PO# · supplier short · truck x/y"', () => {
    const pos = truckPosition(items, '946');
    expect(chipText({ po: '946', supplier: "Tuffy's" }, 'ONT', pos)).toBe('ONT 946 · Tuffy\'s · 2/2');
  });

  it('the private note\'s "truck X of Y" wins over PO order (live 945/946 notes)', () => {
    const live = [
      { po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29', privateNote: 'NutriSource SFP stocking PO 2 of 6, Ontario, CA (truck 2 of 2). 1645 bags' },
      { po: '946', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29', privateNote: 'NutriSource SFP stocking PO 1 of 6, Ontario, CA (truck 1 of 2). 1644 bags' },
    ];
    expect(truckPosition(live, '946')).toEqual({ index: 1, total: 2 });
    expect(truckPosition(live, '945')).toEqual({ index: 2, total: 2 });
    expect(chipText({ po: '946', supplier: "Tuffy's" }, 'ONT', truckPosition(live, '946'))).toBe("ONT 946 · Tuffy's · 1/2");
    expect(noteTruck('truck 3/4')).toEqual({ index: 3, total: 4 });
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
});
