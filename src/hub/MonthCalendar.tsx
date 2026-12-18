import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from './ui';
import { monthGrid, monthLabel, type MonthRef } from './monthGrid';

export interface CalendarChip {
  id: string;
  kind: 'appt' | 'busy' | 'cancelled';
  time: string;
  label: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_CHIPS = 3;

const chipClass: Record<CalendarChip['kind'], string> = {
  appt: 'border-l-[3px] border-hub-accent-line bg-hub-accent-soft font-semibold text-hub-ink',
  busy: 'border border-dashed border-hub-control bg-hub-muted text-hub-soft',
  cancelled: 'bg-hub-muted text-hub-faint line-through',
};

const dotClass: Record<CalendarChip['kind'], string> = {
  appt: 'bg-hub-accent-fill',
  busy: 'border border-dashed border-hub-control',
  cancelled: 'bg-hub-faint',
};

export default function MonthCalendar({
  month,
  today,
  selected,
  chipsByDay,
  onSelect,
  onMonthChange,
  onToday,
}: {
  month: MonthRef;
  today: string;
  selected: string | null;
  chipsByDay: Map<string, CalendarChip[]>;
  onSelect: (day: string) => void;
  onMonthChange: (delta: number) => void;
  onToday: () => void;
}) {
  const days = monthGrid(month);
  return (
    <div className="mt-4">
      <div className="mb-3 flex items-center gap-2">
        <button onClick={() => onMonthChange(-1)} className="flex h-10 w-10 items-center justify-center rounded-full border border-hub-line hover:border-hub-ink" aria-label="Previous month">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button onClick={() => onMonthChange(1)} className="flex h-10 w-10 items-center justify-center rounded-full border border-hub-line hover:border-hub-ink" aria-label="Next month">
          <ChevronRight className="h-4 w-4" />
        </button>
        <h3 className="m-0 ml-1 min-w-[10rem] text-lg font-bold sm:text-xl" aria-live="polite">{monthLabel(month)}</h3>
        <button onClick={onToday} className="rounded-full border border-hub-line px-3 py-1.5 text-[0.82rem] text-hub-soft hover:border-hub-ink hover:text-hub-ink">
          Today
        </button>
      </div>

      <div role="grid" aria-label={monthLabel(month)} className="grid grid-cols-7 overflow-hidden rounded-2xl border border-hub-line">
        {WEEKDAYS.map((d) => (
          <div key={d} role="columnheader" className="border-b border-hub-line bg-hub-muted px-1 py-2 text-center text-[0.7rem] font-semibold uppercase tracking-wide text-hub-soft sm:px-2 sm:text-left sm:text-[0.75rem]">
            {d}
          </div>
        ))}
        {days.map((d, i) => {
          const chips = chipsByDay.get(d.key) ?? [];
          const isToday = d.key === today;
          const isSelected = d.key === selected;
          const summary = chips.length ? `, ${chips.filter((c) => c.kind !== 'busy').length} appointments, ${chips.filter((c) => c.kind === 'busy').length} busy` : '';
          return (
            <button
              key={d.key}
              role="gridcell"
              aria-selected={isSelected}
              aria-label={`${d.key}${summary}`}
              onClick={() => onSelect(d.key)}
              className={cn(
                'flex min-h-[64px] min-w-0 flex-col items-stretch border-b border-r border-hub-line p-1 text-left align-top sm:min-h-[108px] sm:p-1.5',
                (i + 1) % 7 === 0 && 'border-r-0',
                i >= days.length - 7 && 'border-b-0',
                !d.inMonth && 'bg-hub-bg/40 text-hub-faint',
                isSelected && 'outline outline-2 -outline-offset-2 outline-hub-accent-line',
                'hover:bg-hub-muted/60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-hub-focus',
              )}
            >
              <span
                className={cn(
                  'mb-1 inline-flex h-6 w-6 items-center justify-center self-center rounded-full text-[0.82rem] font-bold sm:self-start',
                  isToday && 'bg-hub-accent-fill text-hub-on-accent',
                )}
              >
                {d.day}
              </span>
              {/* Phones: colored dots. Wider screens: time + name chips. */}
              {chips.length > 0 && (
                <span className="flex flex-wrap justify-center gap-1 sm:hidden" aria-hidden>
                  {chips.slice(0, 4).map((c) => (
                    <span key={c.id} className={cn('h-2 w-2 rounded-full', dotClass[c.kind])} />
                  ))}
                </span>
              )}
              <span className="hidden min-w-0 flex-col gap-1 sm:flex" aria-hidden>
                {chips.slice(0, MAX_CHIPS).map((c) => (
                  <span key={c.id} className={cn('block truncate rounded-md px-1.5 py-0.5 text-[0.74rem]', chipClass[c.kind])}>
                    <span className={cn(c.kind === 'appt' && 'font-bold text-hub-accent-ink')}>{c.time}</span> {c.label}
                  </span>
                ))}
                {chips.length > MAX_CHIPS && (
                  <span className="px-1 text-[0.74rem] text-hub-link">+{chips.length - MAX_CHIPS} more</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap gap-4 text-[0.78rem] text-hub-soft">
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border-l-[3px] border-hub-accent-line bg-hub-accent-soft" />Appointment</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border border-dashed border-hub-control" />Busy (Google)</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-hub-muted" />Cancelled</span>
      </div>
    </div>
  );
}
