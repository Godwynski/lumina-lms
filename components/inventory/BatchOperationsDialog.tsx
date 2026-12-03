"use client";

import { useRef, useState } from "react";
import { Download, ImageIcon, ListPlus, QrCode, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ExportRow } from "@/lib/catalog-export";
import { cn } from "@/lib/utils";
import { CatalogExport, type ExportFilters } from "./CatalogExport";
import { CoverImport } from "./CoverImport";
import { IsbnImport } from "./IsbnImport";
import { PrintLabelsByAccession, type LabelRange } from "./PrintLabelsByAccession";
import { SpreadsheetImport } from "./SpreadsheetImport";

const PANELS = [
  { id: "import", label: "Import file", icon: Upload },
  { id: "isbn", label: "ISBN list", icon: ListPlus },
  { id: "covers", label: "Covers", icon: ImageIcon },
  { id: "labels", label: "QR labels", icon: QrCode },
  { id: "export", label: "Export", icon: Download },
] as const;
type PanelId = (typeof PANELS)[number]["id"];

interface BatchOperationsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: ExportFilters;
  filterSummary: string;
  onReport: (rows: ExportRow[], headers: string[]) => void;
  onCatalogChange: () => void;
  className?: string;
}

export function BatchOperationsDialog({ open, onOpenChange, filters, filterSummary, onReport, onCatalogChange, className }: BatchOperationsDialogProps) {
  const [active, setActive] = useState<PanelId>("import");
  const [visited, setVisited] = useState<PanelId[]>(["import"]);
  const [busy, setBusy] = useState<PanelId[]>([]);
  const [range, setRange] = useState<LabelRange>();
  const focusInventorySearch = useRef(false);

  const show = (id: PanelId) => {
    setActive(id);
    setVisited((ids) => ids.includes(id) ? ids : [...ids, id]);
  };
  const markBusy = (id: PanelId) => (value: boolean) =>
    setBusy((ids) => value ? [...ids, id] : ids.filter((other) => other !== id));

  function change(next: boolean) {
    if (!next && busy.length) {
      toast.info("Still saving. Keep this window open until it finishes.");
      return;
    }
    if (!next) {
      setVisited([active]);
      setRange(undefined);
    }
    onOpenChange(next);
  }

  const content: Record<PanelId, React.ReactNode> = {
    import: <SpreadsheetImport onBusyChange={markBusy("import")} onSaved={onCatalogChange} onPrintLabels={(next) => { setRange(next); show("labels"); }} />,
    isbn: <IsbnImport />,
    covers: <CoverImport onBusyChange={markBusy("covers")} onSaved={onCatalogChange} />,
    labels: <PrintLabelsByAccession key={range?.first} range={range} onFindBook={() => {
      focusInventorySearch.current = !busy.length;
      change(false);
    }} />,
    export: <CatalogExport filters={filters} filterSummary={filterSummary} onReport={onReport} />,
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button variant="outline" aria-label="Batch operations" className="app-toolbar-control hidden gap-2 border-border/50 bg-background px-3.5 lg:inline-flex">
          <Upload className="h-3.5 w-3.5 text-muted-foreground" />
          <span>Batch Operations</span>
        </Button>
      </DialogTrigger>
      <DialogContent onInteractOutside={(event) => event.preventDefault()} onCloseAutoFocus={(event) => {
        if (!focusInventorySearch.current) return;
        focusInventorySearch.current = false;
        const search = document.querySelector<HTMLInputElement>('input[aria-label="Search inventory"]');
        if (!search) return;
        event.preventDefault();
        search.focus();
      }} className={cn("z-[9999] flex max-h-[calc(100dvh-2rem)] w-full flex-col gap-4 overflow-hidden p-4 sm:max-w-2xl sm:p-6", className)}>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Batch Operations</DialogTitle>
          <DialogDescription>Add, label or export many books at once.</DialogDescription>
        </DialogHeader>
        <div role="group" aria-label="Batch tasks" className="grid shrink-0 grid-cols-3 gap-1 rounded-lg bg-muted p-1 sm:grid-cols-5">
          {PANELS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={active === id}
              onClick={() => show(id)}
              className={cn(
                "flex min-h-11 items-center justify-center gap-1.5 rounded-md px-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:text-sm",
                active === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <div className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
          {/* Opened panels stay mounted, so a file or a running import is not lost when looking at another. */}
          {PANELS.filter(({ id }) => visited.includes(id)).map(({ id }) => (
            <div key={id} hidden={active !== id}>{content[id]}</div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
