"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Calendar as CalendarIcon, ListFilter, Search } from "lucide-react";
import { TableSortSelect } from "@/components/common/TableSort";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AttendanceSort } from "@/lib/actions/attendance";
import { cn } from "@/lib/utils";
import { personalSortOptions } from "./AttendanceTable";
import toolbarStyles from "./AttendanceToolbar.module.css";

const staffSortOptions: { value: AttendanceSort; label: string }[] = [
  ...personalSortOptions,
  { value: 'patron-asc', label: 'Patron (A–Z)' },
  { value: 'patron-desc', label: 'Patron (Z–A)' },
];
const dateLabelFormatter = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC',
});

export function AttendanceHistoryFilters({ isOpen, onOpenChange, search, from, to, sort, onSearchChange, onDateChange, onSortChange }: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  search: string;
  from: string;
  to: string;
  sort: AttendanceSort;
  onSearchChange: (value: string) => void;
  onDateChange: (from: string, to: string) => void;
  onSortChange: (sort: AttendanceSort) => void;
}) {
  const [draftFrom, setDraftFrom] = useState('');
  const [draftTo, setDraftTo] = useState('');
  const [dateError, setDateError] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const toInput = useRef<HTMLInputElement>(null);
  const start = from ? new Date(`${from}T00:00:00Z`) : null;
  const end = to ? new Date(`${to}T00:00:00Z`) : null;
  const hasRange = Boolean(start || end);
  let label = 'Date range';
  if (start && end) label = dateLabelFormatter.formatRange(start, end);
  else if (start) label = `From ${dateLabelFormatter.format(start)}`;
  else if (end) label = `Through ${dateLabelFormatter.format(end)}`;

  function closeDates() {
    onOpenChange(false);
    toggle.current?.focus();
  }

  function applyDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draftFrom && draftTo && draftFrom > draftTo) {
      setDateError('Enter a To date on or after the From date.');
      toInput.current?.focus();
      return;
    }
    onDateChange(draftFrom, draftTo);
    closeDates();
  }

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !isOpen) return;
    event.preventDefault();
    closeDates();
  }

  return (
    <>
      <div className={cn("relative min-w-0", toolbarStyles.searchControl)}>
        <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          maxLength={120}
          aria-label="Search attendance by patron name or ID"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search logs"
          className="app-toolbar-control pl-7 pr-1"
        />
      </div>
      <Button
        ref={toggle}
        type="button"
        variant="outline"
        aria-controls="attendance-history-dates"
        aria-expanded={isOpen}
        aria-label={hasRange ? `Date range: ${label}` : 'Date range'}
        title={hasRange ? label : 'Attendance filters'}
        className={cn('app-toolbar-control relative', toolbarStyles.filterButton, (hasRange || isOpen) && 'bg-accent text-accent-foreground')}
        onKeyDown={closeOnEscape}
        onClick={() => {
          if (!isOpen) {
            setDraftFrom(from);
            setDraftTo(to);
            setDateError('');
          }
          onOpenChange(!isOpen);
        }}
      >
        <ListFilter className={toolbarStyles.compactLabel} aria-hidden="true" />
        <CalendarIcon className={toolbarStyles.wideLabel} aria-hidden="true" />
        <span className={toolbarStyles.wideLabel}>Date range</span>
        {hasRange && <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" />}
      </Button>
      <div id="attendance-history-dates" hidden={!isOpen} className="col-span-full space-y-3 rounded-lg border border-border bg-card p-3"
        onKeyDown={closeOnEscape}>
        <div className={toolbarStyles.logSort}>
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Sort by</span>
          <TableSortSelect className="w-full sm:w-auto" value={sort} options={staffSortOptions}
            onChange={(value) => onSortChange(value as AttendanceSort)} />
        </div>
        <form
          aria-label="Date range"
          onSubmit={applyDates}
          className="flex min-w-0 flex-wrap items-end gap-2"
        >
          {hasRange && <p className="basis-full text-xs font-medium text-muted-foreground">{label}</p>}
          <label className="grid min-w-0 flex-1 basis-36 gap-1 text-xs font-medium text-muted-foreground sm:max-w-40">
            From
            <Input type="date" value={draftFrom} max={draftTo || "9999-12-31"} className="h-11 w-full min-w-0 px-2"
              onChange={(event) => { setDraftFrom(event.target.value); setDateError(''); }} />
          </label>
          <label className="grid min-w-0 flex-1 basis-36 gap-1 text-xs font-medium text-muted-foreground sm:max-w-40">
            To
            <Input ref={toInput} type="date" value={draftTo} min={draftFrom || undefined} max="9999-12-31" className="h-11 w-full min-w-0 px-2"
              aria-invalid={Boolean(dateError)} aria-describedby={dateError ? 'attendance-history-date-error' : undefined}
              onChange={(event) => { setDraftTo(event.target.value); setDateError(''); }} />
          </label>
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            {(hasRange || draftFrom || draftTo) && (
              <Button type="button" variant="ghost" className="h-11" onClick={() => { onDateChange('', ''); closeDates(); }}>
                Clear dates
              </Button>
            )}
            <Button type="submit" className="h-11 shadow-none" disabled={!hasRange && !draftFrom && !draftTo}>Apply</Button>
          </div>
          {dateError && (
            <p id="attendance-history-date-error" role="alert" className="w-full text-xs text-destructive">{dateError}</p>
          )}
        </form>
      </div>
    </>
  );
}
