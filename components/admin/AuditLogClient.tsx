"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { Download, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { OverflowActionsMenu } from "@/components/common/OverflowActionsMenu";
import { TableSortSelect } from "@/components/common/TableSort";
import { ToolbarSearchField } from "@/components/common/ToolbarSearchField";
import { Button } from "@/components/ui/button";
import { CompactPagination } from "@/components/ui/compact-pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { useSearchText } from "@/hooks/use-search-text";
import { cn, parsePage } from "@/lib/utils";
import { AdminTableShell } from "./AdminTableShell";
import { AUDIT_FILTER_KEYS, auditFilterParams, describeAuditFilters, readAuditFilters, type AuditSort } from "./audit-filters";
import { AuditLogEntries, type AuditLog } from "./AuditLogEntries";
import { AuditLogFilterDialog } from "./AuditLogFilterDialog";
import { AuditSubjectChip } from "./AuditSubjectFilter";

const AuditLogExportModal = dynamic(() => import("./AuditLogExportModal").then((mod) => mod.AuditLogExportModal), { ssr: false });
const BookDetailModal = dynamic(() => import("@/components/catalog/BookDetailModal").then((mod) => mod.BookDetailModal), { ssr: false });

const PAGE_SIZE = 20;
const sortOptions: { value: AuditSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
];

async function fetchLogs(url: string): Promise<{ logs: AuditLog[]; total: number }> {
  const response = await fetch(url);
  if (response.ok) return response.json();
  if (response.status === 401 || response.status === 403) {
    throw new Error("Your session may have ended, or your account cannot view audit logs. Sign in again.");
  }
  const body = await response.json().catch(() => null);
  throw new Error(body?.error || "The records could not be loaded. Try again.");
}

/** Filters, sort and page live in the URL. Anything but a page change starts again from page 1. */
function updateUrl(changes: Record<string, string>) {
  const params = new URLSearchParams(window.location.search);
  params.delete("page");
  for (const [key, value] of Object.entries(changes)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
}

export function AuditLogClient() {
  const params = useSearchParams();
  const filters = readAuditFilters(params);
  const { bookId, studentId, copyId, userId } = filters;
  const page = parsePage(params.get("page"));
  const sort: AuditSort = params.get("sort") === "oldest" ? "oldest" : "newest";
  const search = useSearchText(filters.query, (query) => updateUrl({ query }), 400);
  const [openDialog, setOpenDialog] = useState<"filters" | "export" | null>(null);
  const [detailBookId, setDetailBookId] = useState<string | null>(null);

  const request = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String((page - 1) * PAGE_SIZE),
    ...(sort === "oldest" && { sort }),
    ...auditFilterParams(filters),
  });
  const { data, error, isLoading } = useSWR(`/api/admin/audit-logs?${request}`, fetchLogs, {
    keepPreviousData: true,
    onError: (failure: Error) => toast.error(failure.message),
  });

  const dialogFilterCount = [bookId, studentId, copyId, userId, filters.entityType, filters.actionType, filters.startDate || filters.endDate].filter(Boolean).length;
  const hasFilters = dialogFilterCount > 0 || Boolean(search.text);
  const changeSort = (next: string) => updateUrl({ sort: next === "oldest" ? next : "", query: search.flush() });
  const clearFilters = () => {
    search.clear();
    updateUrl(Object.fromEntries(AUDIT_FILTER_KEYS.map((key) => [key, ""])));
  };

  return (
    <>
      <AdminTableShell
        className="min-h-[calc(100svh-140px)]"
        controls={
          <div className="flex w-full flex-col gap-3">
            <div className="app-toolbar-row w-full">
              <div className="app-toolbar-search">
                <ToolbarSearchField
                  label="Search audit records"
                  placeholder="Search records, names, or actions…"
                  shortPlaceholder="Search records"
                  value={search.text}
                  onChange={search.type}
                  onClear={() => updateUrl({ query: search.clear() })}
                />
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:basis-full">
                <Button
                  variant={dialogFilterCount > 0 ? "secondary" : "outline"}
                  onClick={() => setOpenDialog("filters")}
                  className={cn("app-toolbar-control gap-2 px-3.5 max-sm:grow", dialogFilterCount > 0 && "border-primary/20 bg-primary/10 text-primary hover:bg-primary/15")}
                >
                  <SlidersHorizontal aria-hidden="true" />
                  <span>Filters</span>
                  {dialogFilterCount > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[0.6875rem] font-bold text-primary-foreground">{dialogFilterCount}</span>
                  )}
                </Button>
                <TableSortSelect value={sort} onChange={changeSort} options={sortOptions} className="shrink-0 max-sm:order-last max-sm:grow xl:hidden" />
                <OverflowActionsMenu
                  label="Audit log actions"
                  className="lg:hidden"
                  actions={[{ id: "export-audit", label: "Export", icon: Download, onSelect: () => setOpenDialog("export") }]}
                />
                <Button size="sm" onClick={() => setOpenDialog("export")} className="app-toolbar-control hidden px-4 lg:inline-flex">
                  <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                  <span>Export</span>
                </Button>
              </div>
            </div>
            {hasFilters && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Active audit filters">
                {bookId && <AuditSubjectChip kind="book" label="Book" value={bookId} onRemove={() => updateUrl({ bookId: "", copyId: "" })} />}
                {studentId && <AuditSubjectChip kind="student" label="Student" value={studentId} onRemove={() => updateUrl({ studentId: "" })} />}
                {copyId && <AuditSubjectChip kind="copy" label="Copy" value={copyId} bookId={bookId} onRemove={() => updateUrl({ copyId: "" })} />}
                {userId && <AuditSubjectChip kind="actor" label="Performed by" value={userId} onRemove={() => updateUrl({ userId: "" })} />}
                {describeAuditFilters(filters).map(({ key, name, value }) => (
                  <button
                    key={key}
                    type="button"
                    className="rounded-lg border px-3 py-1.5 text-xs hover:bg-muted touch:min-h-11"
                    aria-label={`Remove ${name.toLowerCase()} filter`}
                    onClick={() => updateUrl({ [key]: "" })}
                  >
                    {name}: {value} <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}
            <p role="status" className={error ? "text-xs text-destructive" : "sr-only"}>
              {error ? "Unable to load records. Adjust the filters or reload to retry." : isLoading || !data ? "Loading records…" : `${data.total.toLocaleString()} matching records`}
            </p>
          </div>
        }
        pagination={data && data.total > 0 && (
          <CompactPagination
            page={page}
            totalItems={data.total}
            pageSize={PAGE_SIZE}
            onPageChange={(next) => updateUrl({ page: next === 1 ? "" : String(next) })}
            itemLabel="entries"
          />
        )}
      >
        <div className="p-2 sm:p-4" aria-busy={isLoading || undefined}>
          {data?.logs.length ? (
            <AuditLogEntries logs={data.logs} sort={sort} onSortChange={changeSort} onOpenBook={setDetailBookId} />
          ) : isLoading || (!data && !error) ? (
            <div className="space-y-4 p-2">
              {Array.from({ length: 8 }, (_, index) => (
                <div key={index} className="h-12 w-full animate-pulse rounded-lg border border-border/5 bg-muted/10" />
              ))}
            </div>
          ) : data && (
            <EmptyState
              noCard
              variant={hasFilters ? "no-results" : "first-use"}
              icon={Search}
              title={hasFilters ? "No Entries Found" : "No entries yet"}
              description={hasFilters ? "Try adjusting your search or filters." : "Actions taken in the system will be recorded here."}
              action={hasFilters ? { label: "Clear all filters", onClick: clearFilters } : undefined}
            />
          )}
        </div>
      </AdminTableShell>

      <AuditLogFilterDialog
        open={openDialog === "filters"}
        onOpenChange={(open) => setOpenDialog(open ? "filters" : null)}
        filters={filters}
        onChange={updateUrl}
        onClear={hasFilters ? clearFilters : undefined}
        status={error ? "Could not load results" : data ? `${data.total.toLocaleString()} matching records` : "Updating…"}
      />
      {openDialog === "export" && (
        <AuditLogExportModal filters={filters} sort={sort} totalCount={data?.total} onClose={() => setOpenDialog(null)} />
      )}
      {detailBookId && (
        <BookDetailModal bookId={detailBookId} open onOpenChange={(open) => { if (!open) setDetailBookId(null); }} variant="read_only" />
      )}
    </>
  );
}
