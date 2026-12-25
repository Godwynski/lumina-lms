import { useId, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { FittingInput } from "@/components/common/FittingInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createReportSection, isOverdueReport, isStockDataset, OVERDUE_BOOK_COLUMNS, REPORT_DATASETS, REPORT_GROUPS, reportRangeError,
  type ReportConfig, type ReportDataset, type ReportSection,
} from "@/lib/report-builder";

export type ReportDates = Pick<ReportConfig, "from" | "to">;

export const summaryClass = "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden";
export const selectClass = "min-h-10 touch:min-h-11 w-full min-w-0 text-ellipsis rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function sectionName(section: ReportSection) {
  if (section.name?.trim()) return section.name.trim();
  if (section.metric === "overdue_students" && section.overdueStudentsOnly) return "Students and totals";
  return (REPORT_DATASETS[section.dataset].metrics as Record<string, string>)[section.metric];
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}{children}</label>;
}

export function Dates({ dates, change }: {
  dates: ReportDates;
  change: (dates: ReportDates) => void;
}) {
  const errorId = useId();
  const error = reportRangeError(dates);
  return <>
    <div className="date-pair">
      <Field label="Start date"><Input type="date" max={dates.to || undefined} className="min-w-0 px-2" value={dates.from} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} onChange={event => change({ ...dates, from: event.target.value })} /></Field>
      <Field label="End date"><Input type="date" min={dates.from || undefined} className="min-w-0 px-2" value={dates.to} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} onChange={event => change({ ...dates, to: event.target.value })} /></Field>
    </div>
    {error && <p id={errorId} role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  </>;
}

function sectionWithMetric(section: ReportSection, metric: ReportSection["metric"]): ReportSection {
  const next = { ...section, metric };
  if (isOverdueReport(next)) {
    const columns = section.columns.filter(column => OVERDUE_BOOK_COLUMNS.some(key => key === column));
    return { ...next, display: "table", filter: "all", columns: columns.length ? columns : ["title"] };
  }
  return { ...next, display: metric === "records" ? "table" : section.display };
}

export function SectionSourceFields({ section, datasets, change }: {
  section: ReportSection;
  datasets: ReportDataset[];
  change: (section: ReportSection) => void;
}) {
  return <>
    <Field label="Data source">
      <select className={selectClass} value={section.dataset} onChange={event => change({
        ...createReportSection(event.target.value as ReportDataset, section.id), name: section.name,
      })}>
        {datasets.map(dataset => <option key={dataset} value={dataset}>{REPORT_DATASETS[dataset].label}</option>)}
      </select>
    </Field>
    <Field label="What to show">
      <select className={selectClass} value={section.metric}
        onChange={event => change(sectionWithMetric(section, event.target.value as ReportSection["metric"]))}>
        {Object.entries(REPORT_DATASETS[section.dataset].metrics).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </Field>
  </>;
}

export function SectionSettings({ section, datasets, dates, change }: {
  section: ReportSection;
  datasets: ReportDataset[];
  dates: ReportDates;
  change: (section: ReportSection) => void;
}) {
  const definition = REPORT_DATASETS[section.dataset];
  const snapshot = isStockDataset(section.dataset);
  const overdue = isOverdueReport(section);
  const detailList = section.metric === "records" || section.metric === "overdue_books";
  const displays = snapshot ? ["bar", "table"] as const : ["line", "bar", "table"] as const;
  const availableColumns = Object.entries(definition.columns).filter(([key]) =>
    !overdue || OVERDUE_BOOK_COLUMNS.some(column => column === key));
  const orderedColumns = [...section.columns, ...availableColumns.map(([key]) => key).filter(key => !section.columns.includes(key))];
  return (
    <div className="grid grid-cols-1 gap-3">
      <Field label="Section name (optional)">
        <Input maxLength={80} placeholder={sectionName({ ...section, name: undefined })} value={section.name ?? ""} onChange={event => change({ ...section, name: event.target.value })} />
      </Field>
      <SectionSourceFields section={section} datasets={datasets} change={change} />
      {!detailList && !overdue && <>
        <Field label="Group by">
          <select className={selectClass} value={section.group} onChange={event => change({ ...section, group: event.target.value as ReportSection["group"] })}>
            {definition.groups.map(group => <option key={group} value={group}>{REPORT_GROUPS[group]}</option>)}
          </select>
        </Field>
        <Field label="Show as">
          <select className={selectClass} value={section.display} onChange={event => change({ ...section, display: event.target.value as ReportSection["display"] })}>
            {displays.map(display => <option key={display} value={display}>{{ line: "Line chart", bar: "Bar chart", table: "Table" }[display]}</option>)}
          </select>
        </Field>
        {section.metric === "visitors" && <p className="text-xs text-muted-foreground">Each visitor is counted once per group.</p>}
      </>}
      {!overdue && <details className="rounded-lg border [&[open]>summary>svg]:rotate-180" data-section-filters
        open={section.dates && reportRangeError(section.dates) ? true : undefined}>
        <summary className={summaryClass}>
          <span>Filters {section.search.trim() || section.filter !== Object.keys(definition.filters)[0] || section.dates ? "· Applied" : ""}</span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </summary>
        <div className="grid grid-cols-1 gap-3 border-t p-3 max-[23.6875rem]:px-2">
          <Field label="Status">
            <select className={selectClass} value={section.filter} onChange={event => change({ ...section, filter: event.target.value })}>
              {Object.entries(definition.filters).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </Field>
          {section.dataset === "borrowing" && section.filter === "OVERDUE" && (
            <p className="text-xs text-muted-foreground">Includes overdue borrows and returned copies with unpaid fines.</p>
          )}
          <Field label="Search records">
            <FittingInput type="search" maxLength={120} placeholder={definition.search} shortPlaceholder="Search records" value={section.search} onChange={event => change({ ...section, search: event.target.value })} />
          </Field>
          {section.search && <Button type="button" variant="ghost" size="sm" className="justify-self-start"
            onClick={() => change({ ...section, search: "" })}>Clear section search</Button>}
          {snapshot ? <p className="text-xs text-muted-foreground">This section shows current stock.</p> : (
            <>
              <label className="flex min-h-10 flex-1 items-center gap-2 text-sm touch:min-h-11">
                <input type="checkbox" className="size-4 accent-primary" checked={!!section.dates} onChange={event => change({ ...section, dates: event.target.checked ? dates : null })} />
                Use different dates
              </label>
              {!section.dates && <p className="text-xs text-muted-foreground">Uses the report dates above.</p>}
              {section.dates && <fieldset className="space-y-2 border-t pt-2">
                <legend className="text-xs font-medium">Section dates</legend>
                <Dates dates={section.dates} change={dates => change({ ...section, dates })} />
              </fieldset>}
            </>
          )}
        </div>
      </details>
      }
      {detailList && (
        <details className="rounded-lg border [&[open]>summary>svg]:rotate-180" data-column-settings>
          <summary className={summaryClass}>
            <span>Table columns ({section.columns.length})</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </summary>
          <fieldset className="grid min-w-0 grid-cols-1 border-t p-3">
            <legend className="sr-only">Table columns</legend>
            {orderedColumns.map((key, index) => {
              const label = availableColumns.find(([column]) => column === key)?.[1];
              if (!label) return null;
              const selected = index < section.columns.length;
              function moveColumn(direction: -1 | 1) {
                const columns = section.columns.slice();
                columns.splice(index, 1);
                columns.splice(index + direction, 0, key);
                change({ ...section, columns });
              }
              return <div key={key} className="flex min-h-10 items-center justify-between gap-1 max-[14rem]:flex-wrap">
                <label className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-sm touch:min-h-11 max-[14rem]:min-w-fit">
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selected} disabled={selected && section.columns.length === 1}
                    onChange={() => change({ ...section, columns: selected ? section.columns.filter(column => column !== key) : [...section.columns, key] })} />
                  {label}
                </label>
                {selected && section.columns.length > 1 && <div className="ml-auto flex shrink-0">
                  <Button variant="ghost" size="icon" className="size-10" type="button" aria-label={"Move " + label + " earlier"}
                    disabled={index === 0} onClick={() => moveColumn(-1)}><ChevronUp aria-hidden="true" /></Button>
                  <Button variant="ghost" size="icon" className="size-10" type="button" aria-label={"Move " + label + " later"}
                    disabled={index === section.columns.length - 1} onClick={() => moveColumn(1)}><ChevronDown aria-hidden="true" /></Button>
                </div>}
              </div>;
            })}
            <p className="text-xs text-muted-foreground">Selected columns appear first, in export order. Keep at least one column.</p>
          </fieldset>
        </details>
      )}
    </div>
  );
}
