import { Fragment } from "react";
import { Calendar, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { BookCover } from "@/components/common/BookCover";
import type { LuminaColumn } from "@/components/common/LuminaTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { TableSortDirection } from "@/components/common/TableSort";
import { Button } from "@/components/ui/button";
import type { BorrowingRecord, FineResolution } from "@/lib/actions/history";
import { describeBookCondition } from "@/lib/book-condition";
import { cn, formatDisplayDate } from "@/lib/utils";

export const isOverdue = (record: BorrowingRecord) => {
  const status = record.status?.toUpperCase();
  return status === "OVERDUE" || (status === "ACTIVE" && new Date(record.due_date) < new Date());
};

function ResolutionBadge({ resolution }: { resolution?: FineResolution | null }) {
  const isCondoned = resolution === "CONDONED";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        isCondoned
          ? "border-amber-200 bg-amber-50 text-amber-800"
          : "border-emerald-200 bg-emerald-50 text-emerald-700"
      )}
    >
      {isCondoned ? "Condoned" : "Paid"}
    </span>
  );
}

/** Book condition checked at the desk (REQ008), shown with each borrow when it was recorded. */
function BookConditionLines({ record }: { record: BorrowingRecord }) {
  const atBorrow = describeBookCondition(record.borrow_condition, record.borrow_condition_remarks);
  const atReturn = describeBookCondition(record.return_condition, record.return_condition_remarks);
  if (!atBorrow && !atReturn) return null;
  return (
    <div className="flex flex-col gap-0.5 text-xs text-muted-foreground" data-testid="book-condition">
      {atBorrow && (
        <span className="line-clamp-4" title={atBorrow}>
          Condition when borrowed: <span className="font-medium text-foreground">{atBorrow}</span>
        </span>
      )}
      {atReturn && (
        <span className="line-clamp-4" title={atReturn}>
          Condition when returned: <span className="font-medium text-foreground">{atReturn}</span>
        </span>
      )}
    </div>
  );
}

/** An ID made from a name ("FAC.ERNESTO.GATDULA") wraps after a dot, not in the middle of a word. */
function PatronId({ id }: { id: string }) {
  return id.split(".").map((part, index) => <Fragment key={index}>{index > 0 && <>.<wbr /></>}{part}</Fragment>);
}

interface HistoryColumnOptions {
  isPrivileged: boolean;
  isSettlementsTab: boolean;
  hidePenalty: boolean;
  settlingId: string | null;
  sortDirection: (key: string) => TableSortDirection | undefined;
  toggleSort: (key: string) => void;
  onOpenBook: (record: BorrowingRecord, trigger: HTMLButtonElement) => void;
  onOpenBorrower: (record: BorrowingRecord, trigger: HTMLButtonElement) => void;
  onSettle: (record: BorrowingRecord) => void;
}

export function historyColumns({
  isPrivileged, isSettlementsTab, hidePenalty, settlingId, sortDirection, toggleSort, onOpenBook, onOpenBorrower, onSettle,
}: HistoryColumnOptions): LuminaColumn<BorrowingRecord>[] {
  return [
    ...(isPrivileged
      ? [
          {
            header: "Borrower",
            headerClassName: "w-[15%]",
            className: "break-words",
            sort: { direction: sortDirection("patron"), onToggle: () => toggleSort("patron") },
            accessor: (record: BorrowingRecord) => (
              <div className="flex flex-col">
                {record.profiles ? <button type="button"
                  aria-label={`View borrower: ${record.profiles.full_name || "Unknown User"}`}
                  className="tap-area w-fit max-w-full break-words text-left text-xs font-bold text-foreground hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={(event) => { event.stopPropagation(); onOpenBorrower(record, event.currentTarget); }}>
                  {record.profiles.full_name || "Unknown User"}
                </button> : <span className="text-xs font-bold">Unknown User</span>}
                <span className="text-xs text-muted-foreground">
                  <PatronId id={record.profiles?.student_id || record.profiles?.email?.split("@")[0] || "No ID"} />
                </span>
              </div>
            ),
          },
        ]
      : []),
    {
      header: "Resource",
      sort: { direction: sortDirection("title"), onToggle: () => toggleSort("title") },
      accessor: (record) => (
        <button type="button" disabled={!record.books?.id}
          aria-label={`View book details: ${record.books?.title || "Unknown Title"}`}
          onClick={(event) => { event.stopPropagation(); onOpenBook(record, event.currentTarget); }}
          className="group flex max-w-full items-center gap-3 rounded-md text-left hover:underline focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:no-underline">
          <div className="relative h-10 w-8 shrink-0 overflow-hidden rounded-lg border border-border bg-primary/5">
            <BookCover src={record.books?.cover_url} sizes="32px" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="line-clamp-2 break-words text-sm font-semibold text-foreground">
                {record.books?.title || "Unknown Title"}
              </p>
              {record.status?.toUpperCase() === 'RETURNED' && (
                <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
              )}
            </div>
            <p className="line-clamp-2 break-words text-xs text-muted-foreground">
              {record.books?.author || "Internal Entity"}
            </p>
          </div>
        </button>
      ),
      mobileMain: true,
    },
    ...(isSettlementsTab
      ? [
          {
            header: "Fine Amount", headerClassName: "w-[11%]",
            accessor: (record: BorrowingRecord) => (
              <span className="text-xs font-semibold text-foreground tabular-nums">
                ₱{Number(record.fine_amount ?? 0).toFixed(2)}
              </span>
            ),
          },
          {
            header: "Resolution", headerClassName: "w-[11%]",
            accessor: (record: BorrowingRecord) => (
              <ResolutionBadge resolution={record.fine_resolution} />
            ),
          },
          {
            header: "Remarks", headerClassName: "w-[20%]",
            accessor: (record: BorrowingRecord) => (
              <span
                className="line-clamp-4 max-w-[240px] break-words text-xs text-muted-foreground"
                title={record.fine_remarks || undefined}
              >
                {record.fine_remarks || "—"}
              </span>
            ),
          },
          {
            header: "Settled Date", headerClassName: "w-[13%]",
            accessor: (record: BorrowingRecord) => (
              <span className="text-xs font-medium text-foreground">
                {record.fine_settled_at ? formatDisplayDate(record.fine_settled_at) : "—"}
              </span>
            ),
          },
        ]
      : [
          {
            header: "Borrowed",
            headerClassName: "w-[13%]",
            sort: { direction: sortDirection("borrowed"), onToggle: () => toggleSort("borrowed") },
            accessor: (record: BorrowingRecord) => (
              <div className="flex items-center gap-2">
                <Calendar size={14} className="text-muted-foreground shrink-0" />
                <span className="min-w-0 text-xs font-medium text-foreground">{formatDisplayDate(record.borrowed_at)}</span>
              </div>
            ),
          },
          {
            header: "Timeline",
            headerClassName: "w-[20%]",
            sort: { direction: sortDirection("due"), onToggle: () => toggleSort("due") },
            accessor: (record: BorrowingRecord) => {
              const overdue = isOverdue(record);
              return (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Clock size={14} className={cn("text-muted-foreground shrink-0", overdue && "text-destructive")} />
                    <span className={cn("min-w-0 text-xs font-medium", overdue ? "text-destructive font-semibold" : "text-foreground")}>
                      Due {formatDisplayDate(record.due_date)}
                    </span>
                  </div>
                  {record.returned_at && (
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 size={12} strokeWidth={2.5} />
                      Returned {formatDisplayDate(record.returned_at)}
                    </div>
                  )}
                  <BookConditionLines record={record} />
                </div>
              );
            },
          },
          {
            header: "Status",
            headerClassName: "w-[11%]",
            accessor: (record: BorrowingRecord) => {
              const overdue = isOverdue(record);
              return <StatusBadge borrow status={overdue ? "OVERDUE" : record.status} />;
            },
          },
          ...(hidePenalty
            ? []
            : [
                {
                  header: "Penalty",
                  headerClassName: "w-[16%]",
                  accessor: (record: BorrowingRecord) => {
                    const fine = Number(record.fine_amount ?? 0);
                    if (fine <= 0) {
                      return <span className="text-xs text-muted-foreground">—</span>;
                    }
                    if (record.fine_settled_at) {
                      return (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-foreground tabular-nums">
                            ₱{fine.toFixed(2)}
                          </span>
                          <ResolutionBadge resolution={record.fine_resolution} />
                        </div>
                      );
                    }
                    const isUnreturned = !record.returned_at;
                    return (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-destructive tabular-nums">
                          ₱{fine.toFixed(2)}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
                            isUnreturned
                              ? "border-amber-200 bg-amber-50 text-amber-800"
                              : "border-red-200 bg-red-50 text-red-700"
                          )}
                        >
                          Receivable
                        </span>
                        {isPrivileged && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={settlingId === record.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSettle(record);
                            }}
                            className="h-8 rounded-lg px-3 sm:px-2.5 text-xs font-semibold whitespace-nowrap print:hidden"
                          >
                            {settlingId === record.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : isUnreturned ? (
                              "Return / Settle"
                            ) : (
                              "Settle"
                            )}
                          </Button>
                        )}
                      </div>
                    );
                  },
                },
              ]),
        ]),
  ];
}
