"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { count } from "@/lib/format-count";
import { Button } from "@/components/ui/button";
import { useBatchTask } from "@/components/providers/BatchTaskProvider";
import { MAX_ISBNS, readIsbnList } from "@/lib/isbn";

export function IsbnImport() {
  const [text, setText] = useState("");
  const [addToExisting, setAddToExisting] = useState(false);
  const { isISBNProcessing, isbnProgress, isbnLogs, startISBNLookup } = useBatchTask();
  const { titles, invalid, tooMany, isbns } = readIsbnList(text);
  const overLimit = isbns.length > MAX_ISBNS;

  async function start() {
    // An emptied list cannot be sent twice by mistake.
    if (await startISBNLookup(isbns, { addToExisting })) setText([...invalid, ...tooMany].join("\n"));
  }

  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted-foreground">
        Adds books by ISBN. Title, author and cover come from Google Books and Open Library, so check them afterwards.
        Books with no ISBN, or not found online, are added with Upload a file or Add Book.
      </p>

      <div className="space-y-1.5">
        <label htmlFor="inventory-isbns" className="font-medium">ISBNs, one per line</label>
        <textarea
          id="inventory-isbns"
          rows={6}
          placeholder={"9780743273565\n9780451524935"}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-describedby="inventory-isbns-help"
          className="w-full rounded-lg border bg-background p-3 font-mono text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:text-sm"
        />
        <p id="inventory-isbns-help" className="text-xs text-muted-foreground">Type, paste or scan up to {MAX_ISBNS}. Listing an ISBN twice means two copies.</p>
      </div>

      {text.trim() && (
        <div role="status" className="space-y-2 rounded-lg border p-3">
          <p className="font-medium">{titles.length ? `Ready: ${count(titles.length, "title")}, ${count(isbns.length, "copy", "copies")}` : "No valid ISBN yet"}</p>
          {invalid.length > 0 && (
            <div className="text-destructive">
              <p>{count(invalid.length, "entry", "entries")} will not be sent. Check the number for a typo:</p>
              <p className="break-words font-mono">{invalid.slice(0, 20).join(", ")}{invalid.length > 20 ? ` and ${invalid.length - 20} more` : ""}</p>
            </div>
          )}
          {tooMany.length > 0 && <p className="text-destructive">More than 50 copies of one ISBN. The extra {count(tooMany.length, "entry", "entries")} will not be sent.</p>}
          {overLimit && <p className="text-destructive">At most {MAX_ISBNS} entries can be sent at once. Split the list.</p>}
        </div>
      )}

      <label className="flex min-h-10 cursor-pointer items-center gap-2.5">
        <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={addToExisting} onChange={(event) => setAddToExisting(event.target.checked)} />
        <span>Also add copies to titles that are already in the catalog</span>
      </label>

      <Button type="button" className="min-h-11 w-full" onClick={() => void start()} disabled={isISBNProcessing || !isbns.length || overLimit}>
        {isISBNProcessing ? <><Loader2 className="animate-spin" /> Importing ({isbnProgress.current} of {isbnProgress.total})…</>
          : isbns.length ? `Import ${count(titles.length, "title")}` : "Import titles"}
      </Button>

      {isbnLogs.length > 0 && (
        <section aria-label="Import item status" className="space-y-2">
          <h3 className="font-semibold">Import item status</h3>
          <p className="text-xs text-muted-foreground">The import keeps running on the server when this panel or tab is closed.</p>
          <ul className="max-h-60 space-y-1 overflow-y-auto rounded-lg border p-3 text-xs">
            {isbnLogs.map((log, index) => (
              <li key={index} className={log.status === "error" ? "text-destructive" : log.status === "exists" ? "text-amber-800" : log.status === "success" ? "text-emerald-800" : "text-muted-foreground"}>{log.message}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
