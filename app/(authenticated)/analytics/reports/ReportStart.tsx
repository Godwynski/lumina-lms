import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, ArrowRight, BookCopy, CalendarCheck, LayoutTemplate, Library, TimerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { analyticsDates } from "@/lib/analytics-dates";
import { createReportSection, type ReportConfig, type ReportDataset, type ReportSection } from "@/lib/report-builder";
import { formatDisplayDate } from "@/lib/utils";
import { NewSectionForm } from "./NewSectionForm";
import type { SavedTemplate } from "./ReportTemplates";
import type { ReportDates } from "./SectionSettings";

const presets = [
  { id: "overdue", icon: TimerOff, dataset: "borrowing", title: "Overdue books", description: "Books not yet returned, and how many each borrower has" },
  { id: "circulation", icon: ArrowLeftRight, dataset: "borrowing", title: "Borrowing and returns", description: "Books borrowed and returned each week" },
  { id: "attendance", icon: CalendarCheck, dataset: "attendance", title: "Library visits", description: "Daily check-ins and the full attendance list" },
  { id: "stock", icon: Library, dataset: "inventory", title: "Inventory list", description: "Every active title, its location and available copies" },
  { id: "register", icon: BookCopy, dataset: "copies", title: "Accession register", description: "Every copy by accession number, with its section and shelf" },
] as const;

type ReportPreset = typeof presets[number];

function presetSections(preset: ReportPreset): ReportSection[] {
  const section = createReportSection(preset.dataset, "initial");
  switch (preset.id) {
    case "overdue": {
      const overdue: ReportSection = {
        ...section, metric: "overdue_books", display: "table", overdueStudentsOnly: true,
        columns: ["title", "full_name", "student_id", "department", "due_date"],
      };
      return [overdue, { ...overdue, id: "students", metric: "overdue_students" }];
    }
    case "circulation":
      return [{ ...section, group: "week" }, { ...section, id: "returns", metric: "returns", group: "week" }];
    case "attendance":
      return [{ ...section, group: "day" }, {
        ...section, id: "attendance-records", metric: "records", display: "table",
        columns: ["full_name", "student_id", "check_in_at", "check_out_at", "status"],
      }];
    case "stock":
      return [{ ...section, metric: "records", display: "table", columns: ["title", "category", "location", "total_copies", "available_copies"] }];
    case "register":
      return [{ ...section, metric: "records", display: "table" }];
  }
}

const formatDay = (day: string) => formatDisplayDate(day, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const choiceClass = "rounded-lg border bg-background text-left transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Where a report begins: a ready-made report, a saved template, or a first section of the person's own. */
export function ReportStart({ datasets, dates, templates, openTitle, onResume, onOpen, onCreate }: {
  datasets: ReportDataset[];
  dates: ReportDates;
  templates: SavedTemplate[];
  /** The report that is still open, if there is one. */
  openTitle?: string;
  onResume: () => void;
  onOpen: (report: ReportConfig, template?: SavedTemplate) => void;
  onCreate: (section: ReportSection) => void;
}) {
  const [creating, setCreating] = useState(false);
  const createButton = useRef<HTMLButtonElement>(null);
  useReturnFocus(creating, createButton);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  return (
    <section aria-label="Start a report" className="mx-auto max-w-3xl space-y-5 rounded-xl border bg-card p-4 print:hidden sm:p-6">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">What do you want to report?</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Pick one to see it right away. Dates start at {formatDay(dates.from)} to {formatDay(dates.to)} and can be changed.
        </p>
      </div>
      {openTitle && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 p-3">
          <p className="min-w-0 text-sm [overflow-wrap:anywhere]">You have an open report: <span className="font-medium">{openTitle}</span></p>
          <Button type="button" variant="outline" onClick={onResume}>Resume current report</Button>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {presets.filter(preset => datasets.includes(preset.dataset)).map(preset => (
          <button key={preset.id} type="button" data-report-preset={preset.id}
            onClick={() => onOpen({ ...dates, title: preset.title, sections: presetSections(preset) })}
            className={`group flex min-w-0 items-center gap-3 p-3.5 ${choiceClass}`}>
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><preset.icon aria-hidden="true" className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{preset.title}</span>
              <span className="block text-sm text-muted-foreground">{preset.description}</span>
            </span>
            <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
          </button>
        ))}
      </div>
      {templates.length > 0 && (
        <div className="space-y-2">
          <h3 id="saved-templates" className="text-sm font-semibold">Saved templates</h3>
          <ul aria-labelledby="saved-templates" className="grid gap-2 sm:grid-cols-2">
            {templates.map(template => (
              <li key={template.name} className="min-w-0">
                <button type="button" data-report-template={template.name}
                  onClick={() => onOpen(template.rollingDates ? { ...template.config, ...analyticsDates("30d") } : template.config, template)}
                  className={`flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-sm font-medium ${choiceClass}`}>
                  <LayoutTemplate aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{template.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Saved for your account in this browser.</p>
        </div>
      )}
      <div className="border-t pt-4">
        {creating ? (
          <NewSectionForm first datasets={datasets} dataset={datasets[0]} onAdd={onCreate} onCancel={() => setCreating(false)} />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Need something different?</p>
            <Button ref={createButton} type="button" variant="outline" className="max-sm:w-full" onClick={() => setCreating(true)}>Create a custom report</Button>
          </div>
        )}
      </div>
    </section>
  );
}
