"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { QRPrinterModal } from "@/components/qr-printer-modal";
import { getLabelsByAccession, getLabelsForSelection } from "@/lib/actions/catalog";

type Selection = Extract<Awaited<ReturnType<typeof getLabelsForSelection>>, { success: true }>;
type Preview = { labels: Selection["labels"]; missing?: Selection["missing"] };
export type LabelRange = { first: string; last: string; copyIds?: string[] };

export function PrintLabelsByAccession({ range, onFindBook }: { range?: LabelRange; onFindBook?: () => void }) {
  const [selection, setSelection] = useState(range ? `${range.first}${range.last === range.first ? "" : `–${range.last}`}` : "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [importedIds, setImportedIds] = useState(range?.copyIds);

  async function find(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setPreview(null);
    setError("");
    try {
      const result = importedIds && range
        ? { ...await getLabelsByAccession(range.first, range.last, importedIds), missing: undefined }
        : await getLabelsForSelection(selection);
      if (result.success) setPreview(result);
      else setError(result.error);
    } catch {
      setError("Could not load the labels.");
    } finally {
      setLoading(false);
    }
  }

  const { labels, missing } = preview ?? {};
  return (
    <section aria-label="Print labels" className="space-y-4 text-sm">
      <div>
        <h3 className="font-semibold">Print QR labels</h3>
        <p className="text-muted-foreground">Print one label per copy, up to 200 at a time. Preview the copies before printing.</p>
        {onFindBook && (
          <p className="text-muted-foreground">
            Looking for an accession number?{" "}
            <button type="button" className="font-medium text-primary underline underline-offset-4" onClick={onFindBook}>Find a book in Inventory</button>
            {" "}and open Copies &amp; acquisition.
          </p>
        )}
      </div>
      {importedIds && <p className="font-medium">Preview the copies from this import. Editing the selection searches the whole inventory.</p>}
      <form onSubmit={find} className="space-y-3">
        <label htmlFor="qr-accession-selection" className="block font-medium">Accession numbers or ranges</label>
        <Textarea id="qr-accession-selection" rows={2} maxLength={8000} value={selection} disabled={loading}
          placeholder="3, 250-260, 4, 79, F-1203"
          aria-describedby="qr-selection-help"
          onChange={(event) => {
            setSelection(event.target.value);
            setImportedIds(undefined);
            setPreview(null);
            setError("");
          }} />
        <p id="qr-selection-help" className="text-muted-foreground">Separate entries with commas or new lines. A range also includes copies with a letter after the number, such as 6368a in 6360-6370. Include the ACC- prefix when it appears on the copy.</p>
        <Button type="submit" className="h-11" disabled={loading || !selection.trim()}>{loading ? "Finding…" : "Preview labels"}</Button>
      </form>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {labels && (
        <section aria-label="Label preview" className="space-y-2 border-t pt-3">
          <div role="status" className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">{labels.length ? `${labels.length} ${labels.length === 1 ? "copy" : "copies"} found.` : "No copies match this selection."}</p>
            {labels.length > 0 && <QRPrinterModal directPrint labels={labels} bookTitle="" triggerLabel={`Print ${labels.length} ${labels.length === 1 ? "label" : "labels"}`} />}
          </div>
          {missing && missing.count > 0 && (
            <p className="break-words text-muted-foreground" role="status">
              Not found or unavailable: {missing.examples.join(", ")}
              {missing.count > missing.examples.length ? ` and ${(missing.count - missing.examples.length).toLocaleString()} more` : ""}.
            </p>
          )}
          {labels.length > 0 && <ul aria-label="Copies to print" className="max-h-44 divide-y overflow-y-auto rounded-md border">
            {labels.map(({ qrString, accessionNumber, title }) => (
              <li key={qrString} className="flex flex-wrap gap-x-3 px-3 py-2">
                <span className="font-mono text-muted-foreground">{accessionNumber}</span>
                <span className="min-w-0 break-words">{title || "Untitled copy"}</span>
              </li>
            ))}
          </ul>}
        </section>
      )}
    </section>
  );
}
