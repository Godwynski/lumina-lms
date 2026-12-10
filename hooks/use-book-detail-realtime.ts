'use client';

import { useEffect, useRef } from 'react';
import { useLiveChanges } from '@/components/providers/RealtimeProvider';

/** Calls `refresh` (500 ms after the last change) when this title, its copies or its holds change. */
export function useBookDetailRealtime(bookId: string | null, refresh: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  useLiveChanges(['books', 'book_copies', 'reservations'], (change) => {
    if (!bookId) return;
    const mine = change.op === 'RESYNC'
      ? !change.initial
      : change.rows.some((row) => (change.table === 'books' ? row.id : row.book_id) === bookId);
    if (!mine) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(refresh, 500);
  });
}
