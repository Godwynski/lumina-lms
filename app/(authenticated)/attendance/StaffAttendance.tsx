"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { AdminTableShell } from "@/components/admin/AdminTableShell";
import { Button } from "@/components/ui/button";
import { CompactPagination } from "@/components/ui/compact-pagination";
import { useSearchText } from "@/hooks/use-search-text";
import { useServerList } from "@/hooks/use-server-list";
import { getAttendanceHistoryPage, type AttendanceHistoryPage, type AttendanceSort } from "@/lib/actions/attendance";
import { cn } from "@/lib/utils";
import { AttendanceHistoryFilters } from "./AttendanceHistoryFilters";
import { AttendanceScanner } from "./AttendanceScanner";
import { AttendanceTable, DEFAULT_SORT } from "./AttendanceTable";
import { ManualEntry } from "./ManualEntry";
import { useAttendanceDesk } from "./use-attendance-desk";
import toolbarStyles from "./AttendanceToolbar.module.css";

const FIRST_REQUEST = { search: '', from: '', to: '', page: 1, sort: DEFAULT_SORT as AttendanceSort };
type HistoryRequest = typeof FIRST_REQUEST;
const LIVE_TABLES = ['attendance', 'profiles'];

const loadHistory = ({ search, from, to, page, sort }: HistoryRequest) => getAttendanceHistoryPage({
  page,
  ...(search && { search }),
  ...((from || to) && { dateRange: { from: from || undefined, to: to || undefined } }),
  ...(sort !== DEFAULT_SORT && { sort }),
});

const sameList = (a: HistoryRequest, b: HistoryRequest) =>
  a.search === b.search && a.from === b.from && a.to === b.to && a.sort === b.sort;

export function StaffAttendance({ initialHistory }: { initialHistory: AttendanceHistoryPage }) {
  // Everyone's records, one page at a time.
  const { request, update, reload, data, dataRequest, error, isLoading } = useServerList({
    firstRequest: FIRST_REQUEST, firstData: initialHistory, load: loadHistory, tables: LIVE_TABLES,
  });
  const desk = useAttendanceDesk(() => void reload());
  const [openPanel, setOpenPanel] = useState<'manual' | 'filters' | null>(null);

  const applySearch = (search: string) => update({ search });
  const search = useSearchText(request.search, applySearch);

  const hasFailed = !isLoading && Boolean(error);
  // Never show another search's records under these filters.
  const response = hasFailed && !sameList(dataRequest, request) ? { ...data, records: [], total: 0, page: 1 } : data;
  const sortBy = (sort: AttendanceSort) => update({ search: search.flush(), sort });

  return (
    <AdminTableShell
      controls={
        <div role="group" aria-label="Attendance controls" className={toolbarStyles.toolbar}>
          <AttendanceScanner desk={desk} />
          <ManualEntry desk={desk} isOpen={openPanel === 'manual'} onOpenChange={(open) => setOpenPanel(open ? 'manual' : null)} />
          <AttendanceHistoryFilters
            isOpen={openPanel === 'filters'}
            onOpenChange={(open) => setOpenPanel(open ? 'filters' : null)}
            search={search.text}
            from={request.from}
            to={request.to}
            sort={request.sort}
            onSearchChange={(text) => text.trim() ? search.type(text) : applySearch(search.clear())}
            onSortChange={sortBy}
            onDateChange={(from, to) => {
              if (from !== request.from || to !== request.to) update({ search: search.flush(), from, to });
            }}
          />
        </div>
      }
      pagination={response.total > 0 && (
        <CompactPagination
          page={response.page}
          totalItems={response.total}
          pageSize={response.pageSize}
          onPageChange={(page) => update({ page })}
          disabled={isLoading}
          variant="ghost"
          itemLabel="records"
        />
      )}
      className={cn("max-w-none animate-in fade-in-50 duration-300", toolbarStyles.logsLayout)}
    >
      {hasFailed && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
          <p role="alert" className="text-sm text-destructive">Couldn&apos;t load attendance records.</p>
          <Button type="button" variant="outline" className="h-11 xl:h-10" onClick={() => update({ page: request.page })}>Retry</Button>
        </div>
      )}
      <div aria-busy={isLoading || undefined}>
        {isLoading && !response.total ? (
          <div className="flex flex-col items-center justify-center p-12 text-primary">
            <Loader2 className="size-8 animate-spin" aria-hidden="true" />
          </div>
        ) : (!hasFailed || response.total > 0) && (
          <AttendanceTable history={response.records} sort={request.sort} onSortChange={sortBy} isFiltered={Boolean(request.search || request.from || request.to)} />
        )}
      </div>
      <p role="status" className="sr-only">
        {isLoading ? 'Loading attendance records…' : hasFailed ? '' : `${response.total} matching attendance records`}
      </p>
    </AdminTableShell>
  );
}
