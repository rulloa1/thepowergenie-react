import { describe, expect, it } from 'vitest';
import { compactTime, monthGrid, monthLabel, monthOfKey, shiftMonth } from './monthGrid';

describe('monthGrid', () => {
  it('pads December 2026 to full Sunday-first weeks', () => {
    const grid = monthGrid({ year: 2026, month: 12 });
    expect(grid).toHaveLength(35);
    expect(grid[0]).toEqual({ key: '2026-11-29', day: 29, inMonth: false });
    expect(grid[2]).toEqual({ key: '2026-12-01', day: 1, inMonth: true });
    expect(grid.at(-1)).toEqual({ key: '2027-01-02', day: 2, inMonth: false });
    expect(grid.filter((d) => d.inMonth)).toHaveLength(31);
  });

  it('uses six rows when the month needs them', () => {
    // August 2026 starts on a Saturday and has 31 days.
    expect(monthGrid({ year: 2026, month: 8 })).toHaveLength(42);
  });

  it('handles leap-year February', () => {
    expect(monthGrid({ year: 2028, month: 2 }).filter((d) => d.inMonth)).toHaveLength(29);
  });
});

describe('month helpers', () => {
  it('shifts across year boundaries', () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('reads a month from a day key and labels it', () => {
    expect(monthOfKey('2026-12-14')).toEqual({ year: 2026, month: 12 });
    expect(monthLabel({ year: 2026, month: 12 })).toBe('December 2026');
  });

  it('shortens times for day chips', () => {
    expect(compactTime('2:00 PM')).toBe('2p');
    expect(compactTime('11:30 AM')).toBe('11:30a');
  });
});
