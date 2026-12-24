'use client';

import { useEffect, useState, useCallback } from 'react';
import { useLiveChanges } from '@/components/providers/RealtimeProvider';
import { getBookCopyTitle } from '@/lib/actions/dashboard';
import { Zap, BookOpen, History, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface LibraryEvent {
  id: string;
  type: 'borrow' | 'return' | 'book_add';
  title: string;
}

interface ToastItemProps {
  event: LibraryEvent;
  onDismiss: (id: string) => void;
}

function ToastItem({ event, onDismiss }: ToastItemProps) {
  useEffect(() => {
    const timer = setTimeout(() => {
      onDismiss(event.id);
    }, 8000); // 8 seconds auto-dismiss
    return () => clearTimeout(timer);
  }, [event.id, onDismiss]);

  return (
    <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-border/50 bg-background/95 p-3 shadow-lg animate-in fade-in-0 slide-in-from-right-10 duration-300">
      <div className={cn(
        "p-2 rounded-xl text-white shrink-0",
        event.type === 'borrow' ? "bg-primary" : 
        event.type === 'return' ? "bg-emerald-500" : "bg-amber-500"
      )}>
        {event.type === 'borrow' ? <BookOpen size={14} /> : 
         event.type === 'return' ? <History size={14} /> : <Zap size={14} />}
      </div>
      <div className="flex-1 min-w-0 pr-1">
         <p className="text-[0.6875rem] font-black uppercase tracking-widest opacity-50">
            {event.type === 'borrow' ? 'Borrow Processed' : 
             event.type === 'return' ? 'Return Confirmed' : 'New Arrival'}
         </p>
         <p className="line-clamp-2 break-words text-xs font-bold text-foreground/90">{event.title}</p>
      </div>
      <button
        type="button"
        onClick={() => onDismiss(event.id)}
        className="grid size-6 touch:size-11 place-items-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
        aria-label={`Close notification for ${event.title}`}
      >
        <X size={14} />
      </button>
    </div>
  );
}

export function LiveActivityTicker() {
  const [events, setEvents] = useState<LibraryEvent[]>([]);

  const handleDismiss = useCallback((id: string) => {
    setEvents(prev => prev.filter(event => event.id !== id));
  }, []);

  const addEvents = useCallback((added: LibraryEvent[]) => {
    // Later rows are newer, so they go on top.
    if (added.length) setEvents(prev => [...[...added].reverse(), ...prev].slice(0, 3));
  }, []);

  // Only new rows matter, and at most the three that fit on screen.
  useLiveChanges(['borrowing_records', 'books'], (change) => {
    if (change.op !== 'INSERT') return;
    const rows = change.rows.slice(0, 3);
    if (change.table === 'books') {
      addEvents(rows.map((row) => ({
        id: String(row.id),
        type: 'book_add' as const,
        title: String(row.title ?? 'New title'),
      })));
      return;
    }
    void Promise.all(rows.filter((row) => row.book_copy_id).map(async (row) => ({
      id: String(row.id),
      type: (row.status === 'RETURNED' ? 'return' : 'borrow') as LibraryEvent['type'],
      title: await getBookCopyTitle(String(row.book_copy_id)),
    }))).then(addEvents, () => undefined);
  });

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col gap-2 overflow-hidden pointer-events-none fixed bottom-4 right-4 z-50 p-4 md:p-0 w-full max-w-[calc(100vw-2rem)] md:max-w-xs"
    >
      {events.map((event) => (
        <ToastItem key={event.id} event={event} onDismiss={handleDismiss} />
      ))}
    </div>
  );
}

