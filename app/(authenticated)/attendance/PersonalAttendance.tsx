"use client";

import { useMemo, useState } from "react";
import { ArrowUpDown, Calendar as CalendarIcon } from "lucide-react";
import { AdminTableShell } from "@/components/admin/AdminTableShell";
import { TableSortSelect } from "@/components/common/TableSort";
import { useLiveRefresh } from "@/components/providers/RealtimeProvider";
import { Button } from "@/components/ui/button";
import { CompactPagination } from "@/components/ui/compact-pagination";
import { Input } from "@/components/ui/input";
import type { AttendanceRecord } from "@/lib/actions/attendance";
import { isWithinManilaDateRange } from "@/lib/date-range";
import { cn } from "@/lib/utils";
import { AttendanceTable, DEFAULT_SORT, personalSortOptions, type PersonalSort } from "./AttendanceTable";

const PAGE_SIZE = 10;

/** Someone's own visits: every record is already here, so dates, sorting and pages need no request. */
export function PersonalAttendance({ records }: { records: AttendanceRecord[] }) {
  useLiveRefresh(['attendance']);
  const [sort, setSort] = useState<PersonalSort>(DEFAULT_SORT);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  // Phone only: the date range folds behind a calendar button (always shown from sm up).
  const [phoneDatesOpen, setPhoneDatesOpen] = useState(false);

  const matching = useMemo(() => {
    const inRange = records.filter((record) => isWithinManilaDateRange(record.check_in_at, from, to));
    if (sort === DEFAULT_SORT) return inRange;
    const field = sort.startsWith('checkout') ? 'check_out_at' : 'check_in_at';
    const direction = sort.endsWith('asc') ? 1 : -1;
    return inRange.sort((first, second) => {
      const [a, b] = [first[field], second[field]];
      // Open visits have no check-out time; they come last either way.
      const order = a && b ? direction * (Date.parse(a) - Date.parse(b)) : Number(!a) - Number(!b);
      return order || second.id.localeCompare(first.id);
    });
  }, [records, from, to, sort]);
  const activePage = Math.min(page, Math.max(1, Math.ceil(matching.length / PAGE_SIZE)));

  const applySort = (value: string) => {
    setPage(1);
    setSort(value as PersonalSort);
  };
  const applyDates = (nextFrom: string, nextTo: string) => {
    setPage(1);
    setFrom(nextFrom);
    setTo(nextTo);
  };

  return (
    <AdminTableShell
      controls={
        <div data-testid="personal-attendance-toolbar" className="app-toolbar-row sm:items-end max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <p className="flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground sm:h-11 max-sm:min-w-0 max-sm:text-sm max-sm:font-semibold max-sm:text-foreground">
            <CalendarIcon className="w-3.5 h-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 max-sm:break-words">{from || to ? 'Filtered History' : 'All-Time History'}</span>
          </p>
          <div
            id="personal-attendance-dates"
            role="group"
            aria-label="Date range"
            className={cn(
              "date-pair min-w-0 items-end text-xs font-medium text-muted-foreground sm:flex sm:flex-wrap max-sm:col-span-3",
              !phoneDatesOpen && "max-sm:hidden",
            )}
          >
            <label className="grid min-w-0 gap-1">
              From
              <Input type="date" value={from} max={to || undefined} onChange={(event) => applyDates(event.target.value, to)} className="app-toolbar-control w-full min-w-0 px-2 sm:w-40" />
            </label>
            <label className="grid min-w-0 gap-1">
              To
              <Input type="date" value={to} min={from || undefined} onChange={(event) => applyDates(from, event.target.value)} className="app-toolbar-control w-full min-w-0 px-2 sm:w-40" />
            </label>
            {(from || to) && (
              <Button type="button" variant="ghost" size="sm" className="col-span-full h-11 justify-self-start xl:h-10" onClick={() => applyDates('', '')}>
                Clear dates
              </Button>
            )}
          </div>
          {/* Phone: the native sort picker sits invisibly over an icon, so a tap still opens it. */}
          <div data-testid="personal-attendance-sort" className="relative md:hidden max-sm:col-start-2 max-sm:row-start-1 max-sm:size-11 max-sm:rounded-lg max-sm:border max-sm:border-border max-sm:bg-background max-sm:has-[:focus-visible]:ring-2 max-sm:has-[:focus-visible]:ring-ring">
            <TableSortSelect className="max-sm:absolute max-sm:inset-0 max-sm:size-full max-sm:cursor-pointer max-sm:opacity-0" value={sort} options={personalSortOptions} onChange={applySort} />
            <ArrowUpDown className="pointer-events-none absolute left-1/2 top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 sm:hidden" aria-hidden="true" />
          </div>
          <Button type="button" variant="outline" aria-label="Filter by date" title="Filter by date"
            aria-expanded={phoneDatesOpen} aria-controls="personal-attendance-dates"
            onClick={() => setPhoneDatesOpen((open) => !open)}
            className="app-toolbar-control relative w-11 px-0 sm:hidden max-sm:col-start-3 max-sm:row-start-1">
            <CalendarIcon className="size-4" aria-hidden="true" />
            {(from || to) && <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" />}
          </Button>
        </div>
      }
      pagination={matching.length > 0 && (
        <CompactPagination
          page={activePage}
          totalItems={matching.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          variant="ghost"
          itemLabel="records"
        />
      )}
      className="max-w-none animate-in fade-in-50 duration-300"
    >
      <AttendanceTable
        history={matching.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE)}
        sort={sort}
        onSortChange={applySort}
        isPersonal
        isFiltered={Boolean(from || to)}
      />
    </AdminTableShell>
  );
}
