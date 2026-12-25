"use client";

import { useMemo } from "react";
import { Calendar as CalendarIcon, Clock, LogIn, LogOut } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { LuminaTable, type LuminaColumn } from "@/components/common/LuminaTable";
import type { AttendanceRecord, AttendanceSort } from "@/lib/actions/attendance";
import toolbarStyles from "./AttendanceToolbar.module.css";

export const DEFAULT_SORT = 'checkin-desc';
export type PersonalSort = Exclude<AttendanceSort, `patron-${string}`>;
export const personalSortOptions: { value: PersonalSort; label: string }[] = [
  { value: 'checkin-desc', label: 'Check-in (newest)' },
  { value: 'checkin-asc', label: 'Check-in (oldest)' },
  { value: 'checkout-desc', label: 'Check-out (newest)' },
  { value: 'checkout-asc', label: 'Check-out (oldest)' },
];

const logDateFormatter = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: '2-digit', timeZone: 'Asia/Manila',
});
const logTimeFormatter = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Manila',
});

export function AttendanceTable({ 
  history, 
  sort,
  onSortChange,
  isPersonal = false,
  isFiltered = false
}: { 
  history: AttendanceRecord[],
  sort: AttendanceSort,
  onSortChange: (sort: AttendanceSort) => void,
  isPersonal?: boolean,
  isFiltered?: boolean
}) {
  const columns = useMemo<LuminaColumn<AttendanceRecord>[]>(() => {
    const cols: LuminaColumn<AttendanceRecord>[] = [];
    const columnSort = (field: 'patron' | 'checkin' | 'checkout') => {
      const direction = sort === `${field}-asc` ? 'asc' : sort === `${field}-desc` ? 'desc' : undefined;
      const next = direction === 'asc' || (!direction && field !== 'patron') ? 'desc' : 'asc';
      return { direction, onToggle: () => onSortChange(`${field}-${next}`) } as const;
    };
    
    if (!isPersonal) {
      cols.push({
        header: "User",
        sort: columnSort('patron'),
        cell: (record) => (
          <div className="flex items-center gap-3">
            <Avatar aria-hidden="true" className="h-8 w-8">
              <AvatarFallback className="bg-muted text-muted-foreground text-[0.6875rem] font-bold">
                {(record.profiles?.full_name || "Student").charAt(0)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="break-words text-xs font-semibold">{record.profiles?.full_name || "Student"}</p>
              {record.profiles?.student_id && (
                <p className="break-words text-xs text-muted-foreground">{record.profiles.student_id}</p>
              )}
            </div>
          </div>
        )
      });
    }

    cols.push({
      header: "Date",
      className: "w-[130px]",
      cell: (record) => (
        <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
          <CalendarIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <time dateTime={record.check_in_at}>{logDateFormatter.format(new Date(record.check_in_at))}</time>
        </div>
      )
    });

    cols.push(
      {
        header: "Check In",
        sort: columnSort('checkin'),
        className: "w-[120px]",
        cell: (record) => (
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <LogIn className="size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
            <time dateTime={record.check_in_at}>{logTimeFormatter.format(new Date(record.check_in_at))}</time>
          </div>
        )
      },
      {
        header: "Check Out",
        sort: columnSort('checkout'),
        className: "w-[190px]",
        cell: (record) => (
          <div className="flex items-center gap-1.5 flex-wrap text-xs font-medium">
            {record.check_out_at ? (
              <>
                <LogOut className="size-3.5 shrink-0 text-orange-600" aria-hidden="true" />
                <time dateTime={record.check_out_at}>{logTimeFormatter.format(new Date(record.check_out_at))}</time>
                {record.notes === "No Log Out" && <NoLogOutBadge />}
              </>
            ) : (
              <StillInLibraryBadge />
            )}
          </div>
        )
      }
    );

    return cols;
  }, [isPersonal, sort, onSortChange]);

  return (
    <LuminaTable
      data={history}
      columns={columns}
      className={isPersonal ? "record-table-head" : undefined}
      noBorder
      layoutClasses={isPersonal ? undefined : { compact: toolbarStyles.compactLogs, table: toolbarStyles.logTable }}
      emptyState={isFiltered ? {
        title: "No logs found",
        description: "No visits match your search or dates.",
        icon: Clock
      } : {
        title: "No visits yet",
        description: isPersonal ? "Your library visits will appear here after you check in." : "Visits will appear here after a patron checks in.",
        icon: Clock,
        variant: "first-use"
      }}
      renderMobileRow={(record) => (
        <article className="space-y-3 text-sm">
          <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            {!isPersonal && (
              <div className="min-w-0">
                <p className="break-words font-semibold">{record.profiles?.full_name || "Student"}</p>
                {record.profiles?.student_id && <p className="break-words text-xs text-muted-foreground">{record.profiles.student_id}</p>}
              </div>
            )}
            <time dateTime={record.check_in_at} className={isPersonal ? "font-semibold" : "text-xs text-muted-foreground"}>
              {logDateFormatter.format(new Date(record.check_in_at))}
            </time>
          </header>
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-2">
            <div className="min-w-0 space-y-1">
              <dt className="text-xs text-muted-foreground">Check in</dt>
              <dd className="font-medium tabular-nums">
                <time dateTime={record.check_in_at}>{logTimeFormatter.format(new Date(record.check_in_at))}</time>
              </dd>
            </div>
            <div className="min-w-0 space-y-1">
              <dt className="text-xs text-muted-foreground">Check out</dt>
              <dd className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium tabular-nums">
                {record.check_out_at ? (
                  <>
                    <time dateTime={record.check_out_at}>{logTimeFormatter.format(new Date(record.check_out_at))}</time>
                    {record.notes === "No Log Out" && <NoLogOutBadge />}
                  </>
                ) : <StillInLibraryBadge />}
              </dd>
            </div>
          </dl>
        </article>
      )}
    />
  );
}

function NoLogOutBadge() {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-amber-800 font-bold uppercase tracking-wider text-[0.6875rem] bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/30">
      No Log Out
    </span>
  );
}

function StillInLibraryBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-emerald-700 font-bold uppercase tracking-wider text-[0.6875rem] bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
      Still in library
    </span>
  );
}
