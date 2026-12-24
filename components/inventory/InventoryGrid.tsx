import { memo } from "react";
import { PackageSearch, Plus, SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { Book } from "@/lib/types";
import { ModernBookCard } from "./ModernBookCard";

interface InventoryGridProps {
  books: Book[];
  canManage?: boolean;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
}

// Typing in the search box re-renders the page, not the cards.
const BookCard = memo(ModernBookCard);

export function InventoryGrid({ books, canManage = true, hasActiveFilters = false, onClearFilters }: InventoryGridProps) {
  if (books.length > 0) {
    return (
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {books.map((book, index) => (
          <BookCard key={book.id} book={book} priority={index < 6} canManage={canManage} />
        ))}
      </div>
    );
  }

  return hasActiveFilters ? (
    <EmptyState
      variant="no-results"
      icon={SearchX}
      title="No matches found"
      description="No inventory items match your current search or filters."
      action={onClearFilters ? { label: "Clear all filters", onClick: onClearFilters } : undefined}
      contentClassName="min-h-[380px]"
    />
  ) : (
    <EmptyState
      variant="first-use"
      icon={PackageSearch}
      title="No books in inventory yet"
      description="No physical assets have been added to the catalog yet."
      action={canManage ? { href: "/inventory/add", label: "Add Book", icon: Plus } : undefined}
      contentClassName="min-h-[420px]"
    />
  );
}
