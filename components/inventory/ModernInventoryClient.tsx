"use client";

import Link from "next/link";
import { useTransition, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Plus, 
  X, 
  ArrowUpDown, 
  SlidersHorizontal,
  Upload, 
  Loader2, 
} from "lucide-react";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { ViewModeToggle, replaceViewModeInUrl, resolveViewMode } from "@/components/common/ViewModeToggle";
import { OverflowActionsMenu } from "@/components/common/OverflowActionsMenu";
import { ToolbarSearchField } from "@/components/common/ToolbarSearchField";
import { BatchOperationsDialog } from "./BatchOperationsDialog";
import { saveRowsAsExcel, type ExportRow } from "@/lib/catalog-export";
import { useLiveRefresh } from "@/components/providers/RealtimeProvider";
import { useSearchText } from "@/hooks/use-search-text";
import { splitIds, toggleId, useUrlFilters } from "@/hooks/use-url-filters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CompactPagination } from "@/components/ui/compact-pagination";
import { InventoryGrid } from "./InventoryGrid";
import { InventoryTable } from "./InventoryTable";
import { BOOK_SORT_OPTIONS, bookColumnSort, normalizeBookSort, parseBookSort } from "@/lib/catalog-sort";
import { InventoryReportPreview } from "./InventoryReportPreview";
import { Book, Category } from "@/lib/types";
import { cn, parsePage } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetClose,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { errorText } from "@/lib/action-error";
import { toast } from "sonner";

interface ModernInventoryClientProps {
  books: Book[];
  totalItems: number;
  categories: Category[];
  sections?: string[];
  canManage?: boolean;
}

export function ModernInventoryClient({ 
  books, 
  totalItems, 
  categories, 
  sections = [],
  canManage = true
}: ModernInventoryClientProps) {
  const router = useRouter();
  const { filters, update, isPending } = useUrlFilters();
  const [, startRefresh] = useTransition();
  const { preferences, updatePreferences } = usePreferences();

  const urlQuery = filters.get("q") || "";
  const search = useSearchText(useSearchParams().get("q") ?? "", (q) => update({ q }));
  // An explicit Sort choice wins; otherwise searches show "Best match" first.
  const hasQuery = urlQuery.trim().length > 0;
  const explicitSort = parseBookSort(filters.get("sort"), hasQuery);
  const sortBy = normalizeBookSort(explicitSort ?? (hasQuery ? "relevance" : "newest"));
  const sortOptions = BOOK_SORT_OPTIONS.filter(({ value }) => value !== "relevance" || hasQuery);
  const status = (filters.get("status")?.toUpperCase() as "ACTIVE" | "ARCHIVED" | "ALL") || "ACTIVE";
  const page = parsePage(filters.get("page"));
  const categoryIds = splitIds(filters.get("categoryId"));
  const section = filters.get("section") || "";
  const shelf = filters.get("shelf") || "";
  const viewMode = resolveViewMode(filters.get("view"), preferences.inventoryView);
  const pageSize = 12;

  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [report, setReport] = useState<{ rows: ExportRow[]; headers: string[] } | null>(null);
  const [isReportPreviewOpen, setIsReportPreviewOpen] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  const exportFilters = {
    query: urlQuery,
    categoryId: categoryIds.join(",") || "all",
    status,
    ...(section ? { section } : {}),
    ...(shelf ? { location: shelf } : {}),
    sort: sortBy,
  };

  const exportFilterSummary = [
    `Status: ${status === "ACTIVE" ? "Visible" : status === "ARCHIVED" ? "Archived" : "All"}`,
    `Category: ${categoryIds.map((id) => categories.find((c) => c.id === id)?.name || id).join(", ") || "All"}`,
    section ? `Section: ${section}` : null,
    shelf ? `Shelf: ${shelf}` : null,
    urlQuery.trim() ? `Search: "${urlQuery.trim()}"` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const handleReportExcel = async () => {
    setIsExportingExcel(true);
    try {
      await saveRowsAsExcel(report?.rows ?? []);
      toast.success("Catalog exported to Excel successfully!");
    } catch (err: unknown) {
      toast.error(`Excel export failed: ${errorText(err, "Try again.")}`);
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Live: one merged refresh for title, copy, borrow, hold and category changes.
  useLiveRefresh(['books', 'book_copies', 'borrowing_records', 'reservations', 'categories']);

  const setViewMode = (nextView: "cards" | "table") => {
    if (nextView === viewMode) return;
    replaceViewModeInUrl(nextView);
    void updatePreferences({ inventoryView: nextView });
  };
  const setSortBy = (sort: string) => update({ q: search.flush(), sort });

  // Results belong to the typed query only once the pause and the navigation are over.
  const isSearchSettled = !isPending && search.isApplied;

  const activeFilterCount = [status !== "ACTIVE", categoryIds.length, section, shelf, explicitSort].filter(Boolean).length;
  const hasActiveFilters = Boolean(urlQuery.trim() || activeFilterCount > 0);
  const noFilters = { categoryId: "", section: "", shelf: "", status: "", sort: "" };
  const clearAllFilters = () => update({ ...noFilters, q: search.clear() });

  return (
    <div className="relative space-y-6 overflow-x-clip">
      <div className={cn("space-y-4", isReportPreviewOpen && "print:hidden")}>
      <div className="app-toolbar z-30 bg-background/95 backdrop-blur-xl [@media(min-height:37.5rem)]:sticky [@media(min-height:37.5rem)]:top-14 md:[@media(min-height:37.5rem)]:top-16">
        <div className="app-toolbar-row w-full">
          {/* One row from 768px up; on phones search and Add come first. */}
          <div className="flex min-w-0 basis-full items-center gap-2 md:flex-1 md:basis-80">
            <form onSubmit={(event) => { event.preventDefault(); update({ q: search.flush() }); }} className="app-toolbar-search">
              <ToolbarSearchField
                label="Search inventory"
                placeholder="Search books"
                value={search.text}
                onChange={search.type}
                onClear={() => update({ q: search.clear() })}
              />
            </form>

            {canManage && (
              <Button asChild className="app-toolbar-control shrink-0 px-3.5 max-[22.4375rem]:px-2.5">
                <Link href="/inventory/add" aria-label="Add Book">
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  <span>Add<span className="hidden sm:inline"> Book</span></span>
                </Link>
              </Button>
            )}
          </div>

          <div className="app-toolbar-row flex-1 md:flex-none">
          <Sheet>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                aria-label={activeFilterCount > 0 ? `Filters (${activeFilterCount} active)` : "Filters"}
                className={cn(
                  "app-toolbar-control flex-1 touch:min-w-fit justify-center gap-2 border-border/50 bg-background px-3.5 max-[22.4375rem]:px-2 md:flex-none",
                  activeFilterCount > 0 && "border-primary/30 bg-primary/5 text-primary"
                )}
              >
                <SlidersHorizontal className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-muted-foreground shrink-0 max-[18.6875rem]:hidden" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <Badge className="h-5 min-w-5 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>
            </SheetTrigger>
            <SheetContent showCloseButton={false} side="right" responsiveBottom className="w-full sm:max-w-md sm:rounded-l-2xl border-l-border/40 bg-background p-0 overflow-hidden flex flex-col [@media(max-height:20rem)]:overflow-y-auto">
              <div className="absolute top-0 right-0 p-3 sm:p-4 z-10">
                <SheetClose aria-label="Close filters" className="rounded-lg h-8 w-8 touch:h-11 touch:w-11 flex items-center justify-center bg-muted/40 text-muted-foreground hover:bg-muted transition-colors">
                   <X className="h-4 w-4" />
                </SheetClose>
              </div>

              <div className="p-5 sm:p-8 space-y-6 sm:space-y-8 flex-1 overflow-y-auto [@media(max-height:20rem)]:flex-none [@media(max-height:20rem)]:overflow-visible [@media(max-height:31.25rem)]:!space-y-4 [@media(max-height:31.25rem)]:!p-4">
                <div className="space-y-1 pr-10">
                  <SheetTitle className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                    Filters
                  </SheetTitle>
                  <SheetDescription className="text-xs text-muted-foreground font-medium">Refine your search results</SheetDescription>
                </div>

                <Separator className="bg-border/20" />

                <div className="space-y-6">
                  {/* Status Selection */}
                  <div className="space-y-2.5">
                    <label className="text-xs font-semibold text-muted-foreground">Catalog status</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(["ACTIVE", "ARCHIVED", "ALL"] as const).map((s) => (
                        <Button
                          key={s}
                          variant={status === s ? "default" : "outline"}
                          size="sm"
                          aria-pressed={status === s}
                          onClick={() => update({ status: s === "ACTIVE" ? "" : s })}
                          className={cn(
                            "rounded-lg text-xs font-medium transition-all",
                            status === s ? "bg-primary text-primary-foreground" : "bg-background border-border/50 hover:bg-muted/60"
                          )}
                        >
                          {s === "ACTIVE" ? "Visible" : s === "ARCHIVED" ? "Archived" : "All"}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {/* Sort Selection */}
                  <div className="space-y-2.5">
                    <label className="text-xs font-semibold text-muted-foreground">Sort by</label>
                    <Select value={sortBy} onValueChange={setSortBy}>
                      <SelectTrigger aria-label="Sort by" className="app-toolbar-control min-h-11 w-full border-border/50 bg-background">
                        <div className="flex items-center gap-2">
                          <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
                          <SelectValue />
                        </div>
                      </SelectTrigger>
                      <SelectContent className="rounded-lg border-border/40">
                        {sortOptions.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                  {sections.length > 0 && (
                    <div className="space-y-2.5">
                      <label className="text-xs font-semibold text-muted-foreground">Section</label>
                      <Select value={section || "all"} onValueChange={(value) => update({ section: value })}>
                        <SelectTrigger wrap aria-label="Section" className="min-h-11 w-full rounded-lg border-border/50 bg-background shadow-none"><SelectValue /></SelectTrigger>
                        <SelectContent className="rounded-lg border-border/40">
                          <SelectItem value="all">All sections</SelectItem>
                          {sections.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <form key={shelf} className="space-y-2.5" onSubmit={(event) => {
                    event.preventDefault();
                    update({ shelf: String(new FormData(event.currentTarget).get("shelf") ?? "").trim() });
                  }}>
                    <label htmlFor="inventory-shelf" className="text-xs font-semibold text-muted-foreground">Shelf</label>
                    <div className="flex gap-2">
                      <Input id="inventory-shelf" name="shelf" defaultValue={shelf} maxLength={80} placeholder="e.g. 12-C" className="h-11 min-w-0" />
                      <Button type="submit" variant="outline" className="h-11 shrink-0">Find shelf</Button>
                    </div>
                  </form>

                  {/* Categories Selection */}
                  <div className="space-y-3">
                    <label className="text-xs font-semibold text-muted-foreground">Categories</label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant={categoryIds.length === 0 ? "default" : "outline"}
                        size="sm"
                        aria-pressed={categoryIds.length === 0}
                        onClick={() => update({ categoryId: "" })}
                        className={cn(
                          "h-auto min-h-9 max-w-full whitespace-normal rounded-lg px-3.5 py-1.5 text-left text-xs font-medium transition-all",
                          categoryIds.length === 0 ? "bg-primary text-primary-foreground" : "bg-background border-border/50"
                        )}
                      >
                        All Categories
                      </Button>
                      {categories.map((cat) => {
                        const isSelected = categoryIds.includes(cat.id);
                        return (
                          <Button
                            key={cat.id}
                            variant={isSelected ? "default" : "outline"}
                            size="sm"
                            aria-pressed={isSelected}
                            onClick={() => update({ categoryId: toggleId(categoryIds, cat.id) })}
                            className={cn(
                              "h-auto min-h-9 max-w-full whitespace-normal rounded-lg px-3.5 py-1.5 text-left text-xs font-medium transition-all",
                              isSelected ? "bg-primary text-primary-foreground" : "bg-background border-border/50"
                            )}
                          >
                            {cat.name}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-6 bg-muted/20 border-t border-border/20 flex gap-3 [@media(max-height:31.25rem)]:!py-2">
                <Button 
                  variant="outline" 
                  className="flex-1 rounded-lg text-sm font-semibold border-border/50"
                  onClick={() => update(noFilters)}
                >
                  Reset All
                </Button>
                <SheetClose asChild>
                  <Button className="flex-1 rounded-lg text-sm font-semibold">
                    Done
                  </Button>
                </SheetClose>
              </div>
            </SheetContent>
          </Sheet>

          {/* Cards / Table View Toggle */}
          <ViewModeToggle value={viewMode} onChange={setViewMode} ariaLabel="Inventory view mode" />

          {/* Add Book & Batch Operations Buttons */}
          {canManage && (
            <div className="flex items-center gap-2 shrink-0">
              <OverflowActionsMenu
                label="Inventory actions"
                className="app-toolbar-control xl:hidden"
                actions={[
                  {
                    id: "batch-operations",
                    label: "Batch Operations",
                    icon: Upload,
                    onSelect: () => setIsBatchOpen(true),
                  },
                ]}
              />
              <BatchOperationsDialog
                open={isBatchOpen}
                onOpenChange={setIsBatchOpen}
                filters={exportFilters}
                filterSummary={exportFilterSummary}
                onReport={(rows, headers) => { setReport({ rows, headers }); setIsReportPreviewOpen(true); }}
                onCatalogChange={() => startRefresh(() => router.refresh())}
                className={isReportPreviewOpen ? "print:hidden" : undefined}
              />
            </div>
          )}
          </div>
        </div>
      </div>
      <div className={cn("transition-opacity duration-200", isPending && "opacity-50 pointer-events-none")}>
        {books.length === 0 && !isSearchSettled ? (
          // Don't claim "empty" while a search is still in flight.
          <div role="status" className="flex min-h-[320px] items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Searching...
          </div>
        ) : viewMode === "table" ? (
          <InventoryTable
            books={books}
            canManage={canManage}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={clearAllFilters}
            columnSort={(column) => bookColumnSort(sortBy, column, setSortBy)}
          />
        ) : (
          <InventoryGrid
            books={books}
            canManage={canManage}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={clearAllFilters}
          />
        )}
      </div>

      {totalItems > 0 && (
        <CompactPagination
          page={page}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={(next) => update({ page: next })}
          variant="default"
          itemLabel="books"
        />
      )}
      </div>

      <InventoryReportPreview
        open={isReportPreviewOpen}
        onOpenChange={setIsReportPreviewOpen}
        rows={report?.rows ?? []}
        columnHeaders={report?.headers ?? []}
        filterSummary={exportFilterSummary}
        onExportExcel={handleReportExcel}
        isExporting={isExportingExcel}
      />
    </div>
  );
}
