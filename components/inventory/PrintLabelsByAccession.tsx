"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QRPrinterModal } from "@/components/qr-printer-modal";
import { getLabelsByAccession } from "@/lib/actions/catalog";

type Labels = Extract<Awaited<ReturnType<typeof getLabelsByAccession>>, { success: true }>["labels"];

export function PrintLabelsByAccession() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [labels, setLabels] = useState<Labels | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function find(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setLabels(null);
    setError("");
    try {
      const result = await getLabelsByAccession(from, to || from);
      if (result.success) setLabels(result.labels);
      else setError(result.error);
    } catch {
      setError("Could not load the labels.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Print labels" className="space-y-3 rounded-2xl border border-border/10 bg-muted/10 p-4 text-sm">
      <div>
        <h3 className="font-semibold">Print QR labels</h3>
        <p className="text-xs text-muted-foreground">By accession number, up to 200 at a time.</p>
      </div>
      <form onSubmit={find} className="flex flex-wrap items-end gap-2">
        {([["First", from, setFrom], ["Last", to, setTo]] as const).map(([label, value, set]) => (
          <label key={label} className="min-w-28 flex-1 space-y-1 text-xs font-medium">
            <span>{label} accession number</span>
            <Input className="h-11" maxLength={16} value={value} disabled={loading}
              onChange={(event) => { set(event.target.value); setLabels(null); setError(""); }} />
          </label>
        ))}
        <Button type="submit" variant="outline" className="h-11" disabled={loading || !from.trim()}>{loading ? "Finding…" : "Find labels"}</Button>
      </form>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {labels && (
        <div role="status" className="flex flex-wrap items-center gap-2">
          <p>{labels.length ? `${labels.length} ${labels.length === 1 ? "copy" : "copies"} found.` : "No copies in that range."}</p>
          {labels.length > 0 && <QRPrinterModal labels={labels} bookTitle="" triggerLabel={`Print ${labels.length} ${labels.length === 1 ? "label" : "labels"}`} />}
        </div>
      )}
    </section>
  );
}
