"use client";

import { useId, useState, type ReactNode } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getBooksForExport, getCopyRecordsForExport } from "@/lib/actions/catalog";
import { AVAILABLE_BOOK_COLUMNS, exportJson, exportRows, saveRowsAsExcel, type ExportBook, type ExportRow } from "@/lib/catalog-export";
import { toCsv } from "@/lib/csv";
import { errorText } from "@/lib/action-error";
import { downloadCsv, downloadFile } from "@/lib/download";

export type ExportFilters = NonNullable<Parameters<typeof getBooksForExport>[0]>;

interface CatalogExportProps {
  filters: ExportFilters;
  filterSummary: string;
  onReport: (rows: ExportRow[], headers: string[]) => void;
  choice: ExportChoice;
  onChoiceChange: (choice: ExportChoice) => void;
  /** Shown in place of the download button when "QR labels" is chosen. */
  labels: ReactNode;
}

const EXPORT_CHOICES = [
  { id: "bundle", label: "Catalog with covers", description: "All active titles, all copy records, and available cover images in one ZIP." },
  { id: "books", label: "Book list", description: "One row per title, using your current Inventory filters." },
  { id: "copies", label: "Copy records", description: "One row per physical copy with its accession number. Includes archived titles. CSV." },
  { id: "covers", label: "Cover images", description: "Available cover image files in one ZIP." },
  { id: "labels", label: "QR labels", description: "One printable label per copy, by accession number or range, up to 200 at a time." },
] as const;

export type ExportChoice = (typeof EXPORT_CHOICES)[number]["id"];
type BookListFormat = "excel" | "csv" | "json";

export function CatalogExport({ filters, filterSummary, onReport, choice, onChoiceChange: setChoice, labels }: CatalogExportProps) {
  const choiceName = useId();
  const [format, setFormat] = useState<BookListFormat>("excel");
  const [columns, setColumns] = useState<string[]>(AVAILABLE_BOOK_COLUMNS.map(({ id }) => id));
  const [running, setRunning] = useState("");

  async function run(name: string, work: () => Promise<string | void>) {
    setRunning(name);
    try {
      const done = await work();
      if (done) toast.success(done);
    } catch (error) {
      toast.error(`${name} failed: ${errorText(error, "Please try again.")}`);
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
  async function requestCovers(includeManifest = false) {
    const response = await fetch(`/api/catalog/export/covers${includeManifest ? "?include=manifest" : ""}`);
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(result?.error || "The covers could not be downloaded.");
    }
    return response;
  }

  function warnAboutMissingCovers(response: Response) {
    const failed = Number(response.headers.get("X-Covers-Failed") ?? 0);
    if (failed) toast.warning(`${failed} ${failed === 1 ? "cover" : "covers"} could not be downloaded and ${failed === 1 ? "is" : "are"} not in the file.`);
  }

  const covers = () => run("Covers export", async () => {
    const response = await requestCovers();
    downloadFile("lumina_book_covers.zip", await response.blob());
    warnAboutMissingCovers(response);
    return "Covers downloaded.";
  });

  const bundle = () => run("Catalog download", async () => {
    const [{ default: JSZip }, XLSX, copyRecords, titles] = await Promise.all([
      import("jszip"), import("xlsx"), getCopyRecordsForExport(), getBooksForExport({ status: "ACTIVE" }),
    ]);
    const response = await requestCovers(true);
    const archive = await JSZip.loadAsync(await response.arrayBuffer());
    const manifest = archive.file("cover-index.json");
    if (!manifest) throw new Error("The cover download is missing its filename index.");
    const filenames: Record<string, string> = JSON.parse(await manifest.async("string"));
    const catalog = exportRows(titles as unknown as ExportBook[], AVAILABLE_BOOK_COLUMNS.map(({ id }) => id));
    const sheet = XLSX.utils.json_to_sheet(catalog.map((row, index) => ({
      ...row, "Cover filename": filenames[titles[index].id] ?? "",
    })), { header: [...AVAILABLE_BOOK_COLUMNS.map(({ label }) => label), "Cover filename"] });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Lumina Catalog");
    archive.file("catalog.xlsx", XLSX.write(workbook, { bookType: "xlsx", type: "array" }));
    archive.file("copy-records.csv", `\uFEFF${copyRecords}`);
    const register = XLSX.read(copyRecords, { type: "string", raw: true });
    const records = XLSX.utils.sheet_to_json(register.Sheets[register.SheetNames[0]], { header: 1 });
    const archiveBytes = await archive.generateAsync({ type: "arraybuffer" });
    downloadFile("lumina_catalog_with_covers.zip", archiveBytes, "application/zip");
    warnAboutMissingCovers(response);
    return `Downloaded ${titles.length} titles, ${Math.max(0, records.length - 1)} copy records, and ${Object.keys(filenames).length} covers.`;
  });

  const downloads = {
    bundle: [bundle, "Download catalog with covers"],
    books: [{ excel, csv, json }[format], "Download book list"],
    copies: [copies, "Download copy records"],
    covers: [covers, "Download cover images"],
  } as const;
  const [download, downloadLabel] = choice === "labels" ? [null, ""] : downloads[choice];
  const bookList = choice === "books";
  const disabled = Boolean(running) || (bookList && columns.length === 0);

  return (
    <section aria-label="Export options" className="space-y-4 text-sm">
      <fieldset disabled={Boolean(running)} className="space-y-2">
        <legend className="mb-2 text-base font-semibold">What do you want to download?</legend>
        {EXPORT_CHOICES.map(({ id, label, description }) => (
          <label key={id} className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 focus-within:ring-2 focus-within:ring-ring ${choice === id ? "border-primary bg-muted/60" : "hover:bg-muted/40"}`}>
            <input type="radio" name={choiceName} value={id} checked={choice === id}
              aria-labelledby={`${choiceName}-${id}-label`} aria-describedby={`${choiceName}-${id}-help`}
              onChange={() => setChoice(id)} className="mt-0.5 size-4 shrink-0 accent-primary" />
            <span className="min-w-0 space-y-0.5">
              <span id={`${choiceName}-${id}-label`} className="block font-medium">{label}</span>
              <span id={`${choiceName}-${id}-help`} className="block text-muted-foreground">{description}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {bookList && <section aria-label="Book list settings" className="space-y-3 border-t pt-3">
        <p className="break-words text-muted-foreground">{filterSummary}</p>
        <label className="flex flex-wrap items-center gap-2 font-medium">
          File format
          <select aria-label="Book list format" value={format} disabled={Boolean(running)}
            onChange={(event) => setFormat(event.target.value as BookListFormat)}
            className="h-10 rounded-md border bg-background px-3 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="excel">Excel (.xlsx)</option>
            <option value="csv">CSV (.csv)</option>
            <option value="json">JSON (.json)</option>
          </select>
        </label>
        {columns.length === 0 && <p role="alert" className="text-destructive">Choose at least one column.</p>}
        <details className="rounded-lg border px-3 py-1">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">Choose columns ({columns.length} of {AVAILABLE_BOOK_COLUMNS.length})</summary>
          <div className="flex gap-2 pb-2">
            <Button type="button" variant="outline" size="sm" disabled={Boolean(running)} onClick={() => setColumns(AVAILABLE_BOOK_COLUMNS.map(({ id }) => id))}>Select all</Button>
            <Button type="button" variant="outline" size="sm" disabled={Boolean(running)} onClick={() => setColumns([])}>Clear</Button>
          </div>
          <div className="grid grid-cols-2 pb-2 sm:grid-cols-3">
            {AVAILABLE_BOOK_COLUMNS.map(({ id, label }) => (
              <label key={id} className="flex min-h-10 cursor-pointer items-center gap-2">
                <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={columns.includes(id)} disabled={Boolean(running)}
                  onChange={() => setColumns((chosen) => chosen.includes(id) ? chosen.filter((column) => column !== id) : [...chosen, id])} />
                {label}
              </label>
            ))}
          </div>
        </details>
      </section>}

      {choice === "labels" ? <div className="border-t pt-3">{labels}</div> : <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        <Button type="button" className="h-auto min-h-11 w-full whitespace-normal py-2 sm:w-auto" disabled={disabled} onClick={() => void download?.()}>
          {running && running !== "Report preview" ? <Loader2 className="animate-spin" /> : <Download />}
          {running && running !== "Report preview" ? "Preparing download…" : downloadLabel}
        </Button>
        {bookList && (
          <Button type="button" variant="outline" className="min-h-11 w-full sm:w-auto" disabled={disabled} onClick={() => void report()}>
            {running === "Report preview" ? <Loader2 className="animate-spin" /> : null}
            Preview report
          </Button>
        )}
      </div>}
      {!bookList && choice !== "labels" && filterSummary && <p className="text-xs text-muted-foreground">Inventory filters apply only to the book list.</p>}
    </section>
  );
}
