'use client';

import { useEffect, useState, useCallback } from 'react';
import { useLiveChanges } from '@/components/providers/RealtimeProvider';
import { getBookCopyTitle } from '@/lib/actions/dashboard';
import { AnimatePresence, m } from 'framer-motion';
import { Zap, BookOpen, History, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface LibraryEvent {
  id: string;
  type: 'borrow' | 'return' | 'book_add' | 'user_add';
  title: string;
  timestamp: string;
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
    <m.div
      initial={{ opacity: 0, x: 50, scale: 0.9 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8, filter: 'blur(4px)' }}
      className={cn(
        "flex items-center gap-3 p-3 rounded-2xl border backdrop-blur-md shadow-lg pointer-events-auto",
        "bg-background/80 border-border/50 shadow-primary/5"
      )}
    >
      <div className={cn(
        "p-2 rounded-xl text-white shrink-0",
        event.type === 'borrow' ? "bg-primary" : 
        event.type === 'return' ? "bg-emerald-500" : "bg-amber-500"
      )}>
        {event.type === 'borrow' ? <BookOpen size={14} /> : 
         event.type === 'return' ? <History size={14} /> : <Zap size={14} />}
      </div>
      <div className="flex-1 min-w-0 pr-1">
         <p className="text-[11px] font-black uppercase tracking-widest opacity-50">
            {event.type === 'borrow' ? 'Borrow Processed' : 
             event.type === 'return' ? 'Return Confirmed' : 'New Arrival'}
         </p>
         <p className="text-xs font-bold truncate text-foreground/90">{event.title}</p>
      </div>
      <button
        type="button"
        onClick={() => onDismiss(event.id)}
        className="grid size-6 place-items-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
        aria-label={`Close notification for ${event.title}`}
      >
        <X size={14} />
      </button>
    </m.div>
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
        timestamp: new Date().toISOString(),
      })));
      return;
    }
    void Promise.all(rows.filter((row) => row.book_copy_id).map(async (row) => ({
      id: String(row.id),
      type: (row.status === 'RETURNED' ? 'return' : 'borrow') as LibraryEvent['type'],
      title: await getBookCopyTitle(String(row.book_copy_id)),
      timestamp: new Date().toISOString(),
    }))).then(addEvents, () => undefined);
  });

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col gap-2 overflow-hidden pointer-events-none fixed bottom-4 right-4 z-50 p-4 md:p-0 w-full max-w-[calc(100vw-2rem)] md:max-w-xs"
    >
      <AnimatePresence initial={false}>
        {events.map((event) => (
          <ToastItem key={event.id} event={event} onDismiss={handleDismiss} />
        ))}
      </AnimatePresence>
    </div>
  );
}

