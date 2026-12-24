'use client';

import { useState, use, useEffect, useCallback } from 'react';
import {
  Search,
  ChevronDown,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { CompactPagination } from '@/components/ui/compact-pagination';
import { Book, Category as CatalogCategory } from '@/lib/types';
import { cn, parsePage } from "@/lib/utils";
import { useSearchParams } from 'next/navigation';
import { useSearchText } from '@/hooks/use-search-text';
import { splitIds, toggleId, useUrlFilters } from '@/hooks/use-url-filters';
import type { ReservationInfo } from '@/components/common/ReserveTitleButton';
import { StudentBookCard } from '@/components/library/StudentBookCard';
import { CatalogTable } from '@/components/library/CatalogTable';
import { ViewModeToggle, replaceViewModeInUrl, resolveViewMode, type CatalogViewMode } from '@/components/common/ViewModeToggle';
import { ToolbarSearchField } from '@/components/common/ToolbarSearchField';
import { usePreferences } from '@/components/providers/PreferencesProvider';
import { AdminTableShell } from '@/components/admin/AdminTableShell';
import { useLiveRefresh } from '@/components/providers/RealtimeProvider';
import { BOOK_SORT_OPTIONS, bookColumnSort, normalizeBookSort, parseBookSort } from '@/lib/catalog-sort';
import { CATALOG_PAGE_SIZES, DEFAULT_CATALOG_PAGE_SIZE, getCatalogPageSize } from '@/lib/catalog-page-size';

interface ReservationRow {
  status: string;
  queue_position: number;
  hold_expires_at?: string | null;
  books: { id: string } | { id: string }[] | null;
}

interface StudentCatalogClientProps {
  booksPromise: Promise<{ books: Book[]; total: number; hasMore: boolean }>;
  categoriesPromise: Promise<CatalogCategory[]>;
  sectionsPromise?: Promise<string[]>;
  reservationsPromise: Promise<ReservationRow[]>;
}

const byBook = (rows: ReservationRow[]) => new Map<string, ReservationInfo>(rows.flatMap((row) => {
  const book = Array.isArray(row.books) ? row.books[0] : row.books;
  return book ? [[book.id, { status: row.status, queuePosition: row.queue_position, holdExpiresAt: row.hold_expires_at }]] : [];
}));

const filterLabel = "block text-[0.6875rem] font-black uppercase tracking-widest text-muted-foreground";

export function StudentCatalogClient({ 
  booksPromise, 
  categoriesPromise,
  sectionsPromise,
  reservationsPromise,
}: StudentCatalogClientProps) {
  const { filters, update, isPending } = useUrlFilters();
  const { preferences, updatePreferences } = usePreferences();
  const initialData = use(booksPromise);
  const categories = use(categoriesPromise);
  const sections = sectionsPromise ? use(sectionsPromise) : [];
  const reservations = use(reservationsPromise);

  // Live: availability, holds and categories (copy and borrow changes reach books through its count trigger).
  useLiveRefresh(['books', 'reservations', 'categories']);

  // The server's list of holds; a reservation made here shows before the refresh brings it.
  const [reservedBooksMap, setReservedBooksMap] = useState(() => byBook(reservations));
  useEffect(() => setReservedBooksMap(byBook(reservations)), [reservations]);

  const handleReserveSuccess = useCallback((bookId: string, reservation: ReservationInfo) => {
    setReservedBooksMap((prev) => new Map(prev).set(bookId, reservation));
  }, []);

  const handleCancelSuccess = useCallback((bookId: string) => {
    setReservedBooksMap(prev => {
      const next = new Map(prev);
      next.delete(bookId);
      return next;
    });
  }, []);

  const urlQuery = filters.get('q') || '';
  const search = useSearchText(useSearchParams().get('q') ?? '', (q) => update({ q }));
  const page = parsePage(filters.get('page'));
  const pageSize = getCatalogPageSize(filters.get('perPage'));
  const categoryIds = splitIds(filters.get('category'));
  const section = filters.get('section') || '';
  const availableOnly = filters.get('available') === 'true';
  // An explicit Sort choice wins; otherwise searches show "Best match" first.
  const hasQuery = urlQuery.trim().length > 0;
  const explicitSort = parseBookSort(filters.get('sort'), hasQuery);
  const sortBy = normalizeBookSort(explicitSort ?? (hasQuery ? 'relevance' : 'newest'));
  const sortOptions = BOOK_SORT_OPTIONS.filter(({ value }) => value !== 'relevance' || hasQuery);

  const books = initialData.books || [];
  const totalBooks = initialData.total || 0;

  // Results belong to the typed query only once the pause and the navigation are over.
  const isSearchSettled = !isPending && search.isApplied;

  const toggleCategory = (id: string) => update({ category: toggleId(categoryIds, id) });
  const clearCategories = () => update({ category: '' });
  const toggleAvailable = () => update({ available: availableOnly ? '' : 'true' });
  const changeSort = (sort: string) => update({ q: search.flush(), sort });
  const viewMode = resolveViewMode(filters.get('view'), preferences.catalogView);
  const setViewMode = (nextView: CatalogViewMode) => {
    if (nextView === viewMode) return;
    replaceViewModeInUrl(nextView);
    void updatePreferences({ catalogView: nextView });
  };

  const clearFilters = () => update({ q: search.clear(), category: '', section: '', available: '', sort: '' });

  const activeFilterCount = [categoryIds.length, section, availableOnly, explicitSort].filter(Boolean).length;

  const sectionSelect = (label: string, className: string) => sections.length > 0 && (
    <Select value={section || 'all'} onValueChange={(value) => update({ section: value })}>
      <SelectTrigger wrap aria-label={label} className={cn('min-h-11 rounded-lg border-border/50 bg-background shadow-none', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All Sections</SelectItem>
        {sections.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  return (
    <AdminTableShell
      variant="ghost"
      controls={
        <div className="app-toolbar-row w-full">
          <div className="app-toolbar-search max-md:basis-full">
            <ToolbarSearchField
              label="Search the catalog"
              placeholder="Search by title, author, or ISBN..."
              shortPlaceholder="Title, author, or ISBN"
              value={search.text}
              onChange={search.type}
              onClear={() => update({ q: search.clear() })}
              onKeyDown={(event) => { if (event.key === 'Enter') update({ q: search.flush() }); }}
            />
          </div>

          {/* Mobile compact filter + view bar */}
          <div className="app-toolbar-row flex-1 md:flex-none lg:hidden">
            <Sheet>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  aria-label={activeFilterCount > 0 ? `Catalog filters (${activeFilterCount} active)` : "Catalog filters"}
                  className={cn(
                    "app-toolbar-control flex-1 min-w-0 justify-center border-border/50 bg-background px-3.5",
                    activeFilterCount > 0 && "border-primary/30 bg-primary/5 text-primary"
                  )}
                >
                  <span className="flex items-center gap-2 truncate">
                    <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Filters &amp; Sort</span>
                  </span>
                  {activeFilterCount > 0 && (
                    <Badge className="ml-2 h-5 min-w-5 px-1.5 rounded-full text-[0.6875rem] bg-primary text-primary-foreground">
                      {activeFilterCount}
                    </Badge>
                  )}
                </Button>
              </SheetTrigger>
              <SheetContent side="right" responsiveBottom className="p-0 overflow-hidden flex flex-col [@media(max-height:20rem)]:overflow-y-auto">
                <div className="p-5 pb-4 border-b border-border/10">
                  <SheetTitle className="text-lg font-bold">Catalog Filters</SheetTitle>
                  <SheetDescription className="text-xs text-muted-foreground">
                    Filter by availability, category, or change sort order.
                  </SheetDescription>
                </div>

                <div className="p-5 space-y-6 flex-1 overflow-y-auto [@media(max-height:20rem)]:flex-none [@media(max-height:20rem)]:overflow-visible">
                  <div className="space-y-2.5">
                    <span className={filterLabel}>Availability</span>
                    <Button
                      type="button"
                      variant={availableOnly ? 'default' : 'outline'}
                      onClick={toggleAvailable}
                      aria-pressed={availableOnly}
                      className="h-11 w-full justify-between rounded-xl px-4 text-xs font-bold"
                    >
                      <span>Available copies only</span>
                      <span>{availableOnly ? 'On' : 'Off'}</span>
                    </Button>
                  </div>

                  <div className="space-y-2.5">
                    <span className={filterLabel}>Sort by</span>
                    <Select value={sortBy} onValueChange={changeSort}>
                      <SelectTrigger aria-label="Sort books (mobile)" className="app-toolbar-control min-h-11 w-full border-border/50 bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {sortOptions.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                  {sections.length > 0 && (
                    <div className="space-y-2.5">
                      <span className={filterLabel}>Section</span>
                      {sectionSelect('Section (mobile)', 'w-full')}
                    </div>
                  )}

                  <div className="space-y-2.5">
                    <span className={filterLabel}>Categories</span>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant={categoryIds.length === 0 ? 'default' : 'outline'}
                        aria-pressed={categoryIds.length === 0}
                        onClick={clearCategories}
                        className="h-11 rounded-xl px-4 text-xs font-bold"
                      >
                        All Categories
                      </Button>
                      {categories.map((category) => {
                        const isSelected = categoryIds.includes(category.id);
                        return (
                          <Button
                            key={category.id}
                            type="button"
                            variant={isSelected ? 'default' : 'outline'}
                            aria-pressed={isSelected}
                            onClick={() => toggleCategory(category.id)}
                            className="h-auto min-h-11 max-w-full whitespace-normal rounded-xl py-2 px-4 text-xs font-bold"
                          >
                            {category.name}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="p-4 border-t border-border/10 bg-muted/5 flex gap-3">
                  <Button type="button" variant="outline" onClick={clearFilters} className="h-11 flex-1 rounded-xl text-xs font-bold">
                    Reset
                  </Button>
                  <SheetClose asChild>
                    <Button type="button" className="h-11 flex-1 rounded-xl text-xs font-bold">
                      Done
                    </Button>
                  </SheetClose>
                </div>
              </SheetContent>
            </Sheet>
          </div>

          {/* Desktop inline filter + sort bar */}
          <div className="hidden lg:contents">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="outline"
                  size="sm"
                  className={cn(
                    "app-toolbar-control max-w-full justify-between border-border/50 bg-background px-3",
                    categoryIds.length > 0 && "border-primary/20 bg-primary/5 text-primary hover:bg-primary/10"
                  )}
                >
                  <span className="truncate">
                    {categoryIds.length === 0 
                      ? "All Categories" 
                      : categoryIds.length === 1 
                        ? categories.find(c => c.id === categoryIds[0])?.name || "1 Category"
                        : `${categoryIds.length} Categories`}
                  </span>
                  <ChevronDown className="ml-2 h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56 max-h-[300px] overflow-y-auto no-scrollbar bg-card border border-border/10 rounded-xl">
                <DropdownMenuCheckboxItem
                  checked={categoryIds.length === 0}
                  onCheckedChange={clearCategories}
                  className="text-xs font-medium cursor-pointer"
                >
                  All Categories
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator className="bg-border/10" />
                {categories.map((category) => (
                  <DropdownMenuCheckboxItem
                    key={category.id}
                    checked={categoryIds.includes(category.id)}
                    onCheckedChange={() => toggleCategory(category.id)}
                    className="text-xs font-medium cursor-pointer"
                  >
                    {category.name}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {sectionSelect('Section', 'min-w-36')}

            <Button
              type="button"
              variant={availableOnly ? 'secondary' : 'outline'}
              size="sm"
              onClick={toggleAvailable}
              aria-pressed={availableOnly}
              className={cn(
                "app-toolbar-control px-3",
                availableOnly ? "bg-primary/10 text-primary border-primary/20 hover:bg-primary/20" : "border-border/50 bg-background"
              )}
            >
              Available
            </Button>

            <Select value={sortBy} onValueChange={changeSort}>
              <SelectTrigger aria-label="Sort books" className="app-toolbar-control min-h-11 min-w-36 border-border/50 bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sortOptions.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>

          </div>

          <ViewModeToggle value={viewMode} onChange={setViewMode} ariaLabel="Catalog view mode" />

          {(activeFilterCount > 0 || search.text) && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="app-toolbar-control hidden px-3 text-muted-foreground lg:inline-flex">
              Reset
            </Button>
          )}
        </div>
      }
      pagination={
        totalBooks > 0 ? (
          <CompactPagination
            page={page}
            totalItems={totalBooks}
            pageSize={pageSize}
            onPageChange={(next) => update({ page: next })}
            pageSizeOptions={CATALOG_PAGE_SIZES}
            onPageSizeChange={(size) => update({ perPage: size === DEFAULT_CATALOG_PAGE_SIZE ? '' : size })}
            itemLabel="books"
          />
        ) : null
      }
    >
      <p className="sr-only" role="status">{isSearchSettled ? `${totalBooks} ${totalBooks === 1 ? "book" : "books"} found.` : "Searching..."}</p>
      <div className={cn("w-full transition-opacity", isPending && "opacity-50")}>
        {viewMode === 'table' ? (
          books.length > 0 ? (
            <CatalogTable
              books={books}
              reservedBooksMap={reservedBooksMap}
              onReserveSuccess={handleReserveSuccess}
              onCancelSuccess={handleCancelSuccess}
              columnSort={(column) => bookColumnSort(sortBy, column, changeSort)}
            />
          ) : null
        ) : (
          <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4">
            {books.map((book, index) => (
              <StudentBookCard
                key={book.id}
                book={book}
                priority={index < 4}
                reservedInfo={reservedBooksMap.get(book.id)}
                onReserveSuccess={(reservation) => handleReserveSuccess(book.id, reservation)}
                onCancelSuccess={() => handleCancelSuccess(book.id)}
              />
            ))}
          </div>
        )}

        {books.length === 0 && !isSearchSettled && (
          // Don't claim "no results" while a search is still in flight.
          <div className="flex min-h-[320px] items-center justify-center text-sm text-muted-foreground">
            Searching...
          </div>
        )}

        {books.length === 0 && isSearchSettled && (
          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border/40 bg-muted/10 px-4 py-20 text-center">
            <div className="mb-4 rounded-full bg-primary/5 p-5 text-primary/40 ring-1 ring-primary/10">
              <Search className="h-10 w-10" />
            </div>
            <h2 className="text-xl font-bold tracking-tight text-foreground">No matching books found</h2>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground leading-relaxed">
              We couldn&apos;t find any titles matching your current search criteria. Try broadening your terms or clear all filters.
            </p>
            <Button variant="outline" onClick={clearFilters} className="mt-8 rounded-lg font-semibold px-6">
              Clear all filters
            </Button>
          </div>
        )}
      </div>
    </AdminTableShell>
  );
}
