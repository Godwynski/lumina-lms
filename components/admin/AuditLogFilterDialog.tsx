"use client";

import { useState } from "react";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { libraryDate, quickDateRanges } from "@/lib/date-range";
import { ACTION_OPTIONS, ENTITY_GROUPS, type AuditFilters } from "./audit-filters";
import { AuditSubjectFilter } from "./AuditSubjectFilter";

function OptionSelect({ id, label, anyLabel, value, groups, onChange }: {
  id: string;
  label: string;
  anyLabel: string;
  value: string;
  groups: { name?: string; items: { value: string; label: string; description?: string }[] }[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label id={id} className="text-xs text-muted-foreground">{label}</label>
      <Select value={value || "all"} onValueChange={(next) => onChange(next === "all" ? "" : next)}>
        <SelectTrigger aria-labelledby={id} className="h-11 w-full rounded-2xl border border-border/30 bg-muted/10 text-xs font-medium focus:ring-4 focus:ring-primary/5">
          <div className="flex items-center gap-2 truncate">
            <Filter className="size-3.5 shrink-0 text-muted-foreground/50" aria-hidden="true" />
            <SelectValue />
          </div>
        </SelectTrigger>
        <SelectContent className="max-h-[300px] rounded-2xl border-border/40">
          <SelectItem value="all" className="px-3 py-2.5 text-xs font-semibold">{anyLabel}</SelectItem>
          {groups.map((group) => (
            <SelectGroup key={group.name ?? label}>
              {group.name && <SelectLabel className="px-3 py-1.5 text-[0.6875rem] font-bold uppercase tracking-wider text-muted-foreground">{group.name}</SelectLabel>}
              {group.items.map((item) => (
                <SelectItem key={item.value} value={item.value} className="cursor-pointer px-3 py-2 transition-colors hover:bg-muted/50">
                  <div className="flex flex-col text-left">
                    <span className="text-xs font-semibold text-foreground">{item.label}</span>
                    <span className="truncate text-[0.6875rem] text-muted-foreground">{item.description}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function AuditLogFilterDialog({ open, onOpenChange, filters, onChange, onClear, status }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: AuditFilters;
  onChange: (changes: Partial<AuditFilters>) => void;
  /** Missing when there is nothing to clear. */
  onClear?: () => void;
  status: string;
}) {
  const { startDate, endDate, bookId, studentId, copyId, userId } = filters;
  const today = libraryDate();
  const [dateProblem, setDateProblem] = useState("");

  const changeDate = (key: "startDate" | "endDate", value: string) => {
    const next = { startDate, endDate, [key]: value };
    if (next.startDate && next.endDate && next.startDate > next.endDate) {
      setDateProblem(key === "startDate" ? "Start date cannot be after end date" : "End date cannot be before start date");
      return;
    }
    setDateProblem("");
    onChange({ [key]: value });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(85dvh,760px)] flex-col gap-0 overflow-hidden rounded-2xl border-border/40 p-0 sm:max-w-2xl [@media(max-height:31.25rem)]:block [@media(max-height:31.25rem)]:overflow-y-auto">
        <DialogHeader className="shrink-0 border-b border-border/30 px-5 py-5 pr-12 sm:px-6">
          <DialogTitle className="text-lg font-semibold">Advanced Audit Filters</DialogTitle>
          <DialogDescription className="text-sm">Combine filters to find a precise history. Results update automatically.</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 [@media(max-height:31.25rem)]:overflow-visible">
          <section className="space-y-3" aria-labelledby="audit-subject-heading">
            <h3 id="audit-subject-heading" className="text-sm font-semibold">Book and student</h3>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <AuditSubjectFilter kind="book" label="Book" value={bookId} onChange={(option) => onChange({ bookId: option?.id ?? "", copyId: "" })} />
              <AuditSubjectFilter kind="student" label="Student" value={studentId} onChange={(option) => onChange({ studentId: option?.id ?? "" })} />
            </div>
            {bookId && <AuditSubjectFilter kind="copy" label="Copy" value={copyId} bookId={bookId} onChange={(option) => onChange({ copyId: option?.id ?? "" })} />}
            <p className="text-xs text-muted-foreground">Student means the person involved in the record, including transactions processed by staff. Book history includes all copies unless you select one.</p>
          </section>

          <section className="space-y-3" aria-labelledby="audit-activity-heading">
            <h3 id="audit-activity-heading" className="text-sm font-semibold">Activity</h3>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              <OptionSelect id="audit-action-type-label" label="Action" anyLabel="All Actions" value={filters.actionType} groups={[{ items: ACTION_OPTIONS }]} onChange={(actionType) => onChange({ actionType })} />
              <OptionSelect id="audit-entity-type-label" label="Entity type" anyLabel="All Entities" value={filters.entityType} groups={ENTITY_GROUPS} onChange={(entityType) => onChange({ entityType })} />
            </div>
            <AuditSubjectFilter kind="actor" label="Performed by" value={userId} onChange={(option) => onChange({ userId: option?.id ?? "" })} />
            <p className="text-xs text-muted-foreground">Optionally limit records to the staff member who processed them.</p>
          </section>

          <section className="space-y-3" aria-labelledby="audit-date-heading">
            <h3 id="audit-date-heading" className="text-sm font-semibold">Date range <span className="font-normal text-muted-foreground">· Manila time</span></h3>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Quick date ranges">
              {quickDateRanges().map(({ label, ...range }) => (
                <Button key={label} type="button" variant="outline" size="sm" onClick={() => { setDateProblem(""); onChange(range); }}>{label}</Button>
              ))}
            </div>
            {/* Above the boxes: below them it would sit under the bottom edge of the pop-up. */}
            {dateProblem && <p role="alert" className="text-xs font-medium text-destructive">{dateProblem}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="audit-start-date" className="text-xs text-muted-foreground">From</label>
                <Input id="audit-start-date" type="date" value={startDate} max={endDate || today} onChange={(event) => changeDate("startDate", event.target.value)} className="min-w-0" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <label htmlFor="audit-end-date" className="text-xs text-muted-foreground">To</label>
                <Input id="audit-end-date" type="date" value={endDate} min={startDate || undefined} max={today} onChange={(event) => changeDate("endDate", event.target.value)} className="min-w-0" />
              </div>
            </div>
          </section>
          {(bookId || studentId) && <p className="text-xs text-muted-foreground">Older entries without identifiable book or student references may be missing from this filtered history.</p>}
        </div>

        <DialogFooter className="shrink-0 flex-row flex-wrap items-center justify-between border-t border-border/30 bg-muted/10 px-5 py-4 sm:justify-between sm:px-6">
          <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={onClear} disabled={!onClear}>Clear all</Button>
          <div className="flex min-w-0 flex-1 basis-32 items-center justify-end gap-3">
            <span role="status" className="min-w-0 text-right text-xs text-muted-foreground">{status}</span>
            <Button type="button" size="sm" className="shrink-0" onClick={() => onOpenChange(false)}>Done</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
