"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getBooksForExport, getCopyRecordsForExport } from "@/lib/actions/catalog";
import { AVAILABLE_BOOK_COLUMNS, exportJson, exportRows, saveRowsAsExcel, type ExportBook, type ExportRow } from "@/lib/catalog-export";
import { toCsv } from "@/lib/csv";
import { downloadCsv, downloadFile } from "@/lib/download";

export type ExportFilters = NonNullable<Parameters<typeof getBooksForExport>[0]>;

interface CatalogExportProps {
  filters: ExportFilters;
  filterSummary: string;
  onReport: (rows: ExportRow[], headers: string[]) => void;
}

export function CatalogExport({ filters, filterSummary, onReport }: CatalogExportProps) {
  const [columns, setColumns] = useState<string[]>(AVAILABLE_BOOK_COLUMNS.map(({ id }) => id));
  const [running, setRunning] = useState("");

  async function run(name: string, work: () => Promise<string | void>) {
    setRunning(name);
    try {
      const done = await work();
      if (done) toast.success(done);
    } catch (error) {
      toast.error(`${name} failed: ${error instanceof Error ? error.message : "Please try again."}`);
    } finally {
      setRunning("");
    }
  }

  const books = async () => (await getBooksForExport(filters)) as unknown as ExportBook[];
  const headers = AVAILABLE_BOOK_COLUMNS.filter(({ id }) => columns.includes(id)).map(({ label }) => label);

  const excel = () => run("Excel export", async () => {
    await saveRowsAsExcel(exportRows(await books(), columns));
    return "Catalog exported to Excel successfully!";
  });
  const csv = () => run("CSV export", async () => {
    const rows = exportRows(await books(), columns);
    downloadCsv("lumina_catalog_export.csv", toCsv(headers, rows.map((row) => headers.map((header) => row[header]))));
    return "Catalog exported to CSV successfully!";
  });
  const json = () => run("JSON export", async () => {
    downloadFile("lumina_catalog_export.json", JSON.stringify(exportJson(await books(), columns), null, 2), "application/json;charset=utf-8");
    return "Catalog exported to JSON successfully!";
  });
  const report = () => run("Report preview", async () => onReport(exportRows(await books(), columns), headers));
  const copies = () => run("Copy records export", async () => {
    downloadCsv("lumina_copy_records.csv", await getCopyRecordsForExport());
    return "Copy records exported to CSV.";
  });
  const covers = () => run("Covers export", async () => {
    const response = await fetch("/api/catalog/export/covers");
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(result?.error || "The covers could not be downloaded.");
    }
    downloadFile("lumina_book_covers.zip", await response.blob());
    const failed = Number(response.headers.get("X-Covers-Failed") ?? 0);
    if (failed) toast.warning(`${failed} ${failed === 1 ? "cover" : "covers"} could not be downloaded and ${failed === 1 ? "is" : "are"} not in the file.`);
    return "Covers downloaded.";
  });

  const button = (label: string, name: string, onClick: () => void, needsColumns = true) => (
    <Button type="button" variant="outline" className="h-11 justify-start gap-2" onClick={onClick}
      disabled={Boolean(running) || (needsColumns && columns.length === 0)}>
      {running === name ? <Loader2 className="animate-spin" /> : <Download className="text-primary" />}
      {label}
    </Button>
  );

  return (
    <div className="space-y-5 text-sm">
      <section aria-label="Catalog list" className="space-y-3">
        <div>
          <h3 className="font-semibold">Catalog list</h3>
          <p className="text-muted-foreground">One row per title, using the filters on the Inventory page.</p>
          <p className="mt-1 break-words text-xs text-muted-foreground">{filterSummary}</p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {button("Excel file", "Excel export", excel)}
          {button("CSV file", "CSV export", csv)}
          {button("JSON file", "JSON export", json)}
          {button("Preview report", "Report preview", report)}
        </div>
        {columns.length === 0 && <p role="alert" className="text-destructive">Choose at least one column.</p>}
        <details className="rounded-lg border px-3 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">Choose columns ({columns.length} of {AVAILABLE_BOOK_COLUMNS.length})</summary>
          <div className="flex gap-2 pb-2">
            <Button type="button" variant="outline" size="sm" className="max-sm:h-10" onClick={() => setColumns(AVAILABLE_BOOK_COLUMNS.map(({ id }) => id))}>Select all</Button>
            <Button type="button" variant="outline" size="sm" className="max-sm:h-10" onClick={() => setColumns([])}>Clear</Button>
          </div>
          <div className="grid grid-cols-2 pb-2 sm:grid-cols-3">
            {AVAILABLE_BOOK_COLUMNS.map(({ id, label }) => (
              <label key={id} className="flex min-h-10 cursor-pointer items-center gap-2">
                <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={columns.includes(id)}
                  onChange={() => setColumns((chosen) => chosen.includes(id) ? chosen.filter((column) => column !== id) : [...chosen, id])} />
                {label}
              </label>
            ))}
          </div>
        </details>
      </section>

      <section aria-label="Other downloads" className="space-y-3 border-t pt-4">
        <div>
          <h3 className="font-semibold">Whole collection</h3>
          <p className="text-muted-foreground">Copy records have one row per accession number, archived titles included. Covers have one image per visible title that has one. Filters do not apply.</p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {button("Copy records (CSV)", "Copy records export", copies, false)}
          {button("Covers (ZIP)", "Covers export", covers, false)}
        </div>
      </section>
    </div>
  );
}
