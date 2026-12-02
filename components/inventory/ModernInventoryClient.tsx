"use client";

import Link from "next/link";
import { useTransition, useState, useEffect, useCallback, useRef } from "react";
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
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CompactPagination } from "@/components/ui/compact-pagination";
import { InventoryGrid } from "./InventoryGrid";
import { InventoryTable } from "./InventoryTable";
import { BOOK_SORT_OPTIONS, bookColumnSort, normalizeBookSort, parseBookSort } from "@/lib/catalog-sort";
import { InventoryReportPreview } from "./InventoryReportPreview";
import { Book, Category, Reservation } from "@/lib/types";
import { cn } from "@/lib/utils";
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
import { toast } from "sonner";

interface ModernInventoryClientProps {
  books: Book[];
  totalItems: number;
  categories: Category[];
  sections?: string[];
  canManage?: boolean;
  isStudentView?: boolean;
  reservations?: Reservation[];
}

export function ModernInventoryClient({ 
  books, 
  totalItems, 
  categories, 
  sections = [],
  canManage = true,
  isStudentView = false,
  reservations = []
}: ModernInventoryClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const { preferences, updatePreferences } = usePreferences();

  // Derived values from URL
  const urlQuery = searchParams.get("q") || "";
  // An explicit Sort choice wins; otherwise searches show "Best match" first.
  const hasQuery = urlQuery.trim().length > 0;
  const explicitSort = parseBookSort(searchParams.get("sort"), hasQuery);
  const sortBy = normalizeBookSort(explicitSort ?? (hasQuery ? "relevance" : "newest"));
  const sortOptions = BOOK_SORT_OPTIONS.filter(({ value }) => value !== "relevance" || hasQuery);
  const status = (searchParams.get("status")?.toUpperCase() as "ACTIVE" | "ARCHIVED" | "ALL") || "ACTIVE";
  const page = parseInt(searchParams.get("page") || "1", 10);
  const categoryId = searchParams.get("categoryId") || "all";
  const section = searchParams.get("section") || "";
  const shelf = searchParams.get("shelf") || "";
  const viewMode = resolveViewMode(searchParams.get("view"), preferences.inventoryView);

  const [searchQuery, setSearchQuery] = useState(urlQuery);
  // Queries this component pushed that the URL hasn't caught up with yet.
  const pendingQueries = useRef<string[]>([]);
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pageSize = 12;

  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [report, setReport] = useState<{ rows: ExportRow[]; headers: string[] } | null>(null);
  const [isReportPreviewOpen, setIsReportPreviewOpen] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  const exportFilters = {
    query: urlQuery,
    categoryId,
    status,
    ...(section ? { section } : {}),
    ...(shelf ? { location: shelf } : {}),
    sort: sortBy,
  };

  const exportFilterSummary = [
    `Status: ${status === "ACTIVE" ? "Visible" : status === "ARCHIVED" ? "Archived" : "All"}`,
    categoryId !== "all"
      ? `Category: ${categoryId
          .split(",")
          .map((id) => categories.find((c) => c.id === id)?.name || id)
          .join(", ")}`
      : "Category: All",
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
      toast.error(`Excel export failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsExportingExcel(false);
    }
  };

  // The input owns its value. Only adopt the URL's query when it changed from
  // outside (back button, link); our own debounced pushes are ignored so a
  // late-landing URL never overwrites what the user is still typing.
  useEffect(() => {
    const i = pendingQueries.current.lastIndexOf(urlQuery);
    if (i !== -1) {
      pendingQueries.current = pendingQueries.current.slice(i + 1);
      return;
    }
    pendingQueries.current = [];
    setSearchQuery(urlQuery);
  }, [urlQuery]);

  // Realtime subscription to refresh data
  useEffect(() => {
    const supabase = createClient();
    const channelName = `inventory-realtime-${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes', 
        { event: '*', schema: 'public', table: 'books' }, 
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'book_copies' },
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'borrowing_records' },
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations' },
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'categories' },
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [router, startTransition]);

  // Centralized navigation helper
  const updateParams = useCallback((updates: Record<string, string | number | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    
    Object.entries(updates).forEach(([key, value]) => {
      if (
        value === null ||
        value === "all" ||
        (key === "page" && value === 1) ||
        (key === "status" && value === "ACTIVE") ||
        (key === "view" && value === "cards")
      ) {
        params.delete(key);
      } else {
        params.set(key, value.toString());
      }
    });

    // Reset page on filter change unless explicitly setting page or toggling view
    if (!updates.page && Object.keys(updates).some((k) => k !== "view")) {
      params.delete("page");
    }

    startTransition(() => {
      router.replace(`?${params.toString()}`, { scroll: false });
    });
  }, [router, searchParams, startTransition]);

  const selectedCategoryIds = categoryId === "all" ? [] : categoryId.split(",").filter(Boolean);
  const handleCategoryToggle = (id: string) => {
    let newSelected: string[];
    if (selectedCategoryIds.includes(id)) {
      newSelected = selectedCategoryIds.filter((cid) => cid !== id);
    } else {
      newSelected = [...selectedCategoryIds, id];
    }
    const val = newSelected.join(",");
    updateParams({ categoryId: val || "all" });
  };
  const setCategoryId = (id: string) => updateParams({ categoryId: id });
  const setStatus = (s: typeof status) => updateParams({ status: s });
  const setPage = (p: number) => updateParams({ page: p });
  const setViewMode = (nextView: "cards" | "table") => {
    if (nextView === viewMode) return;
    replaceViewModeInUrl(nextView);
    void updatePreferences({ inventoryView: nextView });
  };
  const pushQuery = useCallback((raw: string, sort?: string) => {
    clearTimeout(searchDebounce.current);
    const q = raw.trim();
    if (q !== urlQuery) pendingQueries.current.push(q);
    updateParams({ q: q || null, ...(sort ? { sort } : {}) });
  }, [urlQuery, updateParams]);
  const setSortBy = (sort: string) => pushQuery(searchQuery, sort);
  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    pushQuery(searchQuery);
  };
  const clearSearch = () => {
    setSearchQuery("");
    pushQuery("");
  };

  // Debounce search input for realtime as-you-type search
  useEffect(() => {
    const q = searchQuery.trim();
    if (q === urlQuery.trim() || q === pendingQueries.current.at(-1)) return;
    const timer = setTimeout(() => pushQuery(searchQuery), 300);
    searchDebounce.current = timer;
    return () => clearTimeout(timer);
  }, [searchQuery, urlQuery, pushQuery]);

  // Results belong to the typed query only once the debounce and navigation finish.
  const isSearchSettled = !isPending && searchQuery.trim() === urlQuery.trim();


  const activeFilterCount = (status !== "ACTIVE" ? 1 : 0) + (categoryId !== "all" ? 1 : 0) + (section ? 1 : 0) + (shelf ? 1 : 0) + (explicitSort ? 1 : 0);
  const hasActiveFilters = Boolean(urlQuery.trim() || activeFilterCount > 0);
  const clearAllFilters = useCallback(() => {
    setSearchQuery("");
    pendingQueries.current = [];
    updateParams({ q: null, categoryId: null, section: null, shelf: null, status: null, sort: null });
  }, [updateParams]);

  return (
    <div className="relative space-y-6 overflow-x-clip">
      <div className={cn("space-y-4", isReportPreviewOpen && "print:hidden")}>
      <div className="app-toolbar sticky top-14 z-30 bg-background/95 backdrop-blur-xl md:top-16">
        <div className="app-toolbar-row w-full">
          {/* Row 1 on mobile: Search + Primary Add CTA */}
          <div className="flex min-w-0 basis-full items-center gap-2 lg:flex-1 lg:basis-52">
            <form onSubmit={handleSearch} className="app-toolbar-search">
              <ToolbarSearchField
                label="Search inventory"
                placeholder="Search books"
                value={searchQuery}
                onChange={setSearchQuery}
                onClear={clearSearch}
              />
            </form>

            {canManage && (
              <Button asChild className="app-toolbar-control shrink-0 px-3.5">
                <Link href="/inventory/add" aria-label="Add Book">
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  <span>Add<span className="hidden sm:inline"> Book</span></span>
                </Link>
              </Button>
            )}
          </div>

          {/* Row 2 on mobile: Filters + View Toggle + Secondary Overflow */}
          <div className="app-toolbar-row flex-1 lg:flex-none">
          <Sheet>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                aria-label={activeFilterCount > 0 ? `Filters (${activeFilterCount} active)` : "Filters"}
                className={cn(
                  "app-toolbar-control flex-1 justify-center gap-2 border-border/50 bg-background px-3.5 lg:flex-none",
                  activeFilterCount > 0 && "border-primary/30 bg-primary/5 text-primary"
                )}
              >
                <SlidersHorizontal className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-muted-foreground shrink-0" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <Badge className="h-5 min-w-5 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>
            </SheetTrigger>
            <SheetContent showCloseButton={false} side="right" responsiveBottom className="w-full sm:max-w-md sm:rounded-l-2xl border-l-border/40 bg-background p-0 overflow-hidden flex flex-col">
              <div className="absolute top-0 right-0 p-3 sm:p-4 z-10">
                <SheetClose aria-label="Close filters" className="rounded-lg h-11 w-11 sm:h-8 sm:w-8 flex items-center justify-center bg-muted/40 text-muted-foreground hover:bg-muted transition-colors">
                   <X className="h-4 w-4" />
                </SheetClose>
              </div>

              <div className="p-5 sm:p-8 space-y-6 sm:space-y-8 flex-1 overflow-y-auto custom-scrollbar">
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
                    <label className="text-xs font-semibold text-muted-foreground">Availability Status</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(["ACTIVE", "ARCHIVED", "ALL"] as const).map((s) => (
                        <Button
                          key={s}
                          variant={status === s ? "default" : "outline"}
                          size="sm"
                          aria-pressed={status === s}
                          onClick={() => setStatus(s)}
                          className={cn(
                            "h-11 sm:h-9 rounded-lg text-xs font-medium transition-all",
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
                    <label className="text-xs font-semibold text-muted-foreground">Sorting Order</label>
                    <Select value={sortBy} onValueChange={setSortBy}>
                      <SelectTrigger aria-label="Sorting order" className="app-toolbar-control min-h-11 w-full border-border/50 bg-background">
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
                      <Select value={section || "all"} onValueChange={(value) => updateParams({ section: value })}>
                        <SelectTrigger aria-label="Section" className="app-toolbar-control min-h-11 w-full border-border/50 bg-background"><SelectValue /></SelectTrigger>
                        <SelectContent className="rounded-lg border-border/40">
                          <SelectItem value="all">All sections</SelectItem>
                          {sections.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <form key={shelf} className="space-y-2.5" onSubmit={(event) => {
                    event.preventDefault();
                    updateParams({ shelf: String(new FormData(event.currentTarget).get("shelf") ?? "").trim() || null });
                  }}>
                    <label htmlFor="inventory-shelf" className="text-xs font-semibold text-muted-foreground">Shelf</label>
                    <div className="flex gap-2">
                      <Input id="inventory-shelf" name="shelf" defaultValue={shelf} maxLength={80} placeholder="e.g. 12-C" className="h-11 min-w-0" />
                      <Button type="submit" variant="outline" className="h-11">Find shelf</Button>
                    </div>
                  </form>

                  {/* Categories Selection */}
                  <div className="space-y-3">
                    <label className="text-xs font-semibold text-muted-foreground">Categories</label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant={selectedCategoryIds.length === 0 ? "default" : "outline"}
                        size="sm"
                        aria-pressed={selectedCategoryIds.length === 0}
                        onClick={() => setCategoryId("all")}
                        className={cn(
                          "h-11 sm:h-9 rounded-lg px-3.5 text-xs font-medium transition-all",
                          selectedCategoryIds.length === 0 ? "bg-primary text-primary-foreground" : "bg-background border-border/50"
                        )}
                      >
                        All Items
                      </Button>
                      {categories.map((cat) => {
                        const isSelected = selectedCategoryIds.includes(cat.id);
                        return (
                          <Button
                            key={cat.id}
                            variant={isSelected ? "default" : "outline"}
                            size="sm"
                            aria-pressed={isSelected}
                            onClick={() => handleCategoryToggle(cat.id)}
                            className={cn(
                              "h-11 sm:h-9 rounded-lg px-3.5 text-xs font-medium transition-all",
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

              <div className="p-4 sm:p-6 bg-muted/20 border-t border-border/20 flex gap-3">
                <Button 
                  variant="outline" 
                  className="flex-1 h-11 sm:h-10 rounded-lg text-sm font-semibold border-border/50"
                  onClick={() => {
                    // One URL update so later resets don't overwrite earlier ones.
                    updateParams({ categoryId: null, section: null, shelf: null, status: null, sort: null });
                  }}
                >
                  Reset All
                </Button>
                <SheetClose asChild>
                  <Button className="flex-1 h-11 sm:h-10 rounded-lg text-sm font-semibold">
                    Apply Filters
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
                className="app-toolbar-control lg:hidden"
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
                onCatalogChange={() => startTransition(() => router.refresh())}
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
            isStudentView={isStudentView}
            reservations={reservations}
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
          onPageChange={setPage}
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
