import { useEffect, useRef, useState } from "react";
import { CompactPagination } from "@/components/ui/compact-pagination";
import type { requestReport } from "@/lib/actions/reports";
import { errorText } from "@/lib/action-error";
import { REPORT_PREVIEW_ROWS, type ReportOutput, type ReportResult, type ReportResultSection } from "@/lib/report-builder";

function ReportChart({ section, interactive }: { section: ReportResultSection; interactive: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  // Drawn at its real width so labels stay readable on phones; print keeps the fixed size.
  const [size, setSize] = useState(590);
  useEffect(() => {
    if (!interactive || !svg.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setSize(Math.max(240, Math.round(entry.contentRect.width)));
    });
    observer.observe(svg.current);
    return () => observer.disconnect();
  }, [interactive]);
  const left = 40;
  const top = 16;
  const width = size - left - 24;
  const height = 160;
  const maximum = Math.max(4, Math.ceil(Math.max(...section.rows.map(row => Number(row[1]))) / 4) * 4);
  const spacing = width / section.rows.length;
  const points = section.rows.map(([label, value], index) => ({
    label: String(label), value: Number(value),
    x: left + spacing * (index + 0.5),
    y: top + height * (1 - Number(value) / maximum),
  }));
  const labelsEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(width / 90))));

  return (
    <svg ref={svg} role="img" aria-label={section.title} viewBox={`0 0 ${size} 218`} className="w-full overflow-visible text-primary print:text-[#1f3658]">
      {[0, 1, 2, 3, 4].map(tick => {
        const y = top + height * (1 - tick / 4);
        return <g key={tick}>
          <line x1={left} x2={left + width} y1={y} y2={y} className="stroke-border print:stroke-gray-300" />
          <text x={left - 8} y={y + 4} textAnchor="end" className="fill-muted-foreground text-[11px] print:fill-gray-700">{maximum * tick / 4}</text>
        </g>;
      })}
      {section.display === "line" && (
        <polyline fill="none" stroke="currentColor" strokeWidth="2" points={points.map(({ x, y }) => `${x},${y}`).join(" ")} />
      )}
      {points.map(({ label, value, x, y }, index) => {
        const barWidth = Math.min(36, spacing * 0.66);
        return <g key={label}>
          <title>{label} · {value.toLocaleString()}</title>
          {interactive && <rect x={x - spacing / 2} y={top} width={spacing} height={height} fill="transparent" />}
          {section.display === "bar"
            ? <rect x={x - barWidth / 2} y={y} width={barWidth} height={top + height - y} rx="1" fill="currentColor" />
            : points.length <= 48 && <circle cx={x} cy={y} r="3" fill="currentColor" />}
          {index % labelsEvery === 0 && (
            <text x={x} y={top + height + 20} textAnchor="middle" className="fill-muted-foreground text-[11px] print:fill-gray-700">
              {label.length > 13 ? label.slice(0, 12) + "…" : label}
            </text>
          )}
        </g>;
      })}
    </svg>
  );
}

function ReportTable({ section, rows, interactive }: {
  section: ReportResultSection;
  rows: ReportResultSection["rows"];
  interactive: boolean;
}) {
  const wide = interactive && section.headers.length > 3;
  return (
    <>
      {wide && <p className="mb-2 text-xs text-muted-foreground sm:hidden">Swipe sideways to see all columns.</p>}
      <div role={interactive ? "region" : undefined} aria-label={interactive ? `${section.title} table` : undefined}
        tabIndex={interactive ? 0 : undefined}
        className="overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-ring print:overflow-visible print:rounded-none">
        <table aria-label={section.title} className={`w-full border-collapse text-left tabular-nums ${interactive ? "text-xs sm:text-sm" : "text-xs"}${wide ? " min-w-[34rem]" : ""}`}>
          <thead className="bg-muted/65 print:table-header-group">
            <tr>{section.headers.map((header, index) => <th key={header} scope="col"
              className={`px-3 py-2 font-semibold print:px-1.5${interactive ? " whitespace-nowrap text-xs" : ""}${wide && index === 0 ? " sticky left-0 border-r bg-muted" : ""}`}>{header}</th>)}</tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row, index) => (
              <tr key={index} className="print:break-inside-avoid">
                {row.map((cell, col) => (
                  <td key={col} className={`px-3 py-2 print:break-words print:px-1.5${interactive && !(wide && col === 0) && String(cell ?? "").length <= 16 ? " whitespace-nowrap" : ""}${wide && col === 0 ? " sticky left-0 max-w-40 break-words border-r bg-card" : ""}`}>
                    {cell ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function ReportPreview({ report, format, sample = true }: { report: ReportResult; format: ReportOutput; sample?: boolean }) {
  const SectionHeading = sample ? "h4" : "h3";
  return (
    <div className="min-w-0 space-y-5 bg-card print:bg-white print:text-black">
      {!sample && format === "pdf" && <h2 className="border-b pb-3 text-xl font-semibold tracking-tight">{report.title}</h2>}
      {report.sections.map(section => {
        const chart = format !== "csv" && section.display !== "table";
        const { rows } = section;
        return (
          <section key={section.id} className="min-w-0 space-y-2">
            <div className="print:break-after-avoid">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <SectionHeading className="font-semibold">{section.title}</SectionHeading>
                {sample && <span className="text-xs tabular-nums text-muted-foreground">
                  {section.rowCount.toLocaleString()} {chart ? (section.rowCount === 1 ? "data point" : "data points") : (section.rowCount === 1 ? "row" : "rows")}
                </span>}
              </div>
              <p className="break-words text-xs text-muted-foreground print:text-gray-700">{section.scope}</p>
            </div>
            {!section.rows.length ? (
              <p className={sample ? "rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground" : "py-3 text-sm text-muted-foreground"}>No rows match these filters.</p>
            ) : chart ? (
              <>
                <div className="print:break-inside-avoid"><ReportChart section={section} interactive={sample} /></div>
                {sample && (
                  <details data-chart-data>
                    <summary className="min-h-10 touch:min-h-11 cursor-pointer rounded px-1 py-2 touch:py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">View as table</summary>
                    <ReportTable section={section} rows={rows} interactive />
                  </details>
                )}
              </>
            ) : <ReportTable section={section} rows={rows} interactive={sample} />}
          </section>
        );
      })}
    </div>
  );
}

export function PaginatedReportPreview({ title, section, format, loadPage }: {
  title: string;
  section: ReportResultSection;
  format: ReportOutput;
  loadPage: (page: number) => ReturnType<typeof requestReport>;
}) {
  const [localPage, setLocalPage] = useState(1);
  const [loadedSection, setLoadedSection] = useState<ReportResultSection>();
  const [loadingPage, setLoadingPage] = useState<number>();
  const [error, setError] = useState<string>();
  const currentSection = loadedSection ?? section;
  const chart = format !== "csv" && section.display !== "table";
  const page = currentSection.previewPage ?? localPage;
  const rows = chart ? section.rows : currentSection.previewPage === undefined
    ? section.rows.slice((page - 1) * REPORT_PREVIEW_ROWS, page * REPORT_PREVIEW_ROWS)
    : currentSection.rows;

  async function changePage(next: number) {
    if (currentSection.previewPage === undefined) {
      setLocalPage(next);
      return;
    }

    setLoadingPage(next);
    setError(undefined);
    try {
      const response = await loadPage(next);
      if (!response.success) throw new Error(response.error);
      setLoadedSection(response.report.sections[0]);
    } catch (cause) {
      setError(errorText(cause, "Could not load this page. Try again."));
    } finally {
      setLoadingPage(undefined);
    }
  }

  return (
    <div className="space-y-3" aria-busy={loadingPage !== undefined}>
      <ReportPreview format={format} report={{ title, sections: [{ ...currentSection, display: section.display, rows }] }} />
      {!chart && currentSection.rowCount > REPORT_PREVIEW_ROWS && (
        <div className="space-y-2 border-t pt-2">
          <CompactPagination page={page} totalItems={currentSection.rowCount} pageSize={REPORT_PREVIEW_ROWS}
            itemLabel="rows" disabled={loadingPage !== undefined} onPageChange={next => void changePage(next)} />
          <p className="text-xs text-muted-foreground">The export includes all {currentSection.rowCount.toLocaleString()} matching rows for this section.</p>
        </div>
      )}
      {loadingPage !== undefined && <p role="status" className="text-sm text-muted-foreground">Loading page {loadingPage}…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
