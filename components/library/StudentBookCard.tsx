"use client";

import { useState } from "react";
import { BookOpen, Ticket } from "lucide-react";
import { BookCover } from "@/components/common/BookCover";
import { Badge } from "@/components/ui/badge";
import { Book } from "@/lib/types";
import { ReserveTitleButton, type ReservationInfo } from "@/components/common/ReserveTitleButton";
import { BookDetailModal } from "@/components/catalog/BookDetailModal";

interface StudentBookCardProps {
  book: Book;
  priority?: boolean;
  reservedInfo?: ReservationInfo;
  onReserveSuccess?: (reservation: ReservationInfo) => void;
  onCancelSuccess?: () => void;
}

export function StudentBookCard({ book, priority, reservedInfo, onReserveSuccess, onCancelSuccess }: StudentBookCardProps) {
  const isReady = reservedInfo?.status === "READY";
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <div className="group relative h-full animate-in fade-in-0 zoom-in-95 duration-300">
        <article className="relative flex h-full flex-col overflow-hidden rounded-xl border border-input/60 bg-card p-3 shadow-sm transition-all hover:-translate-y-1 hover:bg-accent/50 hover:border-primary/40 hover:shadow-lg">
          <div className="mb-3 flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="mb-2">
                <h2 className="line-clamp-2 text-sm font-bold leading-tight text-foreground transition-colors group-hover:text-primary">
                  <button type="button" className="cursor-pointer text-left after:absolute after:inset-0 after:z-10 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary" aria-label={`View details for ${book.title}`} onClick={() => setModalOpen(true)}>
                    {book.title}
                  </button>
                </h2>
                <p className="mt-1 line-clamp-2 break-words text-xs font-semibold text-muted-foreground">by {book.author}</p>
              </div>

              <div className="flex min-h-5 flex-wrap items-center gap-1.5">
                 <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{book.section}</span>
                 {reservedInfo && !isReady && (
                    <Badge variant="outline" className="h-5 shrink-0 gap-1 border-primary/30 bg-primary/5 px-1.5 py-0 text-xs font-semibold text-primary">
                      <Ticket className="size-2.5" aria-hidden="true" />
                      #{reservedInfo.queuePosition}
                    </Badge>
                 )}
              </div>
            </div>

            <div className="relative flex h-24 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/40 bg-primary/5 text-primary/40 shadow-sm transition-transform duration-500 group-hover:scale-105 group-hover:rotate-2">
              <BookOpen className="h-5 w-5 shrink-0" aria-hidden="true" />
              <BookCover src={book.cover_url} alt={`Cover of ${book.title}`} sizes="64px" priority={priority} />
            </div>
          </div>

          <footer className="mt-auto grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 border-t border-border pt-3">
            {book.available_copies === 0 ? (
              <Badge variant="destructive" className="justify-self-start whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight">
                Out of Stock
              </Badge>
            ) : (
              <Badge variant="secondary" className="justify-self-start whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight tabular-nums">
                <span aria-hidden="true">{book.available_copies} / {book.total_copies} left</span>
                <span className="sr-only">{book.available_copies} of {book.total_copies} copies available</span>
              </Badge>
            )}
            
            <div className="relative z-20 flex min-h-8 min-w-0 items-center justify-end">
              {book.total_copies === 0 && !reservedInfo ? (
                <span className="text-xs text-muted-foreground">Unavailable</span>
              ) : <ReserveTitleButton
                bookId={book.id}
                isAvailable={book.available_copies > 0}
                reservation={reservedInfo}
                variant="outline"
                size="sm"
                className="h-auto min-h-8 max-w-full whitespace-normal rounded-lg px-2.5 py-1 text-center text-xs leading-tight"
                onReserveSuccess={onReserveSuccess}
              />}
            </div>
          </footer>

          {/* Tactile progress bar at the bottom */}
          <div className="absolute bottom-0 left-0 h-1 w-full bg-muted/20">
            <div className="h-full bg-primary transition-all" style={{ width: `${(book.available_copies / (book.total_copies || 1)) * 100}%` }} />
          </div>
        </article>

      <BookDetailModal
        bookId={book.id}
        open={modalOpen}
        onOpenChange={setModalOpen}
        variant="student"
        initialData={book}
        onCancelSuccess={onCancelSuccess}
      />
    </div>
  );
}
