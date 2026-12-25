"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { ChevronDown, Download, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { requestReport } from "@/lib/actions/reports";
import { analyticsDates } from "@/lib/analytics-dates";
import { downloadCsv } from "@/lib/download";
import {
  createReportSection, getOverdueScope, isOverdueReport, isStockDataset, REPORT_SECTION_LIMIT, reportConfigSchema, reportCsv, reportRangeError,
  type ReportConfig, type ReportDataset, type ReportOutput, type ReportResult, type ReportSection,
} from "@/lib/report-builder";
import { cn } from "@/lib/utils";
import { NewSectionForm } from "./NewSectionForm";
import { PaginatedReportPreview, ReportPreview } from "./ReportPreview";
import { ReportScope } from "./ReportScope";
import { ReportStart } from "./ReportStart";
import { TemplatesPanel, useReportTemplates, type SavedTemplate } from "./ReportTemplates";
import { SectionList } from "./SectionList";
import { sectionName, SectionSettings, selectClass, summaryClass, type ReportDates } from "./SectionSettings";
import { errorText } from "@/lib/action-error";
import { previewKeyFor, useReportPreview } from "./use-report-preview";

const FORMATS = {
  excel: { label: "Excel", scope: "All sections as worksheets" },
  pdf: { label: "PDF", scope: "All sections with charts" },
  csv: { label: "CSV", scope: "Current section as rows" },
} as const;

function usesReportDates(section: ReportSection) {
  return !isStockDataset(section.dataset) && !isOverdueReport(section);
}

export function ReportBuilder({ datasets, accountId, initialDates }: {
  datasets: ReportDataset[];
  accountId: string;
  initialDates: ReportDates;
}) {
  const [config, setConfig] = useState<ReportConfig>(() => ({
    ...initialDates, title: "Library activity report", sections: [createReportSection(datasets[0], "initial")],
  }));
  const [activeId, setActiveId] = useState("initial");
  const [reportOpen, setReportOpen] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [addingSection, setAddingSection] = useState(false);
  // Not "Add section": it is disabled once the report is full.
  const sectionsHeading = useRef<HTMLHeadingElement>(null);
  useReturnFocus(addingSection, sectionsHeading);
  const [customizing, setCustomizing] = useState(false);
  // Below xl only one pane shows at a time; from xl up both are visible.
  const [pane, setPane] = useState<"setup" | "preview">("preview");
  const [format, setFormat] = useState<ReportOutput>("excel");
  const [printReport, setPrintReport] = useState<ReportResult>();
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<{ error?: boolean; text: string }>();
  const [templateName, setTemplateName] = useState("");
  const saved = useReportTemplates(accountId);
  const heading = useRef<HTMLHeadingElement>(null);

  const templates = saved.templates.filter(template => template.config.sections.every(section => datasets.includes(section.dataset)));
  const active = config.sections.find(section => section.id === activeId)!;
  const usesDates = config.sections.some(usesReportDates);
  const today = analyticsDates("7d").to;
  const overdue = getOverdueScope(config.sections);
  const overdueDateError = overdue?.overdueAsOf && overdue.overdueAsOf > today
    ? "The overdue cutoff cannot be in the future." : undefined;
  const invalidSection = config.sections.find(section => section.dates && reportRangeError(section.dates));
  const valid = reportConfigSchema.safeParse(config).success && !overdueDateError;

  // A CSV file holds only the open section, so other sections' mistakes do not block it.
  const csvDates = usesReportDates(active) ? active.dates ?? config : initialDates;
  const csvConfig = { ...config, from: csvDates.from, to: csvDates.to, sections: [active] };
  const exportConfig = format === "csv" ? csvConfig : config;
  const canPreview = format === "csv"
    ? reportConfigSchema.safeParse(csvConfig).success && (!isOverdueReport(active) || !overdueDateError)
    : valid;
  const preview = useReportPreview(exportConfig, config, reportOpen && canPreview);
  const result = preview.current?.report?.sections.find(section => section.id === activeId);
  // While new rows load, the old ones stay on screen if they are about the same thing.
  const previousRequest = preview.latest?.request?.sections.find(section => section.id === activeId);
  const previousResult = preview.isLoading && previousRequest?.dataset === active.dataset && previousRequest.metric === active.metric
    ? preview.latest?.report?.sections.find(section => section.id === activeId) : undefined;
  const visibleResult = result ?? previousResult;
  const shownSection = visibleResult && { ...visibleResult, display: active.display };
  const departments = preview.latest?.report?.sections.find(section => section.departmentOptions)?.departmentOptions ?? [];

  useEffect(() => {
    if (reportOpen) heading.current?.focus({ preventScroll: true });
  }, [reportOpen]);

  function openReport(report: ReportConfig, { template, editing = false }: { template?: SavedTemplate; editing?: boolean } = {}) {
    setConfig(report);
    setActiveId(report.sections[0].id);
    setReportOpen(true);
    setHasDraft(true);
    preview.clear();
    setTemplateName(template?.name ?? "");
    setExportMessage(undefined);
    setFormat("excel");
    setCustomizing(editing);
    setPane(editing ? "setup" : "preview");
  }

  /** Every overdue section shares one cutoff date, department and search. */
  const withOverdueScope = (section: ReportSection) => isOverdueReport(section) && overdue ? { ...section, ...overdue } : section;

  function changeSections(change: (section: ReportSection) => ReportSection) {
    setConfig(current => ({ ...current, sections: current.sections.map(change) }));
  }

  const changeSection = (section: ReportSection) => changeSections(item => item.id === section.id ? withOverdueScope(section) : item);
  const changeOverdue = (change: Partial<NonNullable<typeof overdue>>) =>
    changeSections(section => isOverdueReport(section) ? { ...section, ...change } : section);

  function addSection(section: ReportSection) {
    if (config.sections.length >= REPORT_SECTION_LIMIT) return;
    setConfig({ ...config, sections: [...config.sections, withOverdueScope(section)] });
    setActiveId(section.id);
    setAddingSection(false);
    setCustomizing(true);
  }

  async function exportReport() {
    setExporting(true);
    setExportMessage(undefined);
    try {
      const response = await requestReport(exportConfig, format);
      if (!response.success) throw new Error(response.error);
      const { report } = response;
      const title = format === "csv" ? `${report.title} ${sectionName(active)}` : report.title;
      const filename = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "library-report";
      if (format === "pdf") {
        // Browsers offer the page title as the PDF's file name.
        const previousTitle = document.title;
        document.title = report.title;
        try {
          flushSync(() => setPrintReport(report));
          window.print();
        } finally {
          document.title = previousTitle;
          setPrintReport(undefined);
        }
        return;
      }
      if (format === "excel") {
        const [xlsx, { buildReportWorkbook }] = await Promise.all([import("xlsx"), import("@/lib/report-workbook")]);
        xlsx.writeFile(buildReportWorkbook(xlsx, report), `${filename}.xlsx`);
      } else {
        downloadCsv(`${filename}.csv`, reportCsv(report.sections[0]));
      }
      setExportMessage({ text: `${FORMATS[format].label} download started.` });
    } catch (error) {
      setExportMessage({ error: true, text: errorText(error, "Could not export the report. Try downloading again.") });
    } finally {
      setExporting(false);
    }
  }

  if (!reportOpen) return (
    <ReportStart
      datasets={datasets}
      dates={initialDates}
      templates={templates}
      openTitle={hasDraft ? config.title || "Untitled report" : undefined}
      onResume={() => setReportOpen(true)}
      onOpen={(report, template) => openReport(report, { template })}
      onCreate={section => openReport({ ...initialDates, title: "Library activity report", sections: [section] }, { editing: true })}
    />
  );

  const toggleClass = "text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring";

  return <>
    <div className="mx-auto w-full max-w-7xl print:hidden">
      <section id="report-preview" aria-label="Report workspace" className="flex min-w-0 flex-col rounded-xl border bg-card">
        <header className="contents xl:sticky xl:top-16 xl:z-10 xl:flex xl:items-center xl:justify-between xl:gap-6 xl:rounded-t-xl xl:border-b xl:bg-card xl:px-5 xl:py-4">
          <div className="flex min-w-0 items-center justify-between gap-3 p-4 pb-3 xl:justify-start xl:p-0">
            <h2 ref={heading} tabIndex={-1} className="min-w-0 text-xl font-semibold tracking-tight outline-none [overflow-wrap:anywhere]">{config.title || "Untitled report"}</h2>
            <Button type="button" variant="outline" size="sm" className="shrink-0" disabled={exporting} onClick={() => {
              setReportOpen(false);
              setAddingSection(false);
            }}>Change report</Button>
          </div>
          <div aria-label="Report export" role="group" className="max-xl:bottom-0 max-xl:z-20 [@media(min-height:37.5rem)]:max-xl:sticky max-xl:order-last max-xl:rounded-b-xl max-xl:border-t max-xl:bg-card max-xl:px-4 max-xl:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-xl:pt-3 xl:shrink-0">
            <div className="flex flex-wrap items-center gap-2 max-[22.4375rem]:flex-col max-[22.4375rem]:items-stretch xl:justify-end">
              <div role="group" aria-label="File format" className="flex shrink-0 rounded-lg border bg-muted/50 p-0.5 max-[22.4375rem]:grid max-[22.4375rem]:grid-cols-3">
                {(["excel", "pdf", "csv"] as const).map(value => (
                  <button key={value} type="button" data-export-format={value} aria-pressed={format === value} disabled={exporting}
                    title={FORMATS[value].scope} onClick={() => {
                      setFormat(value);
                      setExportMessage(undefined);
                    }} className={cn("min-h-9 rounded-md px-2.5 touch:min-h-11 sm:px-3", toggleClass,
                      value === format ? "bg-primary/15 font-semibold text-foreground" : "text-muted-foreground hover:text-foreground")}>
                    {FORMATS[value].label}
                  </button>
                ))}
              </div>
              <Button type="button" className="min-w-fit px-3 touch:min-w-fit max-xl:flex-1 max-[23.6875rem]:px-2 max-[22.4375rem]:flex-none sm:px-4" onClick={() => void exportReport()} disabled={!canPreview || !result || exporting}>
                <Download aria-hidden="true" /> {exporting ? "Preparing…" : format === "pdf" ? "Print / Save PDF" : "Download " + FORMATS[format].label}
              </Button>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground xl:text-right">
              {format === "csv" ? `CSV includes ${sectionName(active)} only` : `${FORMATS[format].label} includes ${config.sections.length} ${config.sections.length === 1 ? "section" : "sections"}`}
              {format === "excel" && config.sections.some(section => section.display !== "table") && " · Chart data is exported as tables"}
            </p>
            {exportMessage && <p role={exportMessage.error ? "alert" : "status"} className={cn("mt-1 text-sm xl:text-right", exportMessage.error ? "text-destructive" : "text-muted-foreground")}>{exportMessage.text}</p>}
          </div>
        </header>

        <div role="group" aria-label="Report view" className="mx-4 mb-4 grid grid-cols-2 rounded-lg border bg-muted/50 p-0.5 xl:hidden">
          {(["preview", "setup"] as const).map(value => (
            <button key={value} type="button" data-report-pane={value} aria-pressed={pane === value} onClick={() => setPane(value)}
              className={cn("min-h-10 rounded-md touch:min-h-11", toggleClass,
                pane === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {value === "preview" ? "Preview" : "Settings"}
            </button>
          ))}
        </div>

        <div className="min-w-0 xl:grid xl:grid-cols-[22rem_minmax(0,1fr)]">
          <div data-pane="setup" className={cn("min-w-0 space-y-5 p-4 pt-0 max-[22.4375rem]:px-3 xl:border-r xl:p-5", pane !== "setup" && "max-xl:hidden")}>
            <ReportScope config={config} usesDates={usesDates} overdue={overdue} today={today} overdueDateError={overdueDateError}
              departments={departments} onChange={setConfig} onOverdueChange={changeOverdue} />

            <section aria-label="Section workspace" className="space-y-3 border-t pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 ref={sectionsHeading} tabIndex={-1} className="font-semibold outline-none">Sections</h3>
                  <p className="text-xs tabular-nums text-muted-foreground">{config.sections.length} of {REPORT_SECTION_LIMIT} sections</p>
                </div>
                <Button variant="outline" type="button" size="sm" disabled={config.sections.length >= REPORT_SECTION_LIMIT || addingSection}
                  onClick={() => setAddingSection(true)}><Plus aria-hidden="true" /> Add section</Button>
              </div>
              <SectionList sections={config.sections} activeId={activeId} report={preview.current?.report} onSelect={setActiveId}
                onChange={sections => setConfig({ ...config, sections: sections.map(withOverdueScope) })} onDuplicate={addSection} />
              {addingSection && <NewSectionForm datasets={datasets} dataset={active.dataset} onAdd={addSection} onCancel={() => setAddingSection(false)} />}
              <details id="report-settings" className="min-w-0 rounded-lg border [&[open]>summary>svg]:rotate-180" open={customizing}
                onToggle={event => setCustomizing(event.currentTarget.open)}>
                <summary className={summaryClass}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">Edit {sectionName(active)}</span>
                  <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </summary>
                <section aria-label="Selected section settings" className="border-t p-3 max-[23.6875rem]:px-2">
                  <SectionSettings key={active.id} section={active} datasets={datasets} dates={{ from: config.from, to: config.to }} change={changeSection} />
                </section>
              </details>
            </section>

            <TemplatesPanel config={config} template={templates.find(template => template.name === templateName)} disabled={!valid || exporting}
              usesDates={usesDates} update={saved.update} onSelect={setTemplateName} />
          </div>

          <div data-pane="preview" className={cn("min-w-0 p-4 pt-0 xl:p-5", pane !== "preview" && "max-xl:hidden")}>
            <section aria-label="Section preview" id="section-preview" className="flex min-h-44 min-w-0 flex-col gap-3 xl:sticky xl:top-44" aria-busy={preview.isLoading}>
              <h3 className="sr-only">Preview</h3>
              {config.sections.length > 1 && (
                <select aria-label="Section to preview" className={cn(selectClass, "xl:hidden")} value={activeId} onChange={event => setActiveId(event.target.value)}>
                  {config.sections.map((section, index) => <option key={section.id} value={section.id}>{index + 1}. {sectionName(section)}</option>)}
                </select>
              )}
              {preview.isLoading && <div className="space-y-3">
                <p role="status" className="text-sm text-muted-foreground">{shownSection ? "Updating preview…" : "Loading preview…"}</p>
                {!shownSection && <div aria-hidden="true" className="space-y-2">
                  <Skeleton className="h-6 w-40" />
                  <Skeleton className="h-56 w-full" />
                </div>}
              </div>}
              {!canPreview ? (
                <div className="space-y-2">
                  {invalidSection && <Button type="button" variant="outline" size="sm" onClick={() => {
                    setActiveId(invalidSection.id);
                    setCustomizing(true);
                    setPane("setup");
                  }}>Check dates for {sectionName(invalidSection)}</Button>}
                  <p className="text-sm text-muted-foreground">Fix the highlighted settings to see the preview.</p>
                  {!invalidSection && <Button type="button" variant="outline" size="sm" className="xl:hidden" onClick={() => setPane("setup")}>Go to settings</Button>}
                </div>
              ) : preview.current?.error ? (
                <div className="space-y-2">
                  <p role="alert" className="text-sm text-destructive">{preview.current.error}</p>
                  <Button type="button" variant="outline" size="sm" onClick={preview.retry}>Retry preview</Button>
                </div>
              ) : shownSection && (
                <div inert={preview.isLoading}>
                  <PaginatedReportPreview key={previewKeyFor(csvConfig)} title={config.title} section={shownSection} format="excel"
                    loadPage={page => requestReport(csvConfig, "preview", page)} />
                  {result?.rowCount === 0 && active.search.trim() && (
                    <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => {
                      if (isOverdueReport(active)) changeOverdue({ search: "" });
                      else changeSection({ ...active, search: "" });
                    }}>Clear search</Button>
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
