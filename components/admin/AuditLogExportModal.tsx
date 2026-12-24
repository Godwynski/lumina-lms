"use client";

import { useState } from "react";
import { ArrowUpDown, Calendar, Download, FileCode, FileSpreadsheet, Layers, Settings } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { libraryDate, quickDateRanges } from "@/lib/date-range";
import { cn } from "@/lib/utils";
import { auditFilterParams, describeAuditFilters, type AuditFilters, type AuditSort } from "./audit-filters";

const FORMATS = [
  { value: "csv", label: "Spreadsheet CSV", description: "Comma-separated", Icon: FileSpreadsheet },
  { value: "json", label: "Developer JSON", description: "Structured JSON", Icon: FileCode },
  { value: "xlsx", label: "Excel XLSX", description: "Excel workbook", Icon: FileSpreadsheet },
] as const;

const COLUMNS = [
  { id: "book_title", label: "Book", description: "Book involved in the record" },
  { id: "book_isbn", label: "ISBN", description: "Book identifier" },
  { id: "copy_barcode", label: "Copy barcode", description: "Physical copy involved" },
  { id: "copy_accession", label: "Accession Number", description: "Library accession number of the copy" },
  { id: "student_name", label: "Student", description: "Student involved, independently of the staff actor" },
  { id: "student_number", label: "Patron ID", description: "School patron identifier" },
  { id: "created_at", label: "Timestamp", description: "Date and time of the event" },
  { id: "full_name", label: "Admin Name", description: "Full name of performing admin" },
  { id: "email", label: "Admin Email", description: "Email of performing admin" },
  { id: "entity_type", label: "Entity Type", description: "Target model (e.g. book, profile)" },
  { id: "entity_id", label: "Entity ID", description: "Unique UUID of target model" },
  { id: "action", label: "Action Type", description: "Action performed (create, update, etc.)" },
  { id: "reason", label: "Reason", description: "Reason entered by the administrator" },
  { id: "old_value", label: "Old Value State", description: "State details before mutation" },
  { id: "new_value", label: "New Value State", description: "State details after mutation" },
  { id: "details", label: "Meta Details", description: "Additional raw JSON metadata" },
];
const ALL_COLUMNS = COLUMNS.map((column) => column.id);

const heading = "flex items-center gap-1.5 text-xs font-semibold text-muted-foreground";
const picked = "border-primary bg-primary/[0.04] text-primary";

/** Mounted only while open, so it always starts from the filters on screen. */
export function AuditLogExportModal({ filters, sort, totalCount, onClose }: {
  filters: AuditFilters;
  sort: AuditSort;
  totalCount?: number;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<(typeof FORMATS)[number]["value"]>("csv");
  const [columns, setColumns] = useState(ALL_COLUMNS);
  const [{ startDate, endDate }, setDates] = useState({ startDate: filters.startDate, endDate: filters.endDate });
  const [exportSort, setExportSort] = useState(sort);
  const today = libraryDate();

  const included = describeAuditFilters({ ...filters, startDate: "", endDate: "" });
  const hasSubject = Boolean(filters.bookId || filters.studentId || filters.copyId || filters.userId);

  const download = () => {
    const request = new URLSearchParams({
      format,
      sort: exportSort,
      columns: columns.join(","),
      ...auditFilterParams({ ...filters, startDate, endDate }),
    });
    const link = document.createElement("a");
    link.href = `/api/admin/audit-logs/export?${request}`;
    link.target = "_blank";
    link.download = "";
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.success(`Exporting customized ${format.toUpperCase()} logs...`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[88dvh] max-w-xl flex-col overflow-hidden rounded-2xl border border-border/40 bg-background/95 p-0 shadow-2xl backdrop-blur-md md:max-w-2xl [@media(max-height:31.25rem)]:block [@media(max-height:31.25rem)]:overflow-y-auto">
        <div className="shrink-0 border-b border-border/20 bg-muted/15 p-5 pb-4 sm:p-6">
          <DialogTitle className="flex items-center gap-2 text-lg font-black tracking-tight text-foreground">
            <Layers className="size-5 text-primary" aria-hidden="true" />
            Export Audit Logs
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            Configure format, date range, sort order, and columns to download audit logs.
          </DialogDescription>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6 [@media(max-height:31.25rem)]:overflow-visible">
          <div role="group" aria-labelledby="export-format-heading" className="space-y-2">
            <span id="export-format-heading" className={heading}>File Output Format</span>
            <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-3">
              {FORMATS.map(({ value, label, description, Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={format === value}
                  onClick={() => setFormat(value)}
                  className={cn("flex h-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors", format === value ? picked : "border-border/30 bg-muted/10 text-muted-foreground hover:bg-muted/20")}
                >
                  <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 text-xs">
                    <span className="block font-bold">{label}</span>
                    <span className="mt-0.5 block text-muted-foreground">{description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-border/20 bg-muted/10 p-4 md:grid-cols-12">
            <div className="min-w-0 space-y-2.5 md:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={heading}>
                  <Calendar className="size-3.5" aria-hidden="true" />
                  Date Range (Manila time)
                </span>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick export date ranges">
                  {[{ label: "All time", startDate: "", endDate: "" }, ...quickDateRanges()].map(({ label, ...range }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setDates(range)}
                      className="rounded-lg border border-border/40 bg-background/70 px-2 py-1 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground touch:min-h-11"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="date-pair">
                <label className="min-w-0 space-y-1 text-[0.6875rem] text-muted-foreground">
                  From
                  <Input
                    id="export-start-date"
                    type="date"
                    value={startDate}
                    max={endDate || today}
                    onChange={({ target: { value } }) => setDates({ startDate: value, endDate: value && endDate && value > endDate ? value : endDate })}
                    className="min-w-0 px-2 text-xs h-9"
                  />
                </label>
                <label className="min-w-0 space-y-1 text-[0.6875rem] text-muted-foreground">
                  To
                  <Input
                    id="export-end-date"
                    type="date"
                    value={endDate}
                    min={startDate || undefined}
                    max={today}
                    onChange={({ target: { value } }) => setDates({ startDate: value && startDate && value < startDate ? value : startDate, endDate: value })}
                    className="min-w-0 px-2 text-xs h-9"
                  />
                </label>
              </div>
            </div>

            <div role="group" aria-labelledby="export-sort-heading" className="min-w-0 space-y-2.5 md:col-span-4">
              <span id="export-sort-heading" className={heading}>
                <ArrowUpDown className="size-3.5" aria-hidden="true" />
                Sort Order
              </span>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(5rem,1fr))] gap-2 md:grid-cols-1">
                {(["newest", "oldest"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={exportSort === value}
                    onClick={() => setExportSort(value)}
                    className={cn("min-h-9 rounded-xl border px-3 text-left text-xs font-semibold transition-colors touch:min-h-11", exportSort === value ? picked : "border-border/30 bg-background/70 text-muted-foreground hover:bg-muted/25 hover:text-foreground")}
                  >
                    {value === "newest" ? "Newest first" : "Oldest first"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div role="group" aria-labelledby="export-columns-heading" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <span id="export-columns-heading" className={heading}>
                <Settings className="size-3.5" aria-hidden="true" />
                Customize Columns ({columns.length} / {COLUMNS.length})
              </span>
              <div className="flex items-center gap-3 text-xs font-semibold">
                <button type="button" onClick={() => setColumns(ALL_COLUMNS)} className="text-primary hover:underline touch:min-h-11">Select All</button>
                <button type="button" onClick={() => setColumns([])} className="text-muted-foreground hover:text-foreground hover:underline touch:min-h-11 touch:min-w-11">Clear</button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-border/20 bg-muted/10 p-4 sm:grid-cols-2">
              {COLUMNS.map(({ id, label, description }) => (
                // A wrapping label names the checkbox and makes the whole row toggle it natively.
                <label key={id} className="flex cursor-pointer select-none items-start gap-2.5 rounded-xl p-2 text-muted-foreground transition-colors hover:bg-muted/25 has-[:checked]:bg-muted/15 has-[:checked]:text-foreground">
                  <input
                    type="checkbox"
                    checked={columns.includes(id)}
                    onChange={({ target: { checked } }) => setColumns(ALL_COLUMNS.filter((column) => column === id ? checked : columns.includes(column)))}
                    className="mt-0.5 size-3.5 cursor-pointer rounded border-border/20 accent-primary"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold">{label}</span>
                    <span className="block text-[0.6875rem] leading-tight text-muted-foreground">{description}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl border border-border/5 bg-muted/15 p-3.5 text-[0.6875rem] text-muted-foreground">
            <span className="font-bold uppercase tracking-wider">Active Filters:</span>
            {included.map(({ key, name, value }) => <span key={key}>{name}: {key === "query" ? `"${value}"` : value}</span>)}
            {(startDate || endDate) && <span>{startDate || "..."} to {endDate || "..."}</span>}
            {hasSubject && <span>Selected book, student, copy, and staff filters are included.</span>}
            {!included.length && !hasSubject && !startDate && !endDate && <span className="italic">No active filters (downloading entire logs history)</span>}
          </div>
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-border/10 bg-muted/10 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <p className="text-xs text-muted-foreground">
            {startDate !== filters.startDate || endDate !== filters.endDate
              ? "Custom date range selected"
              : totalCount !== undefined && `${totalCount.toLocaleString()} matching records`}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-3 max-sm:[&>*]:flex-auto">
            <Button variant="outline" onClick={onClose} className="rounded-xl border border-border/20 text-xs">Cancel</Button>
            <Button onClick={download} disabled={!columns.length} className="h-auto min-h-9 whitespace-normal rounded-xl text-xs font-bold">
              <Download className="mr-2 size-3.5" aria-hidden="true" />
              Download Backup File
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
