"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { ArrowDown, ArrowLeftRight, ArrowRight, ArrowUp, BookCopy, CalendarCheck, ChevronDown, ChevronUp, Copy, Download, LayoutTemplate, Library, Plus, TimerOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { requestReport } from "@/lib/actions/reports";
import { analyticsDates } from "@/lib/analytics-dates";
import { cn, formatDisplayDate } from "@/lib/utils";
import {
  createReportSection, getOverdueScope, isOverdueReport, isStockDataset, OVERDUE_BOOK_COLUMNS, REPORT_DATASETS, REPORT_GROUPS,
  REPORT_SECTION_LIMIT, reportConfigSchema, reportCsv, reportRangeError, withSharedOverdueScope,
  type ReportConfig, type ReportDataset, type ReportOutput, type ReportResult, type ReportSection,
} from "@/lib/report-builder";
import { PaginatedReportPreview, ReportPreview } from "./ReportPreview";

const formats = { pdf: "PDF", excel: "Excel", csv: "CSV" } as const;
const formatScopes = { pdf: "All sections with charts", excel: "All sections as worksheets", csv: "Current section as rows" } as const;
const periods = [["7d", "Last 7 days"], ["30d", "Last 30 days"], ["1y", "Last 12 months"]] as const;
const rowActionClass = "size-9 max-sm:size-10";
const summaryClass = "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden";
const selectClass = "min-h-10 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const initialTitle = "Library activity report";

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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{label}{children}</label>;
}

function Dates({ dates, change }: {
  dates: Pick<ReportConfig, "from" | "to">;
  change: (dates: Pick<ReportConfig, "from" | "to">) => void;
}) {
  const errorId = useId();
  const error = reportRangeError(dates);
  return <>
    <div className="grid grid-cols-2 gap-2 max-[359px]:grid-cols-1">
      <Field label="Start date"><Input type="date" max={dates.to || undefined} className="min-w-0 px-2" value={dates.from} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} onChange={event => change({ ...dates, from: event.target.value })} /></Field>
      <Field label="End date"><Input type="date" min={dates.from || undefined} className="min-w-0 px-2" value={dates.to} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} onChange={event => change({ ...dates, to: event.target.value })} /></Field>
    </div>
    {error && <p id={errorId} role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
  </>;
}

function sectionName(section: ReportSection) {
  if (section.name?.trim()) return section.name.trim();
  if (section.metric === "overdue_students" && section.overdueStudentsOnly) return "Students and totals";
  return (REPORT_DATASETS[section.dataset].metrics as Record<string, string>)[section.metric];
}

function sectionWithMetric(section: ReportSection, metric: ReportSection["metric"]): ReportSection {
  const next = { ...section, metric };
  if (isOverdueReport(next)) {
    const columns = section.columns.filter(column => OVERDUE_BOOK_COLUMNS.some(key => key === column));
    return { ...next, display: "table", filter: "all", columns: columns.length ? columns : ["title"] };
  }
  return { ...next, display: metric === "records" ? "table" : section.display };
}

function SectionSourceFields({ section, datasets, change }: {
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

function formatDay(day: string) {
  return formatDisplayDate(day, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function usesReportDates(section: ReportSection) {
  return !isStockDataset(section.dataset) && !isOverdueReport(section);
}

function previewKeyFor(config: ReportConfig) {
  return JSON.stringify({
    ...config, title: initialTitle,
    sections: config.sections.map(section => ({ ...section, display: "table" })).sort((a, b) => a.id.localeCompare(b.id)),
  });
}

type SavedTemplate = { name: string; config: ReportConfig; rollingDates?: boolean };

function readTemplates(key: string): SavedTemplate[] {
  const raw = localStorage.getItem(key);
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.flatMap(value => {
      const named = value && typeof value === "object" && "config" in value;
      const parsed = reportConfigSchema.safeParse(named ? value.config : value);
      if (!parsed.success) return [];
      const name = named && typeof value.name === "string" ? value.name.trim() : parsed.data.title;
      return name && name.length <= 100 ? [{
        name,
        config: { ...parsed.data, sections: withSharedOverdueScope(parsed.data.sections) },
        rollingDates: named && "rollingDates" in value && value.rollingDates === true,
      }] : [];
    });
  } catch {
    return [];
  }
}

function SectionSettings({ section, datasets, dates, change }: {
  section: ReportSection;
  datasets: ReportDataset[];
  dates: Pick<ReportConfig, "from" | "to">;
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
    <div className="grid gap-3">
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
        <div className="grid gap-3 border-t p-3">
          <Field label="Status">
            <select className={selectClass} value={section.filter} onChange={event => change({ ...section, filter: event.target.value })}>
              {Object.entries(definition.filters).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </Field>
          {section.dataset === "borrowing" && section.filter === "OVERDUE" && (
            <p className="text-xs text-muted-foreground">Includes overdue borrows and returned copies with unpaid fines.</p>
          )}
          <Field label="Search records">
            <Input type="search" maxLength={120} placeholder={definition.search} value={section.search} onChange={event => change({ ...section, search: event.target.value })} />
          </Field>
          {section.search && <Button type="button" variant="ghost" size="sm" className="justify-self-start"
            onClick={() => change({ ...section, search: "" })}>Clear section search</Button>}
          {snapshot ? <p className="text-xs text-muted-foreground">This section shows current stock.</p> : (
            <>
              <label className="flex min-h-10 flex-1 items-center gap-2 text-sm">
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
          <fieldset className="grid border-t p-3">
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
              return <div key={key} className="flex min-h-10 items-center justify-between gap-1">
                <label className="flex min-h-10 flex-1 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selected} disabled={selected && section.columns.length === 1}
                    onChange={() => change({ ...section, columns: selected ? section.columns.filter(column => column !== key) : [...section.columns, key] })} />
                  {label}
                </label>
                {selected && section.columns.length > 1 && <div className="flex shrink-0">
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

export function ReportBuilder({ datasets, accountId, initialDates }: {
  datasets: ReportDataset[];
  accountId: string;
  initialDates: Pick<ReportConfig, "from" | "to">;
}) {
  const [config, setConfig] = useState<ReportConfig>(() => ({
    ...initialDates, title: initialTitle, sections: [createReportSection(datasets[0], "initial")],
  }));
  const [activeId, setActiveId] = useState("initial");
  const [view, setView] = useState<"choose" | "report">("choose");
  const reportOpen = view !== "choose";
  const viewHeading = useRef<HTMLHeadingElement>(null);
  const draftHeading = useRef<HTMLHeadingElement>(null);
  const sectionList = useRef<HTMLOListElement>(null);
  const [customizing, setCustomizing] = useState(false);
  // Below xl only one pane shows at a time; from xl up both are visible.
  const [pane, setPane] = useState<"setup" | "preview">("preview");
  const [hasDraft, setHasDraft] = useState(false);
  const [newSection, setNewSection] = useState<ReportSection>();
  const [removed, setRemoved] = useState<{ section: ReportSection; index: number; fallbackId?: string }>();
  const [format, setFormat] = useState<ReportOutput>("excel");
  const [preview, setPreview] = useState<{ key: string; request?: ReportConfig; report?: ReportResult; error?: string }>();
  const [retry, setRetry] = useState(0);
  const [printReport, setPrintReport] = useState<ReportResult>();
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<{ error?: boolean; text: string }>();
  const [message, setMessage] = useState<{ error?: boolean; text: string }>();
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [selectedTemplateName, setSelectedTemplateName] = useState("");
  const [templateAction, setTemplateAction] = useState<"rename" | "remove" | null>(null);
  const [templateNameDraft, setTemplateNameDraft] = useState("");
  const [rollingDates, setRollingDates] = useState(false);
  const storageKey = `lumina-report-templates:${accountId}`;
  const availableTemplates = templates.filter(template => template.config.sections.every(section => datasets.includes(section.dataset)));
  const selectedTemplate = availableTemplates.find(template => template.name === selectedTemplateName);
  const activeIndex = config.sections.findIndex(section => section.id === activeId);
  const active = config.sections[activeIndex];
  const overdue = getOverdueScope(config.sections);
  const showRange = config.sections.some(usesReportDates);
  const today = overdue ? analyticsDates("7d").to : undefined;
  const overdueDateError = overdue?.overdueAsOf && today && overdue.overdueAsOf > today
    ? "The overdue cutoff cannot be in the future." : undefined;
  const titleError = config.title.trim() ? undefined : "Enter a report title.";
  const invalidSection = config.sections.find(section => section.dates && reportRangeError(section.dates));
  const valid = reportConfigSchema.safeParse(config).success;
  const csvDates = usesReportDates(active) ? active.dates ?? config : initialDates;
  const csvConfig = { ...config, from: csvDates.from, to: csvDates.to, sections: [active] };
  const exportConfig = format === "csv" ? csvConfig : config;
  const previewValid = format === "csv"
    ? reportConfigSchema.safeParse(csvConfig).success && (!isOverdueReport(active) || !overdueDateError)
    : valid && !overdueDateError;
  const previewKey = previewKeyFor(exportConfig);
  const canReuseAllSections = format === "csv" && preview?.report && preview.key === previewKeyFor(config);
  const currentPreview = preview?.key === previewKey || canReuseAllSections ? preview : undefined;
  const needsPreview = reportOpen && previewValid && !currentPreview;
  const previewReport = currentPreview?.report;
  const departments = preview?.report?.sections.find(section => section.departmentOptions)?.departmentOptions ?? [];
  const department = overdue?.overdueDepartment ?? "";
  const result = previewReport?.sections.find(section => section.id === activeId);
  const previousSection = preview?.request?.sections.find(section => section.id === activeId);
  const previousResult = needsPreview && previousSection?.dataset === active.dataset && previousSection.metric === active.metric
    ? preview?.report?.sections.find(section => section.id === activeId) : undefined;
  const visibleResult = result ?? previousResult;
  const shownSection = visibleResult ? { ...visibleResult, display: active.display } : undefined;

  useEffect(() => {
    try {
      setTemplates(readTemplates(storageKey));
    } catch {
      setTemplates([]);
    }
  }, [storageKey]);

  useEffect(() => {
    viewHeading.current?.focus({ preventScroll: true });
  }, [view]);

  const choosingSection = !!newSection;
  useEffect(() => {
    if (choosingSection) draftHeading.current?.focus();
  }, [choosingSection]);

  useEffect(() => {
    if (!needsPreview) return;
    let activeRequest = true;
    const timer = setTimeout(async () => {
      try {
        const request: ReportConfig = JSON.parse(previewKey);
        const response = await requestReport(request);
        if (activeRequest) setPreview(response.success
          ? { key: previewKey, request, report: response.report }
          : { key: previewKey, error: response.error });
      } catch {
        if (activeRequest) setPreview({ key: previewKey, error: "Could not load the preview. Try again." });
      }
    }, 300);
    return () => {
      activeRequest = false;
      clearTimeout(timer);
    };
  }, [needsPreview, previewKey, retry]);

  function openReport(report: ReportConfig, template?: SavedTemplate, editing = false) {
    setConfig(report);
    setActiveId(report.sections[0].id);
    setView("report");
    setHasDraft(true);
    setNewSection(undefined);
    setRemoved(undefined);
    setPreview(undefined);
    setSelectedTemplateName(template?.name ?? "");
    setRollingDates(template?.rollingDates === true);
    setTemplateAction(null);
    setMessage(undefined);
    setExportMessage(undefined);
    setFormat("excel");
    setCustomizing(editing);
    setPane(editing ? "setup" : "preview");
  }

  function updateOverdue(change: Partial<NonNullable<typeof overdue>>) {
    setConfig(current => ({
      ...current, sections: current.sections.map(section => isOverdueReport(section) ? { ...section, ...change } : section),
    }));
  }

  function changeSection(section: ReportSection) {
    setConfig(current => ({
      ...current,
      sections: current.sections.map(item => item.id === section.id
        ? (isOverdueReport(section) && overdue ? { ...section, ...overdue } : section)
        : item),
    }));
  }

  function addSection(section: ReportSection) {
    if (config.sections.length >= REPORT_SECTION_LIMIT) return;
    const next = isOverdueReport(section) && overdue ? { ...section, ...overdue } : section;
    setConfig({ ...config, sections: [...config.sections, next] });
    setActiveId(next.id);
    setNewSection(undefined);
    setCustomizing(true);
  }

  function focusSection(index: number) {
    sectionList.current?.querySelectorAll<HTMLButtonElement>("[data-preview-section]")[index]?.focus({ preventScroll: true });
  }

  function removeSection(index: number) {
    if (config.sections.length === 1) return;
    const section = config.sections[index];
    const neighborIndex = index === config.sections.length - 1 ? index - 1 : index + 1;
    const fallbackId = section.id === activeId ? config.sections[neighborIndex].id : undefined;
    const sections = config.sections.filter(item => item.id !== section.id);
    focusSection(neighborIndex);
    setRemoved({ section, index, fallbackId });
    if (fallbackId) setActiveId(fallbackId);
    setConfig({ ...config, sections });
  }

  function undoRemove() {
    if (!removed || config.sections.length >= REPORT_SECTION_LIMIT) return;
    const sections = config.sections.slice();
    sections.splice(removed.index, 0, isOverdueReport(removed.section) && overdue
      ? { ...removed.section, ...overdue } : removed.section);
    focusSection(activeIndex);
    setConfig({ ...config, sections });
    if (removed.fallbackId === activeId) setActiveId(removed.section.id);
    setRemoved(undefined);
  }

  function moveSection(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= config.sections.length) return;
    const sections = config.sections.slice();
    [sections[index], sections[nextIndex]] = [sections[nextIndex], sections[index]];
    if (nextIndex === 0 || nextIndex === sections.length - 1) focusSection(index);
    setConfig({ ...config, sections });
  }

  function updateTemplates(update: (saved: SavedTemplate[]) => SavedTemplate[] | string, successMessage: string) {
    try {
      const next = update(readTemplates(storageKey));
      if (typeof next === "string") {
        setMessage({ error: true, text: next });
        return false;
      }
      localStorage.setItem(storageKey, JSON.stringify(next));
      setTemplates(next);
      setMessage({ text: successMessage });
      return true;
    } catch {
      setMessage({ error: true, text: "This browser could not update saved templates." });
      return false;
    }
  }

  function saveTemplate() {
    const normalized = reportConfigSchema.parse(config);
    const name = selectedTemplate?.name ?? normalized.title;
    if (updateTemplates(saved => {
      if (!selectedTemplate && saved.some(template => template.name.toLowerCase() === name.toLowerCase())) {
        return "A template already uses that report title. Change the title or open that template to update it.";
      }
      if (!selectedTemplate && saved.length >= 10) return "This browser already has 10 templates. Remove one before saving another.";
      return [{ name, config: normalized, rollingDates: showRange && rollingDates }, ...saved.filter(template => template.name !== name)];
    },
      "Template saved in this browser.")) {
      setSelectedTemplateName(name);
      setTemplateAction(null);
    }
  }

  function renameTemplate() {
    if (!selectedTemplate) return;
    const name = templateNameDraft.trim();
    if (updateTemplates(saved => {
      if (!name || name.length > 100) return "Enter a template name of up to 100 characters.";
      if (saved.some(template => template.name !== selectedTemplate.name && template.name.toLowerCase() === name.toLowerCase())) {
        return "A template already uses that name.";
      }
      if (!saved.some(template => template.name === selectedTemplate.name)) return "This template was removed in another tab.";
      return saved.map(template => template.name === selectedTemplate.name ? { ...template, name } : template);
    }, "Template renamed.")) {
      setSelectedTemplateName(name);
      setTemplateAction(null);
    }
  }

  function removeTemplate() {
    if (selectedTemplate && updateTemplates(saved => saved.filter(template => template.name !== selectedTemplate.name), "Template removed.")) {
      setSelectedTemplateName("");
      setTemplateAction(null);
    }
  }

  function cancelTemplateAction() {
    setTemplateAction(null);
    setMessage(undefined);
  }

  async function exportReport() {
    setExporting(true);
    setExportMessage(undefined);
    try {
      const response = await requestReport(exportConfig, format);
      if (!response.success) throw new Error(response.error);
      const report = response.report;
      const exportTitle = format === "csv" ? `${report.title} ${sectionName(active)}` : report.title;
      const filename = exportTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "library-report";
      if (format === "pdf") {
        const previousTitle = document.title;
        document.title = report.title;
        try {
          flushSync(() => setPrintReport(report));
          window.print();
        } finally {
          document.title = previousTitle;
          setPrintReport(undefined);
        }
      } else if (format === "excel") {
        const [xlsx, { buildReportWorkbook }] = await Promise.all([import("xlsx"), import("@/lib/report-workbook")]);
        xlsx.writeFile(buildReportWorkbook(xlsx, report), filename + ".xlsx");
        setExportMessage({ text: "Excel download started." });
      } else {
        const url = URL.createObjectURL(new Blob(["\uFEFF", reportCsv(report.sections[0])], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = filename + ".csv";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1_000);
        setExportMessage({ text: "CSV download started." });
      }
    } catch (error) {
      setExportMessage({ error: true, text: error instanceof Error ? error.message : "Could not export the report. Try downloading again." });
    } finally {
      setExporting(false);
    }
  }

  const sectionForm = newSection && (
    <form aria-label="New section" className="space-y-3 rounded-lg border bg-background p-4" onSubmit={event => {
      event.preventDefault();
      if (reportOpen) addSection(newSection);
      else openReport({ ...initialDates, title: initialTitle, sections: [newSection] }, undefined, true);
    }}>
      <h3 ref={draftHeading} tabIndex={-1} className="font-semibold !outline-none">
        {reportOpen ? "Add a section" : "What should the first section show?"}
      </h3>
      <div className={cn("grid gap-3", !reportOpen && "sm:grid-cols-2")}>
        <SectionSourceFields section={newSection} datasets={datasets} change={setNewSection} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm">{reportOpen ? "Add to report" : "Create report"}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setNewSection(undefined)}>Cancel</Button>
      </div>
    </form>
  );

  if (!reportOpen) return (
    <section aria-label="Start a report" className="mx-auto max-w-3xl space-y-5 rounded-xl border bg-card p-4 print:hidden sm:p-6">
      <div>
        <h2 ref={viewHeading} tabIndex={-1} className="text-xl font-semibold tracking-tight !outline-none">What do you want to report?</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Pick one to see it right away. Dates start at {formatDay(initialDates.from)} to {formatDay(initialDates.to)} and can be changed.
        </p>
      </div>
      {hasDraft && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 p-3">
          <p className="min-w-0 text-sm [overflow-wrap:anywhere]">You have an open report: <span className="font-medium">{config.title || "Untitled report"}</span></p>
          <Button type="button" variant="outline" onClick={() => { setNewSection(undefined); setView("report"); }}>Resume current report</Button>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {presets.filter(preset => datasets.includes(preset.dataset)).map(preset => (
          <button key={preset.id} type="button" data-report-preset={preset.id}
            onClick={() => openReport({ ...initialDates, title: preset.title, sections: presetSections(preset) })}
            className="group flex min-w-0 items-center gap-3 rounded-lg border bg-background p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><preset.icon aria-hidden="true" className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{preset.title}</span>
              <span className="block text-sm text-muted-foreground">{preset.description}</span>
            </span>
            <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
          </button>
        ))}
      </div>
      {availableTemplates.length > 0 && (
        <div className="space-y-2">
          <h3 id="saved-templates" className="text-sm font-semibold">Saved templates</h3>
          <ul aria-labelledby="saved-templates" className="grid gap-2 sm:grid-cols-2">
            {availableTemplates.map(template => (
              <li key={template.name} className="min-w-0">
                <button type="button" data-report-template={template.name}
                  onClick={() => openReport(template.rollingDates
                    ? { ...template.config, ...analyticsDates("30d") }
                    : template.config, template)}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-lg border bg-background px-3 py-2 text-left text-sm font-medium transition-colors hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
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
        {sectionForm ?? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Need something different?</p>
            <Button type="button" variant="outline" className="max-sm:w-full" onClick={() => setNewSection(createReportSection(datasets[0], "initial"))}>Create a custom report</Button>
          </div>
        )}
      </div>
    </section>
  );

  const templatesPanel = (
    <details data-report-options className="rounded-lg border text-sm [&[open]>summary>svg]:rotate-180">
      <summary className={summaryClass}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{selectedTemplate ? "Template: " + selectedTemplate.name : "Save as a template"}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </summary>
      <div className="space-y-3 border-t p-3">
        <p className="text-sm text-muted-foreground">Templates save this setup for your account in this browser.</p>
        {showRange && <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={rollingDates}
            onChange={event => setRollingDates(event.target.checked)} />
          Use the last 30 days when opened. Section overrides keep their dates.
        </label>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={saveTemplate} disabled={!valid || !!overdueDateError || exporting || !!templateAction}>
            {selectedTemplate ? "Update template" : "Save template"}
          </Button>
          {selectedTemplate && !templateAction && <>
            <Button type="button" variant="ghost" size="sm" onClick={() => {
              setMessage(undefined);
              setTemplateNameDraft(selectedTemplate.name);
              setTemplateAction("rename");
            }}>Rename</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => {
              setMessage(undefined);
              setTemplateAction("remove");
            }}>Remove</Button>
          </>}
        </div>
        {selectedTemplate && templateAction === "rename" && (
          <form className="max-w-xs space-y-2" onSubmit={event => { event.preventDefault(); renameTemplate(); }}>
            <Field label="Template name">
              <Input maxLength={100} required value={templateNameDraft} onChange={event => setTemplateNameDraft(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-1">
              <Button type="submit" size="sm">Save name</Button>
              <Button type="button" variant="ghost" size="sm" onClick={cancelTemplateAction}>Cancel</Button>
            </div>
          </form>
        )}
        {selectedTemplate && templateAction === "remove" && (
          <div className="space-y-2">
            <p className="break-words text-sm text-muted-foreground">Remove “{selectedTemplate.name}” from saved templates? Your open report will stay here.</p>
            <div className="flex flex-wrap gap-1">
              <Button type="button" variant="destructive" size="sm" onClick={removeTemplate}>Remove template</Button>
              <Button type="button" variant="ghost" size="sm" onClick={cancelTemplateAction}>Cancel</Button>
            </div>
          </div>
        )}
        {message && <p role={message.error ? "alert" : "status"} className={message.error ? "text-destructive" : "text-muted-foreground"}>{message.text}</p>}
      </div>
    </details>
  );

  const clearSearch = isOverdueReport(active)
    ? () => updateOverdue({ search: "" })
    : () => changeSection({ ...active, search: "" });
  const titleField = (
    <div className="min-w-0">
      <Field label="Report title">
        <Input maxLength={100} value={config.title} aria-invalid={!!titleError} aria-describedby={titleError ? "report-title-error" : undefined}
          onChange={event => setConfig({ ...config, title: event.target.value })} />
      </Field>
      {titleError && <p id="report-title-error" role="alert" className="mt-2 text-sm text-destructive">{titleError}</p>}
    </div>
  );

  return <>
    <div className="mx-auto w-full max-w-7xl print:hidden">
      <section id="report-preview" aria-label="Report workspace" className="flex min-w-0 flex-col rounded-xl border bg-card">
        <header className="contents xl:flex xl:items-center xl:justify-between xl:gap-6 xl:sticky xl:top-16 xl:z-10 xl:rounded-t-xl xl:border-b xl:bg-card xl:px-5 xl:py-4">
          <div className="flex min-w-0 items-center justify-between gap-3 p-4 pb-3 xl:justify-start xl:p-0">
            <h2 ref={viewHeading} tabIndex={-1} className="min-w-0 text-xl font-semibold tracking-tight !outline-none [overflow-wrap:anywhere]">{config.title || "Untitled report"}</h2>
            <Button type="button" variant="outline" size="sm" className="max-sm:h-10" disabled={exporting} onClick={() => {
              setView("choose");
              setNewSection(undefined);
            }}>Change report</Button>
          </div>
          <div aria-label="Report export" role="group" className="max-xl:sticky max-xl:bottom-0 max-xl:z-20 max-xl:order-last max-xl:rounded-b-xl max-xl:border-t max-xl:bg-card max-xl:px-4 max-xl:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-xl:pt-3 xl:shrink-0">
            <div className="flex items-center gap-2 max-[359px]:flex-col max-[359px]:items-stretch xl:justify-end">
              <div role="group" aria-label="File format" className="flex shrink-0 rounded-lg border max-[359px]:grid max-[359px]:grid-cols-3 bg-muted/50 p-0.5">
                {(["excel", "pdf", "csv"] as const).map(value => (
                  <button key={value} type="button" data-export-format={value} aria-pressed={format === value} disabled={exporting}
                    title={formatScopes[value]} onClick={() => {
                      setFormat(value);
                      setExportMessage(undefined);
                    }} className={cn("min-h-9 rounded-md px-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring sm:px-3",
                      value === format ? "bg-primary/15 font-semibold text-foreground" : "text-muted-foreground hover:text-foreground")}>
                    {formats[value]}
                  </button>
                ))}
              </div>
              <Button type="button" className="min-w-0 px-3 max-xl:flex-1 max-[359px]:flex-none sm:px-4" onClick={() => void exportReport()} disabled={!previewValid || !result || exporting}>
                <Download aria-hidden="true"  /> {exporting ? "Preparing…" : format === "pdf" ? "Print / Save PDF" : "Download " + formats[format]}
              </Button>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground xl:text-right">
              {format === "csv" ? "CSV includes " + sectionName(active) + " only" : formats[format] + " includes " + config.sections.length + (config.sections.length === 1 ? " section" : " sections")}
              {format === "excel" && config.sections.some(section => section.display !== "table") && " · Chart data is exported as tables"}
            </p>
            {exportMessage && <p role={exportMessage.error ? "alert" : "status"} className={cn("mt-1 text-sm xl:text-right", exportMessage.error ? "text-destructive" : "text-muted-foreground")}>{exportMessage.text}</p>}
          </div>
        </header>

        <div role="group" aria-label="Report view" className="mx-4 mb-4 grid grid-cols-2 rounded-lg border bg-muted/50 p-0.5 xl:hidden">
          {(["preview", "setup"] as const).map(value => (
            <button key={value} type="button" data-report-pane={value} aria-pressed={pane === value} onClick={() => setPane(value)}
              className={cn("min-h-10 rounded-md text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring",
                pane === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {value === "preview" ? "Preview" : "Settings"}
            </button>
          ))}
        </div>

        <div className="min-w-0 xl:grid xl:grid-cols-[22rem_minmax(0,1fr)]">
          <div data-pane="setup" className={cn("min-w-0 space-y-5 p-4 pt-0 xl:border-r xl:p-5", pane !== "setup" && "max-xl:hidden")}>
            <section aria-label="Report scope" className="space-y-3">
              <h3 className="font-semibold">Report settings</h3>
              {titleField}
              {showRange && <div className="space-y-2">
                <div role="group" aria-label="Quick dates" className="flex flex-wrap gap-1.5">
                  {periods.map(([range, label]) => {
                    const dates = analyticsDates(range);
                    const selected = dates.from === config.from && dates.to === config.to;
                    return <button key={range} type="button" aria-pressed={selected} onClick={() => setConfig({ ...config, ...dates })}
                      className={cn("min-h-9 rounded-full border px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring",
                        selected ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{label}</button>;
                  })}
                </div>
                <Dates dates={config} change={dates => setConfig({ ...config, ...dates })} />
              </div>}
              {overdue && <div className={cn("space-y-3", showRange && "border-t pt-3")}>
                <div className="grid grid-cols-2 gap-2 max-[359px]:grid-cols-1">
                  <Field label="Overdue as of">
                    <Input type="date" max={today} value={overdue.overdueAsOf ?? today} aria-invalid={!!overdueDateError} className="min-w-0 px-2"
                      aria-describedby={overdueDateError ? "overdue-date-error" : undefined}
                      onChange={event => updateOverdue({ overdueAsOf: event.target.value || null })} />
                  </Field>
                  <Field label="Department">
                    <select className={selectClass} value={department} disabled={!departments.length && !department}
                      onChange={event => updateOverdue({ overdueDepartment: event.target.value })}>
                      <option value="">All departments</option>
                      {department && !departments.includes(department) && <option value={department}>{department}</option>}
                      {departments.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </Field>
                </div>
                {overdueDateError && <p id="overdue-date-error" role="alert" className="text-sm text-destructive">{overdueDateError}</p>}
                <Field label="Search overdue records">
                  <Input type="search" maxLength={120} placeholder="Book, borrower, or copy QR" value={overdue.search}
                    onChange={event => updateOverdue({ search: event.target.value })} />
                </Field>
                {overdue.search && <Button type="button" variant="ghost" size="sm" onClick={() => updateOverdue({ search: "" })}>Clear overdue search</Button>}
                <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={overdue.overdueStudentsOnly === true}
                    onChange={event => updateOverdue({ overdueStudentsOnly: event.target.checked })} />
                  Students only
                </label>
                <p className="text-xs text-muted-foreground">Applies to every overdue section. Past dates count up to the end of that day. Archived records are excluded.</p>
              </div>}
              {config.sections.some(section => isStockDataset(section.dataset)) && <p className="text-xs text-muted-foreground">Inventory and copy sections show current stock.</p>}
            </section>

            <section aria-label="Section workspace" className="space-y-3 border-t pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold">Sections</h3>
                  <p className="text-xs tabular-nums text-muted-foreground">{config.sections.length} of {REPORT_SECTION_LIMIT} sections</p>
                </div>
                <Button variant="outline" type="button" size="sm" className="max-sm:h-10" disabled={config.sections.length >= REPORT_SECTION_LIMIT || choosingSection}
                  onClick={() => setNewSection(createReportSection(active.dataset, crypto.randomUUID()))}><Plus aria-hidden="true" /> Add section</Button>
              </div>
              <ol ref={sectionList} aria-label="Report sections" className="divide-y overflow-hidden rounded-lg border">
                {config.sections.map((section, index) => {
                  const name = sectionName(section);
                  const selected = section.id === activeId;
                  const sectionResult = previewReport?.sections.find(item => item.id === section.id);
                  const grouped = !isOverdueReport(section) && section.metric !== "records";
                  const countUnit = grouped ? section.group : "row";
                  const count = sectionResult?.rowCount;
                  const countLabel = count === undefined ? undefined
                    : count.toLocaleString() + " " + (count === 1 ? countUnit : countUnit === "category" ? "categories" : countUnit + (countUnit === "status" ? "es" : "s"));
                  return (
                    <li key={section.id} className={cn("flex items-center gap-1 pr-1", selected && "bg-primary/10")}>
                      <button type="button" data-preview-section={section.id} aria-pressed={selected} aria-controls="section-preview"
                        className={cn("min-h-14 min-w-0 flex-1 border-l-4 px-2.5 py-2 text-left text-sm [overflow-wrap:anywhere] hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                          selected ? "border-l-primary font-semibold" : "border-l-transparent font-medium")}
                        onClick={() => setActiveId(section.id)}>
                        {index + 1}. {name}
                        {countLabel && <> <span className="block text-xs font-normal tabular-nums text-muted-foreground">{countLabel}</span></>}
                      </button>
                      <div className="flex shrink-0" role="group" aria-label={"Actions for " + name}>
                        <Button type="button" variant="ghost" size="icon" className={rowActionClass} title="Move up" aria-label={"Move " + name + " up"}
                          disabled={index === 0} onClick={() => moveSection(index, -1)}><ArrowUp aria-hidden="true" /></Button>
                        <Button type="button" variant="ghost" size="icon" className={rowActionClass} title="Move down" aria-label={"Move " + name + " down"}
                          disabled={index === config.sections.length - 1} onClick={() => moveSection(index, 1)}><ArrowDown aria-hidden="true" /></Button>
                        <Button type="button" variant="ghost" size="icon" className={rowActionClass} title="Duplicate" aria-label={"Duplicate " + name}
                          disabled={config.sections.length >= REPORT_SECTION_LIMIT} onClick={() => {
                            addSection({ ...section, id: crypto.randomUUID(), name: name.slice(0, 75) + " copy" });
                          }}><Copy aria-hidden="true" /></Button>
                        <Button type="button" variant="ghost" size="icon" className={rowActionClass} title="Remove" aria-label={"Remove " + name}
                          disabled={config.sections.length === 1} onClick={() => removeSection(index)}><Trash2 aria-hidden="true" /></Button>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {removed && <div className="flex flex-wrap items-center gap-1">
                <p role="status" className="text-sm text-muted-foreground">Removed {sectionName(removed.section)}.</p>
                <Button type="button" variant="ghost" size="sm" disabled={config.sections.length >= REPORT_SECTION_LIMIT} onClick={undoRemove}>Undo removal</Button>
              </div>}
              {sectionForm}
              <details id="report-settings" className="min-w-0 rounded-lg border [&[open]>summary>svg]:rotate-180" open={customizing}
                onToggle={event => setCustomizing(event.currentTarget.open)}>
                <summary className={summaryClass}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">Edit {sectionName(active)}</span>
                  <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </summary>
                <section aria-label="Selected section settings" className="border-t p-3">
                  <SectionSettings key={active.id} section={active} datasets={datasets} dates={{ from: config.from, to: config.to }} change={changeSection} />
                </section>
              </details>
            </section>

            {templatesPanel}
          </div>

          <div data-pane="preview" className={cn("min-w-0 p-4 pt-0 xl:p-5", pane !== "preview" && "max-xl:hidden")}>
            <section aria-label="Section preview" id="section-preview" className="flex min-h-44 min-w-0 flex-col gap-3 xl:sticky xl:top-44" aria-busy={needsPreview}>
              <h3 className="sr-only">Preview</h3>
              {config.sections.length > 1 && (
                <select aria-label="Section to preview" className={cn(selectClass, "xl:hidden")} value={activeId} onChange={event => setActiveId(event.target.value)}>
                  {config.sections.map((section, index) => <option key={section.id} value={section.id}>{index + 1}. {sectionName(section)}</option>)}
                </select>
              )}
              {needsPreview && <div className="space-y-3">
                <p role="status" className="text-sm text-muted-foreground">{shownSection ? "Updating preview…" : "Loading preview…"}</p>
                {!shownSection && <div aria-hidden="true" className="space-y-2">
                  <Skeleton className="h-6 w-40" />
                  <Skeleton className="h-56 w-full" />
                </div>}
              </div>}
              {!previewValid ? (
                <div className="space-y-2">
                  {invalidSection && <Button type="button" variant="outline" size="sm" onClick={() => {
                    setActiveId(invalidSection.id);
                    setCustomizing(true);
                    setPane("setup");
                  }}>Check dates for {sectionName(invalidSection)}</Button>}
                  <p className="text-sm text-muted-foreground">Fix the highlighted settings to see the preview.</p>
                  {!invalidSection && <Button type="button" variant="outline" size="sm" className="xl:hidden" onClick={() => setPane("setup")}>Go to settings</Button>}
                </div>
              ) : currentPreview?.error ? (
                <div className="space-y-2">
                  <p role="alert" className="text-sm text-destructive">{currentPreview.error}</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => { setPreview(undefined); setRetry(retry + 1); }}>Retry preview</Button>
                </div>
              ) : shownSection && (
                <div inert={needsPreview}>
                  <PaginatedReportPreview key={previewKeyFor({ ...csvConfig, sections: [active] })}
                    title={config.title} section={shownSection} format="excel"
                    loadPage={page => requestReport(csvConfig, "preview", page)} />
                  {result?.rowCount === 0 && active.search.trim() && (
                    <Button type="button" variant="outline" size="sm" className="mt-2" onClick={clearSearch}>Clear search</Button>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      </section>
    </div>
    {printReport && createPortal(
      <div id="report-print" className="hidden print:block"><ReportPreview report={printReport} format="pdf" sample={false} /></div>,
      document.body,
    )}
  </>;
}
