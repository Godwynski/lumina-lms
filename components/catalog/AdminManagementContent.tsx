'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BookCover } from '@/components/common/BookCover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { getBookAdminDetails } from '@/lib/actions/catalog';
import type { Book, BookCopyWithReservation } from '@/lib/types';
import { BookInfoPanel } from './admin/BookInfoPanel';
import { CopiesPanel } from './admin/CopiesPanel';
import { ReservationQueuePanel, type ReservationQueueEntry } from './admin/ReservationQueuePanel';

const TABS = [
  { value: 'copies', label: 'Copies & acquisition' },
  { value: 'book', label: 'Book information' },
];

interface AdminManagementContentProps {
  initialBook: Book;
  /** Loaded here when the parent has none yet. */
  initialCopies?: BookCopyWithReservation[];
  initialQueue?: ReservationQueueEntry[];
  onClose: () => void;
  canManage?: boolean;
}

export function AdminManagementContent({ initialBook, initialCopies, initialQueue, onClose, canManage = true }: AdminManagementContentProps) {
  const [{ book, copies, queue }, setDetails] = useState({ book: initialBook, copies: initialCopies, queue: initialQueue });
  const [tab, setTab] = useState('copies');

  // The parent sends newer details after a live change.
  useEffect(() => {
    setDetails((current) => ({ book: initialBook, copies: initialCopies ?? current.copies, queue: initialQueue ?? current.queue }));
  }, [initialBook, initialCopies, initialQueue]);

  const reload = useCallback(async () => {
    try {
      const { book, copies, queue } = await getBookAdminDetails(initialBook.id);
      setDetails((current) => ({ book: book ?? current.book, copies, queue }));
    } catch {
      toast.error('Could not load the latest copies. Close this and open it again.');
      setDetails((current) => ({ ...current, copies: current.copies ?? [] }));
    }
  }, [initialBook.id]);

  const isMissingCopies = !initialCopies;
  useEffect(() => {
    if (isMissingCopies) void reload();
  }, [isMissingCopies, reload]);

  return (
    <div className="space-y-5">
      <div className="flex min-w-0 items-start gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="relative aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-lg border border-border bg-muted sm:w-20">
          <BookCover src={book.cover_url} alt={book.title} sizes="96px" />
        </div>
        <div className="min-w-0 space-y-1">
          <h2 className="break-words text-xl font-semibold leading-tight tracking-tight sm:text-2xl">{book.title}</h2>
          <p className="break-words text-sm text-muted-foreground">{book.author}</p>
          <p className="pt-1 text-sm tabular-nums">
            <span className={book.available_copies ? 'text-emerald-800' : 'text-destructive'}>
              <span className="font-semibold">{book.available_copies ?? 0}</span> available
            </span>
            <span className="text-muted-foreground"> of {book.total_copies ?? 0} copies</span>
            {book.is_active === false && <span className="ml-2 rounded-full px-2 py-0.5 text-xs status-warning">Archived</span>}
          </p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList aria-label="Inventory book sections" className="h-auto min-h-11 w-full sm:w-fit">
          {TABS.map(({ value, label }) => (
            <TabsTrigger key={value} value={value} className="min-h-11 whitespace-normal text-xs sm:flex-none sm:whitespace-nowrap sm:px-4 sm:text-sm">{label}</TabsTrigger>
          ))}
        </TabsList>
        {/* Both stay mounted, so switching tabs keeps what was typed. */}
        <TabsContent value="book" forceMount hidden={tab !== 'book'}>
          <BookInfoPanel book={book} canManage={canManage} onChanged={reload} onArchived={onClose} />
        </TabsContent>
        <TabsContent value="copies" forceMount hidden={tab !== 'copies'} className="space-y-5">
          <CopiesPanel book={book} copies={copies} canManage={canManage} onChanged={reload} />
          <ReservationQueuePanel queue={queue ?? []} onCancelled={reload} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
