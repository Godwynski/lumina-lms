"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { count } from "@/lib/format-count";
import { Button } from "@/components/ui/button";
import { useBatchTask } from "@/components/providers/BatchTaskProvider";
import { batchImportBooks, previewBatchImport, type ImportRowOutcome } from "@/lib/actions/catalog";
import {
  buildImportTemplateWorkbook, filterValidImportBooks, MAX_IMPORT_ROWS, parseImportRows, readImportSheet, unusedImportColumns,
  type ParsedBook,
} from "@/lib/catalog-import";
import { toCsv } from "@/lib/csv";
import { downloadCsv } from "@/lib/download";
import { parseRegisterJson, parseRegisterWorkbook, type RegisterParse } from "@/lib/register-import";
import { RegisterImport } from "./RegisterImport";
import { errorText } from "@/lib/action-error";
import type { LabelRange } from "./PrintLabelsByAccession";

interface ImportResult { imported: number; copiesAdded: number; rows: ImportRowOutcome[]; accessions?: LabelRange }

interface SpreadsheetImportProps {
  onBusyChange: (busy: boolean) => void;
  onSaved: () => void;
  onPrintLabels: (range: LabelRange) => void;
}

function RowList({ title, rows, tone = "", open = false }: { title: string; rows: { row: number; text: string }[]; tone?: string; open?: boolean }) {
  if (!rows.length) return null;
  return (
    <details open={open} className="rounded-lg border px-3 py-1">
      <summary className={`flex min-h-11 cursor-pointer items-center font-medium ${tone}`}>{title}</summary>
      <ul className="max-h-60 space-y-1 overflow-y-auto pb-2">
        {rows.map(({ row, text }) => <li key={`${row}-${text}`} className="break-words">Row {row}: {text}</li>)}
      </ul>
    </details>
  );
}

export function SpreadsheetImport({ onBusyChange, onSaved, onPrintLabels }: SpreadsheetImportProps) {
  const [file, setFile] = useState<File | null>(null);
  const [fileProblem, setFileProblem] = useState("");
  const [rows, setRows] = useState<ParsedBook[]>([]);
  const [unused, setUnused] = useState<string[]>([]);
  const [register, setRegister] = useState<RegisterParse | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [addCopies, setAddCopies] = useState(false);
  const [preview, setPreview] = useState<ImportRowOutcome[] | null>(null);
  const [checkFailed, setCheckFailed] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const parseId = useRef(0);
  const { refreshJobs } = useBatchTask();

  const ready = filterValidImportBooks(rows);
  const rejected = rows.filter(({ problems }) => problems?.length);
  const warned = ready.filter(({ warnings }) => warnings?.length);
  const overLimit = ready.length > MAX_IMPORT_ROWS;

  const changeBusy = (value: boolean) => { setBusy(value); onBusyChange(value); };

  useEffect(() => {
    const books = filterValidImportBooks(rows);
    setPreview(null);
    setCheckFailed("");
    if (!books.length || books.length > MAX_IMPORT_ROWS) return;
    let current = true;
    previewBatchImport(books, { addCopiesToDuplicates: addCopies }).then(
      (outcomes) => { if (current) setPreview(outcomes); },
      () => { if (current) setCheckFailed("Could not compare the file with the catalog."); },
    );
    return () => { current = false; };
  }, [rows, addCopies, attempt]);

  function clear() {
    parseId.current++;
    setFile(null);
    setFileProblem("");
    setRows([]);
    setUnused([]);
    setRegister(null);
    setResult(null);
    setIsParsing(false);
  }

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    clear();
    // A read still running for an older file is ignored when it finishes.
    const id = parseId.current;
    const current = () => id === parseId.current;
    const fail = (message: string) => { if (current()) { clear(); setFileProblem(`${chosen.name}: ${message}`); } };
    setFile(chosen);
    setIsParsing(true);

    const type = chosen.name.split(".").pop()?.toLowerCase();
    if (!["json", "csv", "xlsx", "xls"].includes(type ?? "")) return fail("Unsupported file format. Choose an Excel, CSV or JSON file.");
    try {
      let books: ParsedBook[];
      let ignored: string[];
      let detectedRegister: RegisterParse | null;
      if (type === "json") {
        const parsed: unknown = JSON.parse(await readFile(chosen, "text") as string);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        if (list.some((row) => !row || typeof row !== "object" || Array.isArray(row))) {
          return fail("JSON rows must be objects with named fields.");
        }
        detectedRegister = parseRegisterJson(list);
        books = detectedRegister ? [] : parseImportRows(list);
        ignored = detectedRegister ? [] : unusedImportColumns(list);
      } else {
        const XLSX = await import("xlsx");
        const data = new Uint8Array(await readFile(chosen, "buffer") as ArrayBuffer);
        if (!current()) return;
        const workbook = XLSX.read(data, { type: "array", cellDates: true, ...(type === "csv" ? { raw: true, codepage: 65001 } : {}) });
        detectedRegister = parseRegisterWorkbook(XLSX, workbook);
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        ({ books, unused: ignored } = !detectedRegister && sheet ? readImportSheet(XLSX, sheet) : { books: [], unused: [] });
        if (!detectedRegister) ignored = [...ignored, ...workbook.SheetNames.slice(1).filter((name) => workbook.Sheets[name]?.["!ref"]).map((name) => `the whole sheet "${name}"`)];
      }
      if (!current()) return;
      if (detectedRegister) {
        if (detectedRegister.totalRows === 0) return fail("The register has no rows below its headings.");
        setRegister(detectedRegister);
        setIsParsing(false);
        return;
      }
      if (!books.length) return fail("The file appears to be empty.");
      if (!filterValidImportBooks(books).length && !books.some(({ acquisitionError }) => acquisitionError)) {
        return fail("No rows with both a title and an author were found.");
      }
      setRows(books);
      setUnused(ignored);
      setIsParsing(false);
    } catch (error) {
      fail(error instanceof SyntaxError ? "The JSON in this file is not valid." : errorText(error, "This file could not be read. Check that it is an Excel, CSV or JSON file."));
    }
  }

  async function downloadTemplate() {
    try {
      const XLSX = await import("xlsx");
      XLSX.writeFile(buildImportTemplateWorkbook(XLSX), "lumina_import_template.xlsx");
      toast.success("Import template downloaded!");
    } catch (error) {
      toast.error(`Template download failed: ${errorText(error, "Try again.")}`);
    }
  }

  async function save() {
    changeBusy(true);
    try {
      const saved = await batchImportBooks(ready, { addCopiesToDuplicates: addCopies });
      if (!saved.success) throw new Error(saved.error);
      setResult(saved);
      toast.success(`Import complete! Created ${count(saved.imported, "book")}, added ${count(saved.copiesAdded, "copy", "copies")}.`);
      onSaved();
      await refreshJobs(saved.enrichmentJobId);
    } catch (error) {
      toast.error(`Import failed: ${errorText(error, "Try again.")}`);
    } finally {
      changeBusy(false);
    }
  }

  const outcomes = result?.rows ?? preview;
  const skipped = [
    ...rejected.map(({ rowNumber, title, author, isbn, problems }) => ({ row: rowNumber, title, author, isbn, reason: problems!.join("; ") })),
    ...(outcomes ?? []).filter(({ outcome }) => outcome === "skipped"),
  ].sort((a, b) => a.row - b.row);
  const newTitles = outcomes?.filter(({ outcome }) => outcome === "new").length ?? 0;
  const copies = outcomes?.reduce((sum, row) => sum + row.copies, 0) ?? 0;

  const downloadSkipped = () => downloadCsv("rows_not_imported.csv",
    toCsv(["Row", "Title", "Author", "ISBN", "Reason"], skipped.map(({ row, title, author, isbn, reason }) => [row, title, author, isbn, reason])));
  const skippedButton = skipped.length > 0 && (
    <Button type="button" variant="outline" className="h-auto min-h-11 w-full whitespace-normal py-2" onClick={downloadSkipped}>Download {count(skipped.length, "row")} not imported</Button>
  );
  const totals = (entries: [string, number][]) => (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className={`text-lg font-semibold tabular-nums ${!result ? "" : label === "Not imported" ? "text-amber-800" : "text-emerald-800"}`}>{value.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-2 text-muted-foreground">
        <p>Nothing is saved until you review the file and press Import. Two kinds of file work:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li><span className="font-medium text-foreground">Title list:</span> one row per title with Title and Author, up to {MAX_IMPORT_ROWS} rows. Copies get automatic accession numbers.</li>
          <li><span className="font-medium text-foreground">Accession register:</span> one row per physical copy with its own accession number. Any number of rows.</li>
        </ul>
        <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal text-foreground" onClick={() => void downloadTemplate()}><Download className="text-primary" /> Download title list template</Button>
      </div>

      <div className="relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center focus-within:ring-2 focus-within:ring-primary hover:border-primary/40">
        <input
          type="file"
          aria-label="Choose JSON, CSV or Excel file"
          accept=".json,.csv,.xlsx,.xls"
          className="absolute inset-0 cursor-pointer opacity-0"
          disabled={isParsing || busy}
          onChange={(event) => {
            void choose(event.target.files?.[0]);
            // Choosing the same file again after fixing it must work too.
            event.target.value = "";
          }}
        />
        {isParsing ? <><Loader2 className="mb-2 size-7 animate-spin text-primary" /><p className="font-medium">Reading file…</p></>
          : file ? (
            <>
              <FileSpreadsheet className="mb-2 size-7 text-primary" />
              <p className="max-w-full break-words font-medium">{file.name}</p>
              <p className="text-muted-foreground">{register ? `${register.totalRows.toLocaleString()} register rows` : count(rows.length, "row")}. Click to choose another file.</p>
              <Button type="button" variant="link" className="relative text-destructive" disabled={busy} onClick={clear}>Remove file</Button>
            </>
          ) : (
            <>
              <Upload className="mb-2 size-7 text-muted-foreground" />
              <p className="font-medium">Choose an Excel, CSV or JSON file</p>
              <p className="text-muted-foreground">Click here or drop a file.</p>
            </>
          )}
      </div>
      {fileProblem && <p role="alert" className="break-words font-medium text-destructive">{fileProblem}</p>}

      {register && file && <RegisterImport fileName={file.name} register={register} onBusyChange={changeBusy} onSaved={onSaved} />}

      {rows.length > 0 && !result && (
        <section aria-label="Check before importing" className="space-y-3">
          <h3 className="font-semibold">Check before importing</h3>
          {overLimit ? (
            <p role="alert" className="text-destructive">
              This file has {count(ready.length, "row")}; the limit is {MAX_IMPORT_ROWS} per import. Split it into smaller files, or add an accession number column to import it as a register.
            </p>
          ) : checkFailed ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
              <p>{checkFailed}</p>
              <Button type="button" variant="outline" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>
            </div>
          ) : ready.length > 0 && !preview ? <p role="status">Comparing with the catalog…</p> : null}

          {outcomes && totals([["New titles", newTitles], ["Copies to add", copies],
            ["Already there", outcomes.filter(({ outcome }) => outcome === "skipped").length], ["Cannot import", rejected.length]])}

          <RowList open title={`Cannot import (${rejected.length})`} tone="text-destructive" rows={rejected.map(({ rowNumber, title, problems }) => ({ row: rowNumber, text: `${title ? `${title}: ` : ""}${problems!.join("; ")}` }))} />
          <RowList title={`Will be changed (${warned.length})`} tone="text-amber-800" rows={warned.map(({ rowNumber, title, warnings }) => ({ row: rowNumber, text: `${title}: ${warnings!.join("; ")}` }))} />
          <RowList title="Will not be added" rows={(preview ?? []).filter(({ outcome }) => outcome === "skipped").map(({ row, title, reason }) => ({ row, text: `${title}. ${reason}` }))} />
          <RowList title="Will be added" rows={(preview ?? []).filter(({ outcome }) => outcome !== "skipped").map(({ row, title, author, copies: added, reason }) => ({ row, text: `${title} by ${author}, ${count(added, "copy", "copies")}. ${reason}` }))} />
          {unused.length > 0 && <p className="break-words text-amber-800">Not used: {unused.join(", ")}.</p>}

          <label className="flex min-h-10 cursor-pointer items-center gap-2.5">
            <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={addCopies} disabled={busy} onChange={(event) => setAddCopies(event.target.checked)} />
            <span>Also add copies to titles that are already in the catalog</span>
          </label>
          <Button type="button" className="h-auto min-h-11 w-full whitespace-normal py-2" disabled={busy || !preview || (!newTitles && !copies)} onClick={() => void save()}>
            {busy ? <><Loader2 className="animate-spin" /> Importing…</>
              : preview && !newTitles && !copies ? "Nothing new to import"
                : preview ? `Import ${count(newTitles, "new title")} and ${count(copies, "copy", "copies")}` : "Import"}
          </Button>
          {skippedButton}
        </section>
      )}

      {result && (
        <section aria-label="Import finished" className="space-y-3">
          <h3 role="status" className="font-semibold text-emerald-800">Import finished</h3>
          {totals([["New titles", result.imported], ["Copies added", result.copiesAdded], ["Not imported", skipped.length]])}
          {result.accessions && (
            <div className="space-y-2">
              <p>New accession numbers: {result.accessions.first} to {result.accessions.last}</p>
              <Button type="button" variant="outline" className="h-auto min-h-11 w-full whitespace-normal py-2" onClick={() => onPrintLabels(result.accessions!)}>Print QR labels for these copies</Button>
            </div>
          )}
          <RowList title={`Not imported (${skipped.length})`} rows={skipped.map(({ row, title, reason }) => ({ row, text: `${title ? `${title}. ` : ""}${reason}` }))} />
          {skippedButton}
        </section>
      )}
    </div>
  );
}

function readFile(file: File, as: "text" | "buffer") {
  return new Promise<string | ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result!);
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    if (as === "text") reader.readAsText(file);
    else reader.readAsArrayBuffer(file);
  });
}
