"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSavedRegisterCopies, importRegisterBatch } from "@/lib/actions/catalog";
import {
  buildReviewWorkbook, compareWithSaved, planRegisterBatches, withoutFlagged,
  type RegisterParse, type SavedCopy,
} from "@/lib/register-import";

interface RegisterImportProps {
  fileName: string;
  register: RegisterParse;
  onBusyChange: (busy: boolean) => void;
  onSaved: () => void;
}

const count = (value: number, noun: string, plural = `${noun}s`) => `${value.toLocaleString()} ${value === 1 ? noun : plural}`;

export function RegisterImport({ fileName, register, onBusyChange, onSaved }: RegisterImportProps) {
  const [saved, setSaved] = useState<SavedCopy[] | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [holdBack, setHoldBack] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; titles: number; copies: number } | null>(null);
  const [outcome, setOutcome] = useState<"saving" | "done" | string>("");
  const busy = outcome === "saving";

  useEffect(() => {
    let current = true;
    getSavedRegisterCopies().then(
      (copies) => { if (current) { setSaved(copies); setCheckFailed(false); } },
      () => { if (current) setCheckFailed(true); },
    );
    return () => { current = false; };
  }, [attempt]);

  const review = useMemo(() => saved && compareWithSaved(register, saved), [register, saved]);
  const ready = useMemo(() => review ? (holdBack ? withoutFlagged(review.titles) : review.titles) : [], [review, holdBack]);
  const flagged = useMemo(() => review ? review.titles.flatMap(({ copies }) => copies).filter((copy) => copy.flags.length) : [], [review]);
  const copies = ready.reduce((sum, title) => sum + title.copies.length, 0);
  const reasons = useMemo(() => {
    const totals = new Map<string, { rows: number; blocked: boolean }>();
    const add = (reason: string, blocked: boolean) => {
      const label = reason.split(/[:;]| is already used| is spelled/)[0];
      totals.set(label, { rows: (totals.get(label)?.rows ?? 0) + 1, blocked });
    };
    review?.blocked.forEach((row) => row.reasons.forEach((reason) => add(reason, true)));
    flagged.forEach((copy) => copy.flags.forEach((flag) => add(flag, false)));
    return [...totals].sort((a, b) => Number(b[1].blocked) - Number(a[1].blocked) || b[1].rows - a[1].rows);
  }, [review, flagged]);

  async function downloadReview() {
    if (!review) return;
    try {
      const XLSX = await import("xlsx");
      XLSX.writeFile(buildReviewWorkbook(XLSX, [
        ...review.blocked,
        ...flagged.map(({ row, flags }) => ({ row, reasons: flags })),
      ]), "register_needs_review.xlsx");
    } catch {
      toast.error("Could not create the review file.");
    }
  }

  async function save() {
    const batches = planRegisterBatches(ready);
    const total = { done: 0, total: batches.length, titles: 0, copies: 0 };
    setProgress({ ...total });
    setOutcome("saving");
    onBusyChange(true);
    let failure = "";
    for (const [index, titles] of batches.entries()) {
      try {
        const result = await importRegisterBatch({
          fileName, batch: index + 1, batches: batches.length,
          titles: titles.map((title) => ({
            book: title.book,
            copies: title.copies.map(({ accession_number, section, location, call_number, author_number }) =>
              ({ accession_number, section, location, call_number, author_number })),
          })),
        });
        if (!result.success || !result.data) throw new Error(result.error);
        total.done++;
        total.titles += result.data.titles;
        total.copies += result.data.copies;
        setProgress({ ...total });
      } catch (error) {
        failure = error instanceof Error && error.message ? error.message : "The connection failed.";
        break;
      }
    }
    setOutcome(failure || "done");
    onBusyChange(false);
    onSaved();
    // Seen even when another tab of this panel is open.
    if (failure) toast.error(failure);
    else toast.success(`Register imported: ${count(total.copies, "copy", "copies")} saved.`);
    if (failure) setAttempt((value) => value + 1);
  }

  return (
    <section aria-label="Register import" className="space-y-4 rounded-2xl border bg-muted/10 p-4 text-sm">
      <div>
        <h3 className="font-semibold">Accession register found</h3>
        <p className="text-muted-foreground">
          {register.sheets.map(({ name, rows }) => `${name} (${count(rows, "row")})`).join(", ")}
        </p>
        {register.skippedSheets.length > 0 && <p className="text-muted-foreground">Skipped, no accession column: {register.skippedSheets.join(", ")}</p>}
      </div>

      {checkFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <p>Could not check which accession numbers are already saved.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>Try again</Button>
        </div>
      )}
      {!review && !checkFailed && <p role="status">Checking saved accession numbers…</p>}

      {review && outcome !== "done" && (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[["Titles", ready.length], ["Copies to save", copies], ["Already saved", review.alreadySaved],
              ["Will not import", review.blocked.length]].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{value.toLocaleString()}</dd>
              </div>
            ))}
          </dl>

          {reasons.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-medium">Needs review</h4>
                <Button type="button" variant="outline" size="sm" className="max-sm:h-10" onClick={downloadReview}>Download needs review</Button>
              </div>
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {reasons.map(([reason, { rows, blocked }]) => (
                  <li key={reason} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">{reason}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{count(rows, "row")}, {blocked ? "not imported" : "flagged"}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {flagged.length > 0 && (
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5">
              <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={holdBack} disabled={busy} onChange={(event) => setHoldBack(event.target.checked)} />
              <span>Hold back the {count(flagged.length, "flagged row")}</span>
            </label>
          )}
        </>
      )}

      {progress && (
        <div className="space-y-1">
          <progress className="h-2 w-full accent-primary" aria-label="Import progress" max={progress.total} value={progress.done} />
          <p role="status">
            {outcome === "done" ? "Import finished. " : ""}
            Batch {progress.done} of {progress.total}: {count(progress.titles, "title")} and {count(progress.copies, "copy", "copies")} saved.
          </p>
        </div>
      )}
      {outcome && outcome !== "done" && !busy && (
        <p role="alert" className="text-destructive">{outcome} Earlier batches are saved. Import again to continue from here.</p>
      )}
      {review && outcome !== "done" && (
        <Button type="button" className="min-h-11 w-full" disabled={busy || !copies} onClick={() => void save()}>
          {busy ? "Saving…" : copies ? `Import ${count(copies, "copy", "copies")}` : "Nothing new to import"}
        </Button>
      )}
      {review && outcome === "done" && reasons.length > 0 && (
        <Button type="button" variant="outline" onClick={downloadReview}>Download needs review</Button>
      )}
    </section>
  );
}
