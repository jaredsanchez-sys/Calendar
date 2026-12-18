import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PROTOTYPE_BODY_HTML } from '../lib/prototype-body';

// lib/prototype.ts drives the page with raw querySelector calls against the markup in
// lib/prototype-body.ts. Nothing type-checks that coupling, so these tests pin the ids
// and classes the new toggle / tent pole handlers depend on.

const css = readFileSync(join(__dirname, '..', 'app', 'globals.css'), 'utf8');

beforeEach(() => {
  document.body.innerHTML = PROTOTYPE_BODY_HTML;
});

const $ = (s: string) => document.querySelector(s);

describe('hours-tracker toggle markup', () => {
  it('exposes the checkbox the toggle handler binds to', () => {
    const ck = $('#hoursToggleCk') as HTMLInputElement | null;
    expect(ck).not.toBeNull();
    expect(ck!.type).toBe('checkbox');
    expect(ck!.checked).toBe(false); // default OFF
  });

  it('is labelled "Show hours tracker"', () => {
    expect($('#hoursToggle')!.textContent).toContain('Show hours tracker');
  });

  it('sits in the header alongside the admin/viewer toggle', () => {
    const header = $('header')!;
    expect(header.contains($('#hoursToggle'))).toBe(true);
    expect(header.contains($('#roleToggle'))).toBe(true);
  });

  it('starts hidden before any JS runs — no flash of the ops panels', () => {
    expect($('#app')!.classList.contains('hours-off')).toBe(true);
  });

  it('marks every ops panel and its tab as hours-only', () => {
    ['posted', 'inbound', 'completed'].forEach((t) => {
      expect($(`#panel-${t}`)!.classList.contains('hours-only')).toBe(true);
      expect($(`#tabs button[data-tab="${t}"]`)!.classList.contains('hours-only')).toBe(true);
    });
  });

  it('leaves the calendar panel and its tab alone', () => {
    expect($('#panel-cal')!.classList.contains('hours-only')).toBe(false);
    expect($('#tabs button[data-tab="cal"]')!.classList.contains('hours-only')).toBe(false);
  });

  it('the ARC pallets and completed ARCs sections live inside hours-only panels', () => {
    expect($('#panel-posted')!.querySelector('#arcPalTbl')).not.toBeNull();
    expect($('#panel-completed')!.querySelector('#completedTbl')).not.toBeNull();
  });

  it('globals.css hides hours-only content when the app is hours-off', () => {
    expect(css).toContain('.hours-off .hours-only{display:none!important}');
  });
});

describe('tent pole markup', () => {
  it('offers Tent Pole as an event category', () => {
    expect($('#evType option[value="tentpole"]')!.textContent).toBe('Tent Pole');
  });

  it('has the three date inputs plus a relabel-able date label', () => {
    expect(($('#evDate') as HTMLInputElement).type).toBe('date');
    expect(($('#evEndDate') as HTMLInputElement).type).toBe('date');
    expect(($('#evCutoffDate') as HTMLInputElement).type).toBe('date');
    expect($('#evDateLbl')).not.toBeNull();
  });

  it('keeps the end/cut-off fields hidden until Tent Pole is picked', () => {
    expect(($('.tp-fields') as HTMLElement).style.display).toBe('none');
  });

  it('has an inline slot for the validation error / soft warning', () => {
    expect($('#evTpMsg')).not.toBeNull();
  });

  it('has an admin Edit button on the read-only detail card', () => {
    const btn = $('#evViewEdit') as HTMLElement;
    expect(btn).not.toBeNull();
    expect(btn.style.display).toBe('none'); // shown only for admins viewing a tent pole
  });

  it('has a calendar filter chip and a legend entry', () => {
    expect($('#calFilters [data-fcat="tentpole"]')).not.toBeNull();
    expect($('.legend')!.textContent).toContain('Tent Pole');
  });

  it('globals.css defines a strip class for every palette slot, plus the cutoff badge', () => {
    for (let i = 0; i < 5; i++) expect(css).toContain(`.tp-strip.tp-c${i}{`);
    expect(css).toContain('.tp-cutoff{');
  });

  it('tent pole colors do not collide with any existing event-type color', () => {
    const grab = (name: string) => css.match(new RegExp(`--${name}:(#[0-9a-f]{6})`, 'i'))?.[1];
    const existing = ['inbound', 'ib-tent', 'ob-tent', 'ob-sched', 'bid', 'shipment', 'accent', 'ok', 'warn', 'danger']
      .map(grab)
      .filter(Boolean);
    const tentPole = ['tp0', 'tp1', 'tp2', 'tp3', 'tp4'].map(grab);
    expect(tentPole.every(Boolean)).toBe(true);
    tentPole.forEach((c) => expect(existing).not.toContain(c));
    expect(new Set(tentPole).size).toBe(5); // and they're distinct from each other
  });
});

describe('Line Hours focus segment dimming (see lib/prototype.ts lhSegOverlay)', () => {
  // A dimmed `.lh-seg` sits directly on top of its parent `.lhb`, and both read the same
  // `--c` line color — a merged bar's focused and unfocused slices are the exact same hue.
  // Dimming via opacity on a background that's `inherit`ed (or absent) from that same-colored
  // parent blends a color into an identical color and is invisible, which is exactly the
  // "overlap" Jared saw between two focused shipments back to back. The fix paints an opaque
  // overlay instead, which darkens the slice regardless of what color sits behind it.
  it('.lh-seg-dim darkens toward the page background instead of fading an inherited, same-colored background', () => {
    expect(css).not.toMatch(/\.lh-seg-dim\s*\{\s*opacity:/);
    expect(css).not.toMatch(/\.lh-seg\s*\{[^}]*background:\s*inherit/);
    const m = css.match(/\.lh-seg-dim\{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m![1]).toMatch(/^background:rgba\(/);
    expect(m![1]).not.toContain('var(--c)');
  });
});
