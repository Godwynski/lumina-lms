"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PatronId } from "@/components/common/PatronId";
import { SortableTableHeader } from "@/components/common/TableSort";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toBorrowAuditReason } from "@/lib/circulation-wording";
import { cn } from "@/lib/utils";
import type { AuditSort } from "./audit-filters";

type Values = Record<string, unknown>;

export interface AuditLog {
  id: string;
  admin_id: string;
  entity_type: string;
  action: string;
  reason: string | null;
  details: Values | string | null;
  old_value: Values | null;
  new_value: Values | null;
  created_at: string;
  subject_book_id?: string | null;
  subject_student_id?: string | null;
  book_title?: string | null;
  student_name?: string | null;
  student_number?: string | null;
  copy_barcode?: string | null;
  copy_accession?: string | null;
  profiles: { full_name: string | null; email: string | null } | null;
}

// Always library time (Asia/Manila), whatever the viewer's browser zone is: "2026-11-14 08:00:00".
const timestampFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Manila", dateStyle: "short", timeStyle: "medium" });

// Stored action names stay as they are; these show the paper's wording.
const ACTION_LABELS: Record<string, string> = { checkout: "borrow", annual_reset: "semestral reset" };
const ACTION_TONES: Record<string, string> = { create: "status-success", archive: "status-warning", delete: "status-danger" };

const FIELD_LABELS: Record<string, string> = {
  dewey_decimal: "call number",
  published_year: "publication year",
  copyright_text: "copyright",
  location: "shelf",
  accessionFrom: "first accession number",
  accessionTo: "last accession number",
};
const INTERNAL_FIELDS = ["id", "created_at", "updated_at", "deleted_at", "metadata"];

const words = (name: string) => name.replaceAll("_", " ");
const fieldLabel = (name: string) =>
  FIELD_LABELS[name] ?? words(name).replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`);
const shownFields = (values: Values) => Object.entries(values).filter(([name]) => !INTERNAL_FIELDS.includes(name));

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.length ? `${value.length} items` : "Empty";
  if (typeof value !== "object") return String(value);

  const object = value as Values;
  const name = object.full_name || object.name || object.title || object.label || object.email || object.display_name;
  if (typeof name === "string") return name;
  const fields = shownFields(object);
  if (!fields.length) return "Object Data";
  const summary = fields.slice(0, 2).map(([key, item]) =>
    `${fieldLabel(key)}: ${Array.isArray(item) ? "List" : typeof item === "object" ? "Data" : String(item)}`);
  return summary.join(", ") + (fields.length > 2 ? "..." : "");
}

/** Older entries saved their details as JSON text. */
function readDetails(details: AuditLog["details"]): Values {
  if (typeof details !== "string") return details ?? {};
  try {
    const parsed: unknown = JSON.parse(details);
    return parsed && typeof parsed === "object" ? parsed as Values : {};
  } catch {
    return {};
  }
}

function describeEntry(log: AuditLog) {
  const { added, removed, ...details } = readDetails(log.details);
  const entry = {
    added: Array.isArray(added) ? added : [],
    removed: Array.isArray(removed) ? removed : [],
    details: shownFields(details),
  };
  return {
    ...entry,
    time: log.created_at ? timestampFormat.format(new Date(log.created_at)) : "N/A",
    actor: log.profiles?.full_name || log.profiles?.email || "System",
    action: (ACTION_LABELS[log.action] ?? words(log.action)).replace(/^./, (letter) => letter.toUpperCase()),
    tone: ACTION_TONES[log.action] ?? "bg-primary/10 text-primary",
    reason: toBorrowAuditReason(log.reason),
    hasDetails: Boolean(entry.added.length || entry.removed.length || entry.details.length || log.old_value || log.new_value),
  };
}
type Entry = ReturnType<typeof describeEntry>;

function Field({ name, value }: { name: string; value: unknown }) {
  return (
    <div className="flex gap-2">
      <span className="shrink-0 font-semibold text-muted-foreground xl:w-24">{fieldLabel(name)}:</span>
      <span className="min-w-0 break-words font-mono"><PatronId id={formatValue(value)} /></span>
    </div>
  );
}

function ChangedItems({ title, items, className, itemClassName }: { title: string; items: unknown[]; className: string; itemClassName?: string }) {
  if (!items.length) return null;
  return (
    <div className="space-y-2">
      <span className={cn("flex items-center gap-2 text-2xs font-semibold uppercase tracking-wider", className)}>
        <span className="size-1.5 rounded-full bg-current" />
        {title}
      </span>
      <div className="grid gap-2">
        {items.map((item, index) => (
          <div key={index} className={cn("flex flex-col gap-1 rounded-lg border border-border/20 bg-background/80 p-2.5", itemClassName)}>
            {item && typeof item === "object"
              ? Object.entries(item).map(([name, value]) => <Field key={name} name={name} value={value} />)
              : <span className="font-mono">{formatValue(item)}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function ValueChanges({ oldValue, newValue }: { oldValue: Values | null; newValue: Values | null }) {
  // Created or deleted: every field of the one state there is.
  if (!oldValue || !newValue) {
    return (
      <div className={cn("grid grid-cols-1 gap-x-6 gap-y-2 rounded-2xl border p-4 sm:grid-cols-2", newValue ? "border-primary/10 bg-primary/[0.03]" : "border-border/5 bg-muted/20")}>
        {shownFields(newValue ?? oldValue ?? {}).map(([name, value]) => (
          <div key={name} className={cn("flex min-w-0 flex-col gap-1", !newValue && "line-through decoration-muted-foreground/30")}>
            <span className="text-[0.6875rem] font-black uppercase tracking-widest text-muted-foreground">{fieldLabel(name)}</span>
            <span className={cn("break-words", newValue ? "font-bold text-primary" : "font-medium text-muted-foreground")}>{formatValue(value)}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-1 overflow-x-auto rounded-lg border border-border/10 bg-muted/10 p-3">
      {shownFields({ ...oldValue, ...newValue })
        .filter(([name]) => JSON.stringify(oldValue[name]) !== JSON.stringify(newValue[name]))
        .map(([name]) => (
          <div key={name} className="flex flex-col gap-2 border-b border-border/5 py-1 font-mono text-[0.6875rem] last:border-0 sm:flex-row sm:items-center">
            <span className="w-32 shrink-0 break-words font-bold text-muted-foreground">{fieldLabel(name)}</span>
            <div className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
              <span className="min-w-0 max-w-[200px] break-words text-muted-foreground line-through"><PatronId id={formatValue(oldValue[name])} /></span>
              <ChevronRight className="size-3 shrink-0 rotate-90 text-muted-foreground/30 sm:rotate-0" aria-hidden="true" />
              <span className="min-w-0 max-w-full break-words rounded border border-primary/5 bg-primary/10 px-1.5 py-0.5 font-bold text-primary shadow-sm"><PatronId id={formatValue(newValue[name])} /></span>
            </div>
          </div>
        ))}
    </div>
  );
}

function EntryDetails({ log, entry }: { log: AuditLog; entry: Entry }) {
  return (
    <div className="space-y-4 rounded-r-xl border-l-2 border-l-primary bg-muted/20 p-3 text-xs xl:mx-3 xl:my-2 xl:p-4">
      <ChangedItems title="Added Elements" items={entry.added} className="text-emerald-700" />
      <ChangedItems title="Removed Elements" items={entry.removed} className="text-rose-700" itemClassName="line-through decoration-rose-500/40" />
      {entry.details.map(([name, value]) => <Field key={name} name={name} value={value} />)}
      {(log.old_value || log.new_value) && (
        <div>
          <span className="mb-2 block text-2xs font-semibold uppercase tracking-wider text-primary">Value Changes</span>
          <ValueChanges oldValue={log.old_value} newValue={log.new_value} />
        </div>
      )}
    </div>
  );
}

function EntrySubject({ log, onOpenBook }: { log: AuditLog; onOpenBook: (bookId: string) => void }) {
  const student = [log.student_name || "View student", log.student_number].filter(Boolean).join(" · ");
  const link = "tap-area block w-fit text-left text-primary hover:underline";
  return (
    <div className="space-y-3 break-words text-xs text-muted-foreground xl:max-w-52 xl:space-y-2 xl:font-medium">
      {log.subject_book_id
        ? <button type="button" className={cn(link, "font-semibold")} onClick={(event) => { event.stopPropagation(); onOpenBook(log.subject_book_id!); }}>{log.book_title || "View book"}</button>
        : log.book_title && <span className="block text-foreground/90">{log.book_title}</span>}
      {log.subject_student_id
        ? <Link className={link} href={`/users/${log.subject_student_id}`} onClick={(event) => event.stopPropagation()}>{student}</Link>
        : log.student_name && <span className="block">{log.student_name}</span>}
      {log.copy_barcode && <span className="block font-mono">{[log.copy_barcode, log.copy_accession].filter(Boolean).join(" · ")}</span>}
      <span className="block capitalize">{words(log.entity_type)}</span>
    </div>
  );
}

function DetailsButton({ entry, isExpanded, onToggle }: { entry: Entry; isExpanded: boolean; onToggle: () => void }) {
  if (!entry.hasDetails) return <span className="shrink-0 text-xs italic text-muted-foreground">None</span>;
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7 shrink-0 rounded-lg px-2.5 text-xs font-medium touch:h-11 touch:px-3"
      aria-expanded={isExpanded}
      aria-label={`${isExpanded ? "Hide" : "View"} details for ${entry.action} at ${entry.time}`}
      onClick={(event) => { event.stopPropagation(); onToggle(); }}
    >
      {isExpanded ? "Hide" : "View"}
    </Button>
  );
}

const noReason = <span className="italic text-muted-foreground">No reason</span>;

/** The entries of one page: cards up to 1279px wide, a table from there. */
export function AuditLogEntries({ logs, sort, onSortChange, onOpenBook }: {
  logs: AuditLog[];
  sort: AuditSort;
  onSortChange: (sort: AuditSort) => void;
  onOpenBook: (bookId: string) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const rows = logs.map((log) => {
    const entry = describeEntry(log);
    const isExpanded = entry.hasDetails && expandedId === log.id;
    return { log, entry, isExpanded, toggle: () => setExpandedId(isExpanded || !entry.hasDetails ? null : log.id) };
  });

  return (
    <>
      <div role="list" aria-label="Audit entries" className="flex flex-col divide-y divide-border/40 xl:hidden">
        {rows.map(({ log, entry, isExpanded, toggle }) => (
          <div key={log.id} role="listitem" className={cn("space-y-2.5 p-3.5 transition-colors", isExpanded && "bg-muted/10")}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-foreground">{entry.actor}</p>
                <p className="whitespace-nowrap font-mono text-xs text-muted-foreground">{entry.time}</p>
              </div>
              <Badge variant="outline" className={cn("max-w-[165px] shrink-0 overflow-hidden rounded-lg border-transparent px-2 py-0.5 text-xs font-semibold", entry.tone)}>
                <span className="truncate">{entry.action}</span>
              </Badge>
            </div>
            <EntrySubject log={log} onOpenBook={onOpenBook} />
            <div className="flex items-center justify-between gap-2 pt-1">
              <p className="line-clamp-2 min-w-0 flex-1 text-xs text-foreground/80">{entry.reason || noReason}</p>
              <DetailsButton entry={entry} isExpanded={isExpanded} onToggle={toggle} />
            </div>
            {isExpanded && <EntryDetails log={log} entry={entry} />}
          </div>
        ))}
      </div>

      <div className="hidden overflow-x-auto xl:block">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-border/20 bg-muted/30 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              <th scope="col" className="whitespace-nowrap px-4 py-3" aria-sort={sort === "oldest" ? "ascending" : "descending"}>
                <SortableTableHeader direction={sort === "oldest" ? "asc" : "desc"} onToggle={() => onSortChange(sort === "oldest" ? "newest" : "oldest")}>
                  Timestamp (Manila, UTC+8)
                </SortableTableHeader>
              </th>
              {["Performed by", "Action", "Book / student / copy", "Reason"].map((heading) => (
                <th key={heading} scope="col" className="whitespace-nowrap px-4 py-3">{heading}</th>
              ))}
              <th scope="col" className="sticky right-0 z-10 whitespace-nowrap bg-muted px-4 py-3 text-center shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.12)]">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/15">
            {rows.map(({ log, entry, isExpanded, toggle }) => (
              <Fragment key={log.id}>
                <tr className={cn("group text-xs transition-colors hover:bg-muted/40", isExpanded && "bg-muted/20")} onClick={toggle}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-muted-foreground">{entry.time}</td>
                  <td className="px-4 py-3">
                    <span className="line-clamp-2 max-w-[150px] break-words font-semibold text-foreground" title={log.profiles ? entry.actor : log.admin_id}>{entry.actor}</span>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant="outline" className={cn("max-w-[150px] whitespace-normal rounded-lg border-transparent px-2 py-0.5 text-left text-xs font-semibold", entry.tone)}>
                      {entry.action}
                    </Badge>
                  </td>
                  <td className="px-4 py-3"><EntrySubject log={log} onOpenBook={onOpenBook} /></td>
                  <td className="px-4 py-3">
                    <span className="line-clamp-2 block max-w-[200px] break-words font-medium" title={entry.reason || ""}>{entry.reason || noReason}</span>
                  </td>
                  <td className={cn("sticky right-0 bg-card px-4 py-3 text-center shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.12)] group-hover:bg-muted", isExpanded && "bg-muted")}>
                    <DetailsButton entry={entry} isExpanded={isExpanded} onToggle={toggle} />
                  </td>
                </tr>
                {isExpanded && (
                  <tr>
                    <td colSpan={6} className="border-b border-border/10 p-0"><EntryDetails log={log} entry={entry} /></td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
