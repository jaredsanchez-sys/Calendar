import { describe, it, expect } from 'vitest';
import {
  findDuplicatePos,
  bannerText,
  popupWarningText,
  calendarBadgeTooltip,
  tplBadgeTooltip,
  type DupoEvent,
  type DupoTplItem,
} from '../lib/dupo';

function ev(over: Partial<DupoEvent>): DupoEvent {
  return { type: 'inbound', date: '2026-12-29', ...over };
}

function tpl(over: Partial<DupoTplItem>): DupoTplItem {
  return {
    po: '945',
    arrivalDate: '2026-12-29',
    locationCode: 'ABONTARIO',
    received: false,
    receivedManual: null,
    ...over,
  };
}

describe('findDuplicatePos — live duplicates (TASK.md, 12/22)', () => {
  it('flags PO 945: calendar inbound "Tuffy\'s 945 8am" 12/29 + 3PL ABONTARIO 12/29', () => {
    const events = [ev({ type: 'inbound', date: '2026-12-29', po: "Tuffy's 945 8am" })];
    const tplItems = [tpl({ po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' })];
    const dups = findDuplicatePos(events, tplItems);
    expect(dups).toHaveLength(1);
    expect(dups[0].po).toBe('945');
    expect(dups[0].events).toEqual(events);
    expect(dups[0].tplItems).toEqual(tplItems);
  });

  it('flags PO 941: calendar inbound "Tuffy\'s 941 8 am" 1/4 + 3PL ABFTWORTH 12/29 (different dates still count)', () => {
    const events = [ev({ type: 'inbound', date: '2027-01-04', po: "Tuffy's 941 8 am" })];
    const tplItems = [tpl({ po: '941', locationCode: 'ABFTWORTH', arrivalDate: '2026-12-29' })];
    const dups = findDuplicatePos(events, tplItems);
    expect(dups).toHaveLength(1);
    expect(dups[0].po).toBe('941');
  });

  it('flags PO 946: calendar ib_tent "Tuffy,s 946" (comma typo) 1/4 + 3PL ABONTARIO 12/29', () => {
    const events = [ev({ type: 'ib_tent', date: '2027-01-04', po: 'Tuffy,s 946' })];
    const tplItems = [tpl({ po: '946', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' })];
    const dups = findDuplicatePos(events, tplItems);
    expect(dups).toHaveLength(1);
    expect(dups[0].po).toBe('946');
  });

  it('flags all three live duplicates together, no false positives', () => {
    const events = [
      ev({ type: 'inbound', date: '2026-12-29', po: "Tuffy's 945 8am" }),
      ev({ type: 'inbound', date: '2027-01-04', po: "Tuffy's 941 8 am" }),
      ev({ type: 'ib_tent', date: '2027-01-04', po: 'Tuffy,s 946' }),
    ];
    const tplItems = [
      tpl({ po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' }),
      tpl({ po: '941', locationCode: 'ABFTWORTH', arrivalDate: '2026-12-29' }),
      tpl({ po: '946', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' }),
    ];
    const dups = findDuplicatePos(events, tplItems);
    expect(dups.map((d) => d.po).sort((a, b) => Number(a) - Number(b))).toEqual(['941', '945', '946']);
  });
});

describe('findDuplicatePos — field coverage', () => {
  it('matches when only the event `po` field carries the number', () => {
    const events = [ev({ po: 'EA 945', ship: undefined })];
    const tplItems = [tpl({ po: '945' })];
    expect(findDuplicatePos(events, tplItems)).toHaveLength(1);
  });

  it('matches when only the event `ship` field carries the number', () => {
    const events = [ev({ po: undefined, ship: 'Mantis 945' })];
    const tplItems = [tpl({ po: '945' })];
    expect(findDuplicatePos(events, tplItems)).toHaveLength(1);
  });

  it('matches even when the calendar brand and the 3PL supplier disagree', () => {
    const events = [ev({ po: 'KLN 945' })]; // unrelated brand prefix
    const tplItems = [tpl({ po: '945' })];
    const dups = findDuplicatePos(events, tplItems);
    expect(dups).toHaveLength(1);
    expect(dups[0].po).toBe('945');
  });

  it('skips a tpl row that displays as received', () => {
    const events = [ev({ po: 'Tuffy\'s 945' })];
    const tplItems = [tpl({ po: '945', received: true })];
    expect(findDuplicatePos(events, tplItems)).toHaveLength(0);
  });

  it('skips a tpl row received only via the manual override', () => {
    const events = [ev({ po: 'Tuffy\'s 945' })];
    const tplItems = [tpl({ po: '945', received: false, receivedManual: true })];
    expect(findDuplicatePos(events, tplItems)).toHaveLength(0);
  });

  it('ignores non-inbound calendar event types (e.g. outbound)', () => {
    const events = [ev({ type: 'ob_sched', po: 'Truck 945' })];
    const tplItems = [tpl({ po: '945' })];
    expect(findDuplicatePos(events, tplItems)).toHaveLength(0);
  });

  it('matches a range title that spans the tpl PO number', () => {
    const events = [ev({ po: 'SF 883-901' })];
    const tplItems = [tpl({ po: '890' })];
    const dups = findDuplicatePos(events, tplItems);
    expect(dups).toHaveLength(1);
    expect(dups[0].po).toBe('890');
  });

  it('strips a time like "8am" from the title before matching', () => {
    const events = [ev({ po: "Tuffy's 945 8am" })];
    const tplItems = [tpl({ po: '945' })];
    expect(findDuplicatePos(events, tplItems)).toHaveLength(1);
  });

  it('returns an empty array when nothing is duplicated', () => {
    const events = [ev({ po: 'EA 757' }), ev({ type: 'ob_sched', po: 'Truck A' })];
    const tplItems = [tpl({ po: '912' }), tpl({ po: '950', received: true })];
    expect(findDuplicatePos(events, tplItems)).toEqual([]);
  });

  it('flags a hand-added row the same as a feed row — it is a plain tpl item with no special fields', () => {
    // A row from the add popup (sheetArrivalDate/sheetLocationCode both null, no supplier yet)
    // is otherwise shaped exactly like any other tplItems entry, so it should trip the same flag.
    const events = [ev({ type: 'inbound', date: '2026-12-29', po: "Tuffy's 99999 8am" })];
    const tplItems = [tpl({ po: '99999', locationCode: 'TQL', arrivalDate: '2026-12-29' })];
    const dups = findDuplicatePos(events, tplItems);
    expect(dups).toHaveLength(1);
    expect(dups[0].po).toBe('99999');
  });
});

describe('display text helpers', () => {
  it('bannerText reports the count and the PO list', () => {
    const dups = findDuplicatePos(
      [ev({ po: '945' }), ev({ po: '941' })],
      [tpl({ po: '945' }), tpl({ po: '941' })]
    );
    const text = bannerText(dups);
    expect(text).toContain('2 POs');
    expect(text).toContain('945');
    expect(text).toContain('941');
    expect(text).toContain('ARC calendar and 3PL Inbound');
  });

  it('bannerText is empty with no duplicates', () => {
    expect(bannerText([])).toBe('');
  });

  it('popupWarningText names the matching calendar event date + title', () => {
    const text = popupWarningText('945', [ev({ date: '2026-12-29', po: "Tuffy's 945 8am" })]);
    expect(text).toContain('12/29');
    expect(text).toContain("Tuffy's 945 8am");
  });

  it('calendarBadgeTooltip names the 3PL location and date', () => {
    const text = calendarBadgeTooltip(
      '945',
      [tpl({ po: '945', locationCode: 'ABONTARIO', arrivalDate: '2026-12-29' })],
      [{ code: 'ABONTARIO', name: 'AB Ontario, CA' }]
    );
    expect(text).toContain('AB Ontario, CA');
    expect(text).toContain('12/29');
  });

  it('tplBadgeTooltip names the calendar event date and title', () => {
    const text = tplBadgeTooltip('945', [ev({ date: '2026-12-29', po: "Tuffy's 945 8am" })]);
    expect(text).toContain('12/29');
    expect(text).toContain("Tuffy's 945 8am");
  });
});
