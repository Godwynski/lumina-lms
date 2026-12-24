import { FittingInput } from "@/components/common/FittingInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { analyticsDates } from "@/lib/analytics-dates";
import { isStockDataset, type getOverdueScope, type ReportConfig } from "@/lib/report-builder";
import { cn } from "@/lib/utils";
import { Dates, Field } from "./SectionSettings";

// The picker does not allow an empty value.
const ALL_DEPARTMENTS = "__all__";

const periods = [["7d", "Last 7 days"], ["30d", "Last 30 days"], ["1y", "Last 12 months"]] as const;

type OverdueScope = NonNullable<ReturnType<typeof getOverdueScope>>;

/** The settings every section shares: the title, the dates, and what counts as overdue. */
export function ReportScope({ config, usesDates, overdue, today, overdueDateError, departments, onChange, onOverdueChange }: {
  config: ReportConfig;
  usesDates: boolean;
  overdue?: OverdueScope;
  today: string;
  overdueDateError?: string;
  departments: string[];
  onChange: (config: ReportConfig) => void;
  onOverdueChange: (change: Partial<OverdueScope>) => void;
}) {
  const hasTitle = !!config.title.trim();
  const department = overdue?.overdueDepartment ?? "";

  return (
    <section aria-label="Report scope" className="space-y-3">
      <h3 className="font-semibold">Report settings</h3>
      <div className="min-w-0">
        <Field label="Report title">
          <Input maxLength={100} value={config.title} aria-invalid={!hasTitle} aria-describedby={hasTitle ? undefined : "report-title-error"}
            onChange={event => onChange({ ...config, title: event.target.value })} />
        </Field>
        {!hasTitle && <p id="report-title-error" role="alert" className="mt-2 text-sm text-destructive">Enter a report title.</p>}
      </div>
      {usesDates && <div className="space-y-2">
        <div role="group" aria-label="Quick dates" className="flex flex-wrap gap-1.5">
          {periods.map(([range, label]) => {
            const dates = analyticsDates(range);
            const selected = dates.from === config.from && dates.to === config.to;
            return <button key={range} type="button" aria-pressed={selected} onClick={() => onChange({ ...config, ...dates })}
              className={cn("min-h-9 touch:min-h-11 rounded-full border px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring",
                selected ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{label}</button>;
          })}
        </div>
        <Dates dates={config} change={dates => onChange({ ...config, ...dates })} />
      </div>}
      {overdue && <div className={cn("space-y-3", usesDates && "border-t pt-3")}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
          <Field label="Overdue as of">
            <Input type="date" max={today} value={overdue.overdueAsOf ?? today} aria-invalid={!!overdueDateError} className="min-w-0 px-2"
              aria-describedby={overdueDateError ? "overdue-date-error" : undefined}
              onChange={event => onOverdueChange({ overdueAsOf: event.target.value || null })} />
          </Field>
          <Field label="Department">
            <Select value={department || ALL_DEPARTMENTS} disabled={!departments.length && !department}
              onValueChange={value => onOverdueChange({ overdueDepartment: value === ALL_DEPARTMENTS ? "" : value })}>
              <SelectTrigger wrap aria-label="Department" className="w-full rounded-lg bg-background"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_DEPARTMENTS}>All departments</SelectItem>
                {department && !departments.includes(department) && <SelectItem value={department}>{department}</SelectItem>}
                {departments.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {overdueDateError && <p id="overdue-date-error" role="alert" className="text-sm text-destructive">{overdueDateError}</p>}
        <Field label="Search overdue records">
          <FittingInput type="search" maxLength={120} placeholder="Book, borrower, or copy QR" shortPlaceholder="Search records" value={overdue.search}
            onChange={event => onOverdueChange({ search: event.target.value })} />
        </Field>
        {overdue.search && <Button type="button" variant="ghost" size="sm" onClick={() => onOverdueChange({ search: "" })}>Clear overdue search</Button>}
        <label className="flex min-h-10 touch:min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={overdue.overdueStudentsOnly === true}
            onChange={event => onOverdueChange({ overdueStudentsOnly: event.target.checked })} />
          Students only
        </label>
        <p className="text-xs text-muted-foreground">Applies to every overdue section. Past dates count up to the end of that day.</p>
      </div>}
      {config.sections.some(section => isStockDataset(section.dataset)) && <p className="text-xs text-muted-foreground">Inventory and copy sections show current stock.</p>}
    </section>
  );
}
