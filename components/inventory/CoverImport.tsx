"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { count } from "@/lib/format-count";
import { Button } from "@/components/ui/button";
import { useBatchTask } from "@/components/providers/BatchTaskProvider";
import { getCoverSummary, getTitlesWithoutCover, matchCoverFiles, queueCoverLookup, setBookCover } from "@/lib/actions/catalog";
import { MAX_COVER_FILES, reviewCoverFiles, type CoverFile } from "@/lib/cover-files";
import { downloadCsv } from "@/lib/download";
import { uploadCover } from "@/lib/upload-cover";

type Saved = "saved" | { error: string };
type Summary = { titles: number; missing: number; missingWithIsbn: number };

interface CoverImportProps { onBusyChange: (busy: boolean) => void; onSaved: () => void }

export function CoverImport({ onBusyChange, onSaved }: CoverImportProps) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [checked, setChecked] = useState(0);
  const [files, setFiles] = useState<CoverFile[]>([]);
  const [results, setResults] = useState<Map<File, Saved>>(new Map());
  const [replace, setReplace] = useState(false);
  const [working, setWorking] = useState<"" | "matching" | "saving" | "listing" | "looking">("");
  const [finished, setFinished] = useState({ done: 0, total: 0 });
  const { refreshJobs } = useBatchTask();

  useEffect(() => {
    let current = true;
    getCoverSummary(null).then((result) => { if (current && result.success) setSummary(result.data); }, () => {});
    return () => { current = false; };
  }, [checked]);

  const waiting = files.filter(({ file, match, error }) => !error && match && results.get(file) !== "saved" && (replace || !match.hasCover));
  const kept = replace ? 0 : files.filter(({ file, match, error }) => !error && match?.hasCover && !results.has(file)).length;
  const failed = [...results.values()].filter((result) => result !== "saved").length;
  const saved = results.size - failed;

  async function choose(list: FileList | null) {
    const chosen = [...(list ?? [])];
    setFiles([]);
    setResults(new Map());
    if (!chosen.length) return;
    if (chosen.length > MAX_COVER_FILES) {
      toast.error(`Choose at most ${MAX_COVER_FILES} images at a time.`);
      return;
    }
    setWorking("matching");
    try {
      const result = await matchCoverFiles({ names: chosen.map(({ name }) => name) });
      if (!result.success) throw new Error(result.error);
      setFiles(reviewCoverFiles(chosen, result.data.matches));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not match the file names.");
    } finally {
      setWorking("");
    }
  }

  async function save() {
    setWorking("saving");
    onBusyChange(true);
    const done = new Map(results);
    let saves = 0;
    for (const [index, { file, match }] of waiting.entries()) {
      setFinished({ done: index, total: waiting.length });
      try {
        const coverUrl = await uploadCover(file);
        const result = await setBookCover({ bookId: match!.bookId, coverUrl, replace });
        if (!result.success) throw new Error(result.error);
        done.set(file, "saved");
        saves++;
      } catch (error) {
        done.set(file, { error: error instanceof Error && error.message ? error.message : "Upload failed." });
      }
      setResults(new Map(done));
    }
    setWorking("");
    onBusyChange(false);
    if (saves) {
      toast.success(`${count(saves, "cover")} saved.`);
      setChecked((value) => value + 1);
      onSaved();
    }
  }

  async function downloadList() {
    setWorking("listing");
    try {
      downloadCsv("titles_without_covers.csv", await getTitlesWithoutCover());
    } catch {
      toast.error("Could not create the list.");
    } finally {
      setWorking("");
    }
  }

  async function lookUp() {
    setWorking("looking");
    try {
      const result = await queueCoverLookup(null);
      if (!result.success) throw new Error(result.error);
      toast.info(`Looking for covers for ${count(result.data.queued, "title")}. It keeps running when this panel is closed.`);
      await refreshJobs(result.data.jobId ?? undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start the lookup.");
    } finally {
      setWorking("");
    }
  }

  return (
    <div className="space-y-5 text-sm">
      <div className="space-y-1">
        <p className="font-medium">{summary ? `${summary.missing.toLocaleString()} of ${count(summary.titles, "title")} have no cover.` : "Counting covers…"}</p>
      </div>

      <section aria-label="Upload covers" className="space-y-3">
        <div>
          <h3 className="font-semibold">Upload cover photos</h3>
          <p className="text-muted-foreground">Use a copy’s accession number or the title’s ISBN as the filename, for example <span className="font-mono">4622.jpg</span>. Review the matched titles before saving.</p>
        </div>
        <label className="block space-y-1.5">
          <span className="font-medium">Choose cover images</span>
          <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" disabled={Boolean(working)} aria-describedby="cover-file-limits"
            onChange={(event) => void choose(event.target.files)}
            className="block w-full rounded-lg border p-2 file:mr-3 file:min-h-9 file:rounded-md file:border-0 file:bg-muted file:px-3 file:font-medium" />
        </label>
        <p id="cover-file-limits" className="text-xs text-muted-foreground">JPG, PNG, WEBP or GIF. Up to {MAX_COVER_FILES} images, 20 MB each.</p>
        <Button type="button" variant="link" className="min-h-10 px-0" disabled={Boolean(working)} onClick={() => void downloadList()}>
          {working === "listing" && <Loader2 className="animate-spin" />}Download list of titles with no cover
        </Button>
        {working === "matching" && <p role="status">Matching file names…</p>}

        {files.length > 0 && (
          <>
            <h4 className="font-semibold">Review cover matches</h4>
            <p role="status" className="font-medium">
              {results.size ? `${saved} saved${failed ? `, ${failed} failed` : ""}. ` : ""}
              {waiting.length ? `${waiting.length} ready to save.` : results.size ? "" : "Nothing to save."}
              {kept ? ` ${kept} already ${kept === 1 ? "has" : "have"} a cover.` : ""}
            </p>
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5">
              <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={replace} disabled={Boolean(working)} onChange={(event) => setReplace(event.target.checked)} />
              <span>Replace covers that are already there</span>
            </label>
            <ul className="divide-y rounded-lg border">
              {files.map(({ file, match, error }, index) => {
                const result = results.get(file);
                const problem = error ?? (result && result !== "saved" ? result.error : null);
                return (
                  <li key={index} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:justify-between sm:gap-3">
                    <span className="min-w-0 break-words font-medium">{file.name}</span>
                    <span className={problem ? "break-words text-destructive sm:text-right" : "break-words text-muted-foreground sm:text-right"}>
                      {problem ?? (result === "saved" ? `Saved: ${match?.title}` : match?.hasCover && !replace ? `Keeps its cover: ${match.title}` : `${match?.title} by ${match?.author}`)}
                    </span>
                  </li>
                );
              })}
            </ul>
            {working === "saving" && <progress className="h-2 w-full accent-primary" aria-label="Covers finished" max={finished.total} value={finished.done} />}
            <Button type="button" className="min-h-11 w-full" disabled={Boolean(working) || !waiting.length} onClick={() => void save()}>
              {working === "saving" ? "Saving…" : failed ? `Try again (${waiting.length})` : `Save ${count(waiting.length, "cover")}`}
            </Button>
          </>
        )}
      </section>

      <section aria-label="Find covers online" className="space-y-3 border-t pt-4">
        <div>
          <h3 className="font-semibold">Find covers online</h3>
          <p className="text-muted-foreground">
            Searches Google Books and Open Library by ISBN, so only titles with an ISBN can be searched
            {summary ? `: ${summary.missingWithIsbn.toLocaleString()} of the ${summary.missing.toLocaleString()} now` : ""}. Add an ISBN from a title&apos;s page. Up to 500 at a time.
          </p>
        </div>
        <Button type="button" variant="outline" className="h-11" disabled={Boolean(working) || !summary?.missingWithIsbn} onClick={() => void lookUp()}>
          {working === "looking" && <Loader2 className="animate-spin" />}Find missing covers
        </Button>
      </section>
    </div>
  );
}
