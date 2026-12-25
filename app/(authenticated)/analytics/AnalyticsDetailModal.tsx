"use client";
import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { getAnalyticsDetail, type AnalyticsSelection, type AnalyticsDetailRow } from '@/lib/actions/analytics';
import { BookDetailModal } from '@/components/catalog/BookDetailModal';
import { BorrowerDetailsModal, type BorrowerSummary } from '@/components/common/BorrowerDetailsModal';
import { CompactPagination } from '@/components/ui/compact-pagination';
import { count } from '@/lib/format-count';
import { formatDisplayDate } from '@/lib/utils';
export function AnalyticsDetailModal({ selection, onClose }: { selection: AnalyticsSelection; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: AnalyticsDetailRow[]; total: number } | null>(null);
  const recordsRef = useRef<HTMLDivElement>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [book, setBook] = useState<string | null>(null);
  const [borrower, setBorrower] = useState<BorrowerSummary | null>(null);
  useEffect(() => {
    let active = true;
    getAnalyticsDetail(selection, page).then(result => { if (active) { setData(result); setTotal(result.total); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [selection, page, attempt]);
  const changePage = (next: number) => { setData(null); setError(false); setPage(next); if (recordsRef.current) recordsRef.current.scrollTop = 0; };
  return <>
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      {/* A landscape phone has no room for a fixed header and footer, so the whole dialog scrolls there. */}
      <DialogContent className="flex max-h-[85dvh] flex-col overflow-hidden sm:max-w-2xl [@media(max-height:31.25rem)]:block [@media(max-height:31.25rem)]:max-h-[95dvh] [@media(max-height:31.25rem)]:space-y-3 [@media(max-height:31.25rem)]:overflow-y-auto">
        <DialogHeader className="shrink-0 pr-8"><DialogTitle>{selection.title}</DialogTitle>
          <DialogDescription>{formatDisplayDate(selection.from)}{selection.to !== selection.from && ` – ${formatDisplayDate(selection.to)}`} · Manila time</DialogDescription></DialogHeader>
        <div ref={recordsRef} role="region" aria-label="Analytics records" tabIndex={0} className="-ml-1 min-h-0 overflow-y-auto overscroll-contain px-1 [@media(max-height:31.25rem)]:overflow-visible">
        {error ? <div role="alert" className="space-y-2 text-sm"><p>Records could not be loaded.</p><button type="button" className="underline touch:min-h-11" onClick={() => { setError(false); setAttempt(n => n + 1); }}>Retry</button></div>
          : !data ? <p role="status" className="text-sm text-muted-foreground">Loading records…</p>
          : <><p className="text-sm text-muted-foreground">{count(data.total, 'record')}</p>
            {!data.rows.length ? <p className="py-8 text-center text-sm">No records for this selection.</p> :
              <ul className="divide-y divide-border">{data.rows.map(row => <li key={row.id} className="space-y-1 py-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  {row.book_id ? <button type="button" className="min-w-0 break-words text-left font-medium hover:underline touch:min-h-11" onClick={() => setBook(row.book_id)}>{row.book_title || 'Book details'}</button> : <span>Library visit</span>}
                  <time className="text-xs text-muted-foreground">{new Date(row.occurred_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}</time>
                </div>
                {row.borrower_id ? <button type="button" className="min-w-0 break-words text-left text-muted-foreground hover:underline touch:min-h-11" onClick={() => setBorrower({ id: row.borrower_id!, full_name: row.borrower_name, email: row.email, student_id: row.student_id })}>{row.borrower_name || 'Borrower details'}</button> : <span>Unavailable borrower</span>}
                <span className="ml-3 text-xs text-muted-foreground">{row.status.replaceAll('_', ' ')}</span>
              </li>)}</ul>}
          </>}
        </div>
        {total !== null && <div className="shrink-0 border-t border-border pt-3">
          <CompactPagination page={page} totalItems={total} pageSize={20} onPageChange={changePage} itemLabel="records" disabled={!data} />
        </div>}
      </DialogContent>
    </Dialog>
    {book && <BookDetailModal key={book} bookId={book} open variant="read_only" onOpenChange={(open) => { if (!open) setBook(null); }} />}
    <BorrowerDetailsModal borrower={borrower} canOpenProfile onClose={() => setBorrower(null)} />
  </>;
}
