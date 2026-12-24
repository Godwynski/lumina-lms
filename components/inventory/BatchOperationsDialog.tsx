"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ExportRow } from "@/lib/catalog-export";
import { cn } from "@/lib/utils";
import { CatalogExport, type ExportChoice, type ExportFilters } from "./CatalogExport";
import { IsbnImport } from "./IsbnImport";
import { PrintLabelsByAccession, type LabelRange } from "./PrintLabelsByAccession";

const SpreadsheetImport = dynamic(() => import("./SpreadsheetImport").then((module) => module.SpreadsheetImport), {
  ssr: false,
  loading: () => <div className="h-40 animate-pulse rounded-xl bg-muted" />,
});

type Tab = "import" | "export";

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
  const [tab, setTab] = useState<Tab>("import");
  const [typingIsbns, setTypingIsbns] = useState(false);
  const [exportChoice, setExportChoice] = useState<ExportChoice>("bundle");
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState<LabelRange>();
  const focusInventorySearch = useRef(false);

  function change(next: boolean) {
    if (!next && busy) {
      toast.info("Still saving. Keep this window open until it finishes.");
      return;
    }
    if (!next) setRange(undefined);
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button variant="outline" aria-label="Batch operations" className="app-toolbar-control hidden gap-2 border-border/50 bg-background px-3.5 xl:inline-flex">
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
      }} className={cn("z-[9999] flex max-h-[calc(100dvh-2rem)] flex-col gap-4 overflow-hidden p-4 sm:max-w-2xl sm:p-6 [@media(max-height:31.25rem)]:!gap-2 [@media(max-height:31.25rem)]:!p-3", className)}>
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Batch Operations</DialogTitle>
          <DialogDescription className="sr-only">Import many books at once, or export the catalog and QR labels.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="min-h-0 flex-1 gap-4">
          <TabsList aria-label="Batch tasks" className="h-auto min-h-11 w-full shrink-0">
            <TabsTrigger value="import" className="min-h-11"><Upload aria-hidden className="[@media(max-width:14.5rem)]:hidden" />Import</TabsTrigger>
            <TabsTrigger value="export" className="min-h-11"><Download aria-hidden className="[@media(max-width:14.5rem)]:hidden" />Export</TabsTrigger>
          </TabsList>
          {/* Both tabs stay mounted, so a chosen file or a running import is not lost when switching. */}
          <TabsContent value="import" forceMount hidden={tab !== "import"} className="-mx-2 -my-1 min-h-0 space-y-3 overflow-y-auto px-2 py-1">
            <button type="button" className="min-h-11 text-sm font-medium text-primary underline underline-offset-4" onClick={() => setTypingIsbns((typing) => !typing)}>
              {typingIsbns ? "Upload a file instead" : "Type a list of ISBNs instead"}
            </button>
            <div hidden={typingIsbns}>
              <SpreadsheetImport onBusyChange={setBusy} onSaved={onCatalogChange} onPrintLabels={(next) => {
                setRange(next);
                setExportChoice("labels");
                setTab("export");
              }} />
            </div>
            <div hidden={!typingIsbns}><IsbnImport /></div>
          </TabsContent>
          <TabsContent value="export" forceMount hidden={tab !== "export"} className="-mx-2 -my-1 min-h-0 overflow-y-auto px-2 py-1">
            <CatalogExport filters={filters} filterSummary={filterSummary} onReport={onReport} choice={exportChoice} onChoiceChange={setExportChoice}
              labels={<PrintLabelsByAccession key={range?.first} range={range} onFindBook={() => {
                focusInventorySearch.current = !busy;
                change(false);
              }} />} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
