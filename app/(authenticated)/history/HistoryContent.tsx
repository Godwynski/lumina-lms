"use client";

import { use, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Download, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { AdminTableShell } from "@/components/admin/AdminTableShell";
import { BookDetailModal } from "@/components/catalog/BookDetailModal";
import { BorrowerDetailsModal } from "@/components/common/BorrowerDetailsModal";
import { FineSettlementDialog } from "@/components/common/FineSettlementDialog";
import { LuminaTable } from "@/components/common/LuminaTable";
import { OverflowActionsMenu } from "@/components/common/OverflowActionsMenu";
import { TableSortSelect, type TableSortDirection } from "@/components/common/TableSort";
import { ToolbarSearchField } from "@/components/common/ToolbarSearchField";
import { useLiveRefresh } from "@/components/providers/RealtimeProvider";
import { Button } from "@/components/ui/button";
import { CompactPagination } from "@/components/ui/compact-pagination";
import { useSearchText } from "@/hooks/use-search-text";
import { useUrlFilters } from "@/hooks/use-url-filters";
import { settleBorrowingFine, type BorrowingRecord, type FineResolution } from "@/lib/actions/history";
import type { UserRole } from "@/lib/auth-helpers";
import { describeBookCondition, type BookConditionInput } from "@/lib/book-condition";
import { cn } from "@/lib/utils";
import { exportHistoryToExcel } from "./export-history";
import { historyColumns } from "./history-columns";

interface HistoryContentProps {
  historyPromise: Promise<{ records: BorrowingRecord[]; totalCount: number }>;
  page: number;
  statusFilter: string;
  resolutionFilter?: string;
  searchQuery: string;
  userRole: UserRole;
  userId?: string | null;
}

const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "ACTIVE", label: "Active" },
  { key: "OVERDUE", label: "Overdue" },
  { key: "RETURNED", label: "Returned" },
  { key: "SETTLED", label: "Settlements" },
];

const RESOLUTION_FILTERS = [
  { key: "all", label: "All" },
  { key: "PAID", label: "Paid" },
  { key: "CONDONED", label: "Condoned" },
];

const REPORTS: Record<string, { title: string; sheet: string; fileName: string }> = {
  SETTLED: { title: "Fine Settlements Report", sheet: "Settlements", fileName: "lumina_fine_settlements.xlsx" },
  OVERDUE: { title: "Overdue & Receivable Fines Report", sheet: "Overdue & Receivables", fileName: "lumina_overdue_receivables.xlsx" },
  all: { title: "Borrowing History", sheet: "Borrowing History", fileName: "lumina_borrowing_history.xlsx" },
};

const fineOf = (record: BorrowingRecord) => Number(record.fine_amount ?? 0);
const isReceivable = (record: BorrowingRecord) => !record.fine_settled_at && fineOf(record) > 0;
const allOr = (value: string) => (value.toUpperCase() === "ALL" ? "all" : value.toUpperCase());

export function HistorySkeleton() {
  return (
    <div className="space-y-4 w-full animate-pulse">
      <div className="h-20 w-full bg-muted rounded-lg" />
      <div className="space-y-2">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-24 w-full bg-muted rounded-lg" />
        ))}
      </div>
    </div>
  );
}

function FilterTabs({ label, options, value, onChange, className }: {
  label: string;
  options: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("app-toolbar-segments", className)}>
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          onClick={() => onChange(option.key)}
          className={cn(
            "min-h-11 min-w-11 shrink-0 whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition-colors sm:h-9 sm:min-h-0 sm:min-w-0 sm:px-3",
            value === option.key ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export default function HistoryContent({
  historyPromise,
  page,
  statusFilter,
  resolutionFilter = "all",
  searchQuery,
  userRole,
  userId,
}: HistoryContentProps) {
  const { records, totalCount } = use(historyPromise);
  const router = useRouter();
  const { filters, update, isPending } = useUrlFilters();
  const search = useSearchText(searchQuery, (q) => update({ q }));
  const [selectedBook, setSelectedBook] = useState<BorrowingRecord["books"]>(null);
  const [selectedBorrower, setSelectedBorrower] = useState<BorrowingRecord["profiles"]>(null);
  const [settling, setSettling] = useState<BorrowingRecord | null>(null);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [, startRefresh] = useTransition();
  const [detailTrigger, setDetailTrigger] = useState<HTMLButtonElement | null>(null);
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    detailTrigger?.focus();
  };

  // Live: one merged page refresh when borrowing records change (staff: all; patrons: their own).
  useLiveRefresh(['borrowing_records']);

  const isManager = userRole === "super_admin" || userRole === "librarian";
  const isPrivileged = isManager || (userRole === "library_staff" && filters.get("view") === "logs" && !userId);
  const canExport = !isPrivileged;

  // The list shows what the server sent; the controls show the latest choice right away.
  const status = allOr(statusFilter);
  const resolution = allOr(resolutionFilter);
  const chosenStatus = isPending ? filters.get("status") ?? "all" : statusFilter;
  const chosenResolution = isPending ? filters.get("resolution") ?? "all" : resolution;
  const isSettlementsTab = status === "SETTLED";
  const isPriorityOrder = status === "CURRENT";
  const report = REPORTS[status] ?? REPORTS.all;

  const defaultSort = isSettlementsTab || isPriorityOrder ? "" : "borrowed_desc";
  const currentSort = filters.get("sort") || defaultSort;
  const sortOptions = [
    ...(isPriorityOrder ? [{ value: "", label: "Priority order" }] : []),
    ...(isSettlementsTab ? [{ value: "", label: "Default order" }] : [
      { value: "borrowed_desc", label: "Borrowed · Newest" },
      { value: "borrowed_asc", label: "Borrowed · Oldest" },
      { value: "due_asc", label: "Due · Earliest" },
      { value: "due_desc", label: "Due · Latest" },
    ]),
    { value: "title_asc", label: "Resource · A–Z" },
    { value: "title_desc", label: "Resource · Z–A" },
    ...(isPrivileged ? [
      { value: "patron_asc", label: "Borrower · A–Z" },
      { value: "patron_desc", label: "Borrower · Z–A" },
    ] : []),
  ];
  const changeSort = (sort: string) => update({ q: search.flush(), sort });
  const sortDirection = (key: string): TableSortDirection | undefined =>
    currentSort === `${key}_asc` ? "asc" : currentSort === `${key}_desc` ? "desc" : undefined;
  const changeStatus = (next: string) => update({
    status: next,
    resolution: next === "SETTLED" ? resolution : "",
    // Settlements have no borrowed or due columns to sort by.
    ...(next === "SETTLED" && /^(borrowed|due)_/.test(currentSort) && { sort: "" }),
  });

  const settle = async (
    record: BorrowingRecord,
    mode: "settle" | "return_and_settle" | "return_only",
    { resolution = "PAID", remarks, condition }: { resolution?: FineResolution; remarks?: string; condition?: BookConditionInput },
  ) => {
    setSettlingId(record.id);
    try {
      const res = await settleBorrowingFine({
        recordId: record.id,
        mode,
        ...(mode !== "settle" && condition && { condition }),
        ...(mode !== "return_only" && { resolution, ...(remarks?.trim() && { remarks: remarks.trim() }) }),
      });
      if (!res.success) {
        toast.error(res.error || "Failed to process overdue action");
        return;
      }
      const outcome = resolution === "CONDONED" ? "condoned" : "paid";
      toast.success(
        mode === "return_only"
          ? "Book returned (penalty marked receivable)"
          : mode === "return_and_settle"
            ? `Book returned and penalty marked as ${outcome}`
            : `Penalty marked as ${outcome}`
      );
      setSettling(null);
      startRefresh(() => router.refresh());
    } finally {
      setSettlingId(null);
    }
  };

  const exportExcel = async () => {
    setIsExporting(true);
    try {
      const count = await exportHistoryToExcel(
        { status: statusFilter, resolution, search: searchQuery, scope: "personal" }, report.sheet, report.fileName,
      );
      if (count) toast.success(`Exported ${count} record(s) to Excel.`);
      else toast.info("No records match the current filters.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Export failed");
    } finally {
      setIsExporting(false);
    }
  };

  const columns = historyColumns({
    isPrivileged,
    isSettlementsTab,
    hidePenalty: status === "ACTIVE",
    settlingId,
    sortDirection,
    toggleSort: (key) => changeSort(`${key}_${sortDirection(key) === "asc" ? "desc" : "asc"}`),
    onOpenBook: (record, trigger) => { setDetailTrigger(trigger); setSelectedBook(record.books); },
    onOpenBorrower: (record, trigger) => { setDetailTrigger(trigger); setSelectedBorrower(record.profiles); },
    onSettle: setSettling,
  });

  const controls = (
    <div className={cn("flex w-full flex-col print:hidden", canExport ? "gap-2" : "gap-2.5 sm:gap-3")}>
      <div className="app-toolbar-row">
        <div className="app-toolbar-search flex items-center gap-2 max-lg:basis-full">
          <form
            onSubmit={(event) => { event.preventDefault(); update({ q: search.flush() }); }}
            className="relative min-w-0 flex-1"
          >
            <ToolbarSearchField
              label="Search borrowing history"
              placeholder="Search timeline, borrower, book, barcode..."
              value={search.text}
              onChange={search.type}
              onClear={() => update({ q: search.clear() })}
            />
          </form>
          {canExport && (
            <OverflowActionsMenu
              label="History report actions"
              className="lg:hidden"
              actions={[
                { id: "export-history", label: isExporting ? "Exporting..." : "Export (.xlsx)", icon: Download, disabled: isExporting, onSelect: () => void exportExcel() },
                { id: "print-history", label: "Print", icon: Printer, onSelect: () => window.print() },
              ]}
            />
          )}
        </div>
        <select
          aria-label="Borrowing status"
          value={chosenStatus}
          onChange={(event) => changeStatus(event.currentTarget.value)}
          className="app-toolbar-control min-w-28 flex-1 border border-border bg-background pl-3 pr-7 lg:hidden"
        >
          {STATUS_TABS.map((tab) => <option key={tab.key} value={tab.key}>{tab.key === "all" ? "All statuses" : tab.label}</option>)}
        </select>
        <TableSortSelect
          value={sortOptions.some((option) => option.value === currentSort) ? currentSort : defaultSort}
          onChange={changeSort}
          options={sortOptions}
          className="md:hidden"
        />
        <FilterTabs label="Borrowing status" options={STATUS_TABS} value={chosenStatus} onChange={changeStatus} className="hidden lg:flex" />
      </div>

      {(isSettlementsTab || canExport) && (
        <div className={cn("flex flex-wrap items-center gap-3", !isSettlementsTab && "hidden lg:flex")}>
          {isSettlementsTab && (
            <FilterTabs
              label="Filter settlements by resolution"
              options={RESOLUTION_FILTERS}
              value={chosenResolution}
              onChange={(next) => update({ resolution: next })}
              className="flex-wrap"
            />
          )}
          {canExport && (
            <div className="ml-auto hidden flex-wrap items-center gap-2 lg:flex">
              <Button type="button" variant="outline" size="sm" disabled={isExporting} onClick={exportExcel} className="app-toolbar-control gap-1.5">
                {isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                Export (.xlsx)
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => window.print()} className="app-toolbar-control gap-1.5">
                <Printer className="h-3.5 w-3.5" />
                Print
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const hasFilters = Boolean(searchQuery) || status !== "all";
  const mustReturn = Boolean(settling && !settling.returned_at);
  const penalty = settling && <span className="font-bold text-destructive tabular-nums">₱{fineOf(settling).toFixed(2)}</span>;
  const settlingTitle = <span className="font-semibold text-foreground">{settling?.books?.title || "This book"}</span>;

  return (
    <>
      <div className="hidden print:block mb-4 border-b pb-2">
        <h1 className="text-lg font-bold">Lumina LMS — {report.title}</h1>
        <p className="text-xs text-muted-foreground">
          Filter: {statusFilter}
          {isSettlementsTab && resolution !== "all" ? ` · Resolution: ${resolution}` : ""}
          {searchQuery ? ` · Search: "${searchQuery}"` : ""}
        </p>
      </div>

      <AdminTableShell
        controls={controls}
        pagination={totalCount > 0 && (
          <div className="print:hidden">
            <CompactPagination
              page={page}
              totalItems={totalCount}
              pageSize={10}
              onPageChange={(next) => update({ page: next })}
              variant="ghost"
              itemLabel="records"
            />
          </div>
        )}
        className={cn("max-w-none animate-in fade-in-50 duration-300 transition-opacity", isPending && "opacity-80")}
      >
        <LuminaTable
          data={records}
          columns={columns}
          noBorder
          className={canExport ? "record-table-head" : undefined}
          layoutClasses={{ compact: "xl:hidden", table: "hidden table-fixed xl:table" }}
          onRowClick={isPrivileged && records.some(isReceivable) ? (record) => { if (isReceivable(record)) setSettling(record); } : undefined}
          emptyState={{
            title: hasFilters ? "No matches found" : "Timeline empty",
            description: hasFilters
              ? "Try searching for a book title, borrower name, date (e.g. 'Oct' or '2026'), or barcode."
              : isPrivileged
                ? "No borrowing records exist in the system yet."
                : "Your borrowing history will appear here.",
            icon: BookOpen,
            action: { label: "Clear All Filters", onClick: () => update({ q: search.clear(), status: "", resolution: "" }) },
          }}
        />
      </AdminTableShell>

      <FineSettlementDialog
        allowCondone={isManager}
        open={Boolean(settling)}
        onOpenChange={(open) => { if (!open) setSettling(null); }}
        title={mustReturn ? "Return & Penalty Settlement" : "Penalty Settlement"}
        description={settling && (mustReturn
          ? <>{settlingTitle} is still borrowed with an accruing penalty of {penalty}. Return the copy first, then mark it as Paid or Condoned, or return unpaid (Receivable).</>
          : <>Resolve the overdue penalty of {penalty} for {settlingTitle}.</>
        )}
        fineAmount={settling ? fineOf(settling) : 0}
        isSubmitting={Boolean(settling && settlingId === settling.id)}
        allowReturnOnly={mustReturn}
        requireCondition={mustReturn}
        borrowCondition={settling && describeBookCondition(settling.borrow_condition, settling.borrow_condition_remarks)}
        onReturnOnly={(condition) => { if (settling) void settle(settling, "return_only", { condition }); }}
        onResolve={(resolution, remarks, condition) => {
          if (settling) void settle(settling, mustReturn ? "return_and_settle" : "settle", { resolution, remarks, condition });
        }}
      />
      {selectedBook && (
        <BookDetailModal
          key={selectedBook.id}
          bookId={selectedBook.id}
          open
          variant="read_only"
          onOpenChange={(open) => { if (!open) setSelectedBook(null); }}
          onCloseAutoFocus={restoreFocus}
        />
      )}
      <BorrowerDetailsModal borrower={selectedBorrower} onClose={() => setSelectedBorrower(null)} canOpenProfile={isManager} onCloseAutoFocus={restoreFocus} />
    </>
  );
}
