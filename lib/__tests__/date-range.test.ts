import { describe, expect, it, vi } from 'vitest';
import { isWithinManilaDateRange, libraryDate } from '@/lib/date-range';

describe('libraryDate', () => {
  it("is the library's calendar day, whatever form the moment comes in", () => {
    const moment = '2026-11-19T16:00:00Z'; // midnight in Manila
    expect(libraryDate(moment)).toBe('2026-11-20');
    expect(libraryDate(new Date(moment))).toBe('2026-11-20');
    expect(libraryDate(Date.parse(moment) - 1)).toBe('2026-11-19');
  });

  it('is today when no moment is given', () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T16:30:00Z') });
    expect(libraryDate()).toBe('2027-01-01');
    vi.useRealTimers();
  });
});

describe('isWithinManilaDateRange', () => {
  it('passes everything when no bounds are set', () => {
    expect(isWithinManilaDateRange('2026-11-14T08:30:00Z', '', '')).toBe(true);
    expect(isWithinManilaDateRange(null, '', '')).toBe(true);
  });

  it('compares the Manila calendar date, inclusive on both ends', () => {
    // 2026-11-13T17:00Z is 2026-11-14 01:00 in Manila
    expect(isWithinManilaDateRange('2026-11-13T17:00:00Z', '2026-11-14', '2026-11-14')).toBe(true);
    expect(isWithinManilaDateRange('2026-11-13T15:59:00Z', '2026-11-14', '')).toBe(false);
    expect(isWithinManilaDateRange('2026-11-14T15:59:00Z', '', '2026-11-14')).toBe(true);
    expect(isWithinManilaDateRange('2026-11-14T16:00:00Z', '', '2026-11-14')).toBe(false);
  });

  it('rejects missing or invalid timestamps once a bound is set', () => {
    expect(isWithinManilaDateRange(null, '2026-01-01', '')).toBe(false);
    expect(isWithinManilaDateRange('not-a-date', '', '2026-01-01')).toBe(false);
  });
});
