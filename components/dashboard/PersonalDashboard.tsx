'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, RefreshCw, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { BookDetailModal } from '@/components/catalog/BookDetailModal';
import { CancelReservationDialog } from '@/components/catalog/CancelReservationDialog';
import type { LibraryCard } from '@/components/library/DigitalCard';
import { LazyMyCard } from '@/components/library/LazyMyCard';
import { useLiveRefresh } from '@/components/providers/RealtimeProvider';
import { Card } from '@/components/ui/card';
import { CardLink } from '@/components/ui/card-action';
import type { BorrowingRecord } from '@/lib/actions/history';
import { cancelReservation } from '@/lib/actions/reservations';
import type { Book, Reservation, UserPermissions } from '@/lib/types';
import { formatDisplayTime } from '@/lib/utils';
import { ActivitySection } from './ActivitySection';
import { AnnouncementBanner } from './AnnouncementBanner';
import { LiveActivityTicker } from './LiveActivityTicker';
import { errorText } from '@/lib/action-error';
import { SupportSection } from './SupportSection';

interface PersonalDashboardProps {
  card: LibraryCard;
  /** Set only for active Library Staff: which desk shortcuts they get. */
  deskPermissions?: UserPermissions | null;
  borrows: BorrowingRecord[];
  reservations: Reservation[];
  attendanceLogs: { id: string; check_in_at: string; check_out_at: string | null }[];
  faqs: { question: string; answer: string }[];
}

/** The dashboard of patrons and Library Staff. */
export function PersonalDashboard({ card, deskPermissions, borrows, reservations, attendanceLogs, faqs }: PersonalDashboardProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [selectedBookId, setSelectedBookId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  // The Cancel button only asks; the reservation is released after the patron confirms in the dialog.
  const [pendingCancel, setPendingCancel] = useState<{ id: string; title: string } | null>(null);

  // Live: one merged refresh. Patrons only receive their own borrows, holds, visits and card;
  // books also changes when a copy is borrowed or returned (count trigger).
  useLiveRefresh(['borrowing_records', 'reservations', 'library_cards', 'books', 'profiles', 'attendance', 'system_settings']);

  const confirmCancel = () => {
    if (!pendingCancel) return;
    startTransition(async () => {
      try {
        const result = await cancelReservation(pendingCancel.id);
        if (!result.success) throw new Error(result.error || 'Cancellation failed');
        toast.success(`Reservation for "${pendingCancel.title}" cancelled.`);
        setPendingCancel(null);
        router.refresh();
      } catch (error) {
        toast.error(errorText(error, 'Cancellation failed'));
      }
    });
  };

  const activeVisit = attendanceLogs.find((log) => !log.check_out_at);
  const selectedBook = [...reservations, ...borrows].find(({ books }) => books?.id === selectedBookId)?.books;
  const shortcuts = [
    { label: 'Circulation Desk', detail: 'Borrow & return books', href: '/circulation', icon: RefreshCw, show: deskPermissions?.manage_circulation },
    { label: 'Attendance Logs', detail: 'Scanner & visitor logs', href: '/attendance?view=logs', icon: UserCheck, show: deskPermissions?.manage_attendance },
    { label: 'Catalog', detail: 'Search & explore books', href: '/student-catalog', icon: BookOpen, show: true },
  ].filter(({ show }) => show);

  return (
    <div className="relative flex flex-col gap-6 overflow-x-clip">
      <LiveActivityTicker />

      <Card className="space-y-4 overflow-hidden rounded-xl border border-border/20 bg-card/30 p-3 shadow-sm sm:p-7">
        <LazyMyCard card={card} />
        {activeVisit && (
          <div className="flex items-center justify-between rounded-xl border border-green-500/20 bg-green-500/[0.03] px-3 py-2.5">
            <span className="flex items-center gap-3 text-[0.6875rem] font-bold uppercase tracking-widest text-green-700">
              <span className="h-2 w-2 animate-pulse rounded-full bg-green-500" aria-hidden="true" />
              Currently Timed In
            </span>
            <span className="text-[0.6875rem] font-bold text-green-700">Since {formatDisplayTime(activeVisit.check_in_at)}</span>
          </div>
        )}
      </Card>

      {deskPermissions && Object.values(deskPermissions).some(Boolean) && (
        <section aria-label="Assistant Desk Shortcuts" className="space-y-3 rounded-xl border border-border/20 bg-card/30 p-4 shadow-sm">
          <div className="flex items-center gap-2 border-b border-border/20 pb-2">
            <div className="h-1.5 w-1.5 rounded-full bg-primary" />
            <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Assistant Desk Shortcuts</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {shortcuts.map(({ label, detail, href, icon: Icon }) => (
              <CardLink
                key={href}
                href={href}
                className="group flex items-center gap-3 border-border/30 p-4 shadow-none transition-all hover:border-primary/20 hover:bg-muted/20"
              >
                <span className="shrink-0 rounded-lg bg-primary/10 p-2 text-primary transition-transform group-hover:scale-105">
                  <Icon size={16} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-foreground">{label}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">{detail}</span>
                </span>
              </CardLink>
            ))}
          </div>
        </section>
      )}

      <AnnouncementBanner />

      <ActivitySection
        activeBorrows={borrows}
        reservations={reservations}
        attendanceLogs={attendanceLogs}
        onOpenBook={(id) => {
          setSelectedBookId(id);
          setModalOpen(true);
        }}
        onCancelReservation={(id, title) => setPendingCancel({ id, title })}
        isPending={isPending}
      />

      <CancelReservationDialog
        open={pendingCancel !== null}
        onOpenChange={(open) => { if (!open && !isPending) setPendingCancel(null); }}
        bookTitle={pendingCancel?.title ?? ''}
        isReady={reservations.some(({ id, status }) => id === pendingCancel?.id && status === 'READY')}
        isCancelling={isPending}
        onConfirmCancel={confirmCancel}
      />

      <SupportSection faqs={faqs} />

      <BookDetailModal
        bookId={selectedBookId}
        open={modalOpen}
        onOpenChange={setModalOpen}
        variant="student"
        initialData={selectedBook as Partial<Book> | undefined}
      />
    </div>
  );
}
