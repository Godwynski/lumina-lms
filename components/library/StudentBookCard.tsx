"use client";

import { m } from "framer-motion";
import Image from "next/image";
import { useState } from "react";
import { BookOpen, Ticket } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Book } from "@/lib/types";
import { ReserveTitleButton } from "@/components/common/ReserveTitleButton";
import { BookDetailModal } from "@/components/catalog/BookDetailModal";

const DEFAULT_COVER = "/images/default-book-cover.png";

interface StudentBookCardProps {
  book: Book;
  priority?: boolean;
  reservedInfo?: {
    status: string;
    queuePosition: number;
    holdExpiresAt?: string | null;
  };
  onReserveSuccess?: (queuePosition: number, status: "READY" | "ACTIVE", holdExpiresAt?: string | null) => void;
  onCancelSuccess?: () => void;
}

export function StudentBookCard({ book, priority, reservedInfo, onReserveSuccess, onCancelSuccess }: StudentBookCardProps) {
  const isReady = reservedInfo?.status === "READY";
  const [modalOpen, setModalOpen] = useState(false);
  // Derived from the prop so an updated cover shows up; only a failed URL falls back.
  const [failedCover, setFailedCover] = useState<string | null>(null);
  const [defaultCoverFailed, setDefaultCoverFailed] = useState(false);
  const [loadedCover, setLoadedCover] = useState<string | null>(null);
  const coverUrl = book.cover_url?.trim();
  const activeCover = coverUrl && coverUrl !== failedCover ? coverUrl : DEFAULT_COVER;
  const isCoverLoaded = loadedCover === activeCover;

  const handleCoverError = () => {
    if (activeCover === DEFAULT_COVER) {
      setDefaultCoverFailed(true);
    } else {
      setFailedCover(activeCover);
    }
  };
  
  return (
    <m.div
      layout
      initial={{ opacity: 0, scale: 0.95, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      whileHover={{ y: -4 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="group relative h-full"
    >
      <div className="h-full">
        <article className="relative flex h-full flex-col overflow-hidden rounded-xl border border-input/60 bg-card p-3 shadow-sm transition-all hover:bg-accent/50 hover:border-primary/40 hover:shadow-lg">
          <div className="mb-3 flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="mb-2">
                <h3 className="line-clamp-2 text-sm font-bold leading-tight text-foreground transition-colors group-hover:text-primary">
                  <button type="button" className="cursor-pointer text-left after:absolute after:inset-0 after:z-10 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary" aria-label={`View details for ${book.title}`} onClick={() => setModalOpen(true)}>
                    {book.title}
                  </button>
                </h3>
                <p className="mt-1 truncate text-xs font-semibold text-muted-foreground">by {book.author}</p>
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
              {(activeCover !== DEFAULT_COVER || !defaultCoverFailed) && (
                <Image 
                  key={activeCover}
                  src={activeCover}
                  alt={`Cover of ${book.title}`}
                  fill 
                  className={`object-cover transition-opacity duration-200 ${isCoverLoaded ? "opacity-100" : "opacity-0"}`} 
                  sizes="64px"
                  priority={priority}
                  unoptimized={activeCover !== DEFAULT_COVER}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth <= 1 || img.naturalHeight <= 1) {
                      handleCoverError();
                    } else {
                      setLoadedCover(activeCover);
                    }
                  }}
                  onError={handleCoverError}
                />
              )}
            </div>
          </div>

          <footer className="mt-auto grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 border-t border-border pt-3">
            {book.available_copies === 0 ? (
              <Badge variant="destructive" className="justify-self-start whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight">
                Out of Stock
              </Badge>
            ) : (
              <Badge variant="secondary" className="justify-self-start whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-tight tabular-nums">
                {book.available_copies}<span className="sr-only"> available</span> / {book.total_copies}<span className="sr-only"> total copies</span>
              </Badge>
            )}
            
            <div className="relative z-20 flex min-h-8 min-w-0 items-center justify-end">
              {book.total_copies === 0 && !reservedInfo ? (
                <span className="text-xs text-muted-foreground">Unavailable</span>
              ) : <ReserveTitleButton
                bookId={book.id}
                isAvailable={book.available_copies > 0}
                hasExistingReservation={!!reservedInfo}
                isReady={isReady}
                queuePosition={reservedInfo?.queuePosition}
                holdExpiresAt={reservedInfo?.holdExpiresAt}
                variant="outline"
                size="sm"
                className="h-auto min-h-8 max-w-full whitespace-normal rounded-lg px-2.5 py-1 text-center text-xs leading-tight"
                onReserveSuccess={onReserveSuccess}
              />}
            </div>
          </footer>

          {/* Tactile progress bar at the bottom */}
          <div className="absolute bottom-0 left-0 h-1 w-full bg-muted/20">
            <m.div 
              initial={{ width: 0 }}
              animate={{ width: `${(book.available_copies / (book.total_copies || 1)) * 100}%` }}
              className="h-full bg-primary"
            />
          </div>
        </article>
      </div>

      <BookDetailModal
        bookId={book.id}
        open={modalOpen}
        onOpenChange={setModalOpen}
        variant="student"
        initialData={book}
        onCancelSuccess={onCancelSuccess}
      />
    </m.div>
  );
}
