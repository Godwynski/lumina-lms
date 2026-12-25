'use client';

import { useState } from 'react';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, BookMarked, BookOpen, Check, ChevronDown, Library, RefreshCw, UserCheck, Users,
} from 'lucide-react';
import { BookDetailModal } from '@/components/catalog/BookDetailModal';
import { BookCover } from '@/components/common/BookCover';
import type { LibraryCard } from '@/components/library/DigitalCard';
import { LazyMyCard } from '@/components/library/LazyMyCard';
import { useLiveRefresh } from '@/components/providers/RealtimeProvider';
import { Card } from '@/components/ui/card';
import { CardButton, CardLink } from '@/components/ui/card-action';
import type { getDashboardStats } from '@/lib/actions/dashboard';
import { count as countOf } from '@/lib/format-count';
import { cn } from '@/lib/utils';
import { LiveActivityTicker } from './LiveActivityTicker';

interface StaffDashboardProps {
  stats: Awaited<ReturnType<typeof getDashboardStats>>;
  card: LibraryCard;
}

export function StaffDashboard({ stats, card }: StaffDashboardProps) {
  const [selectedBookId, setSelectedBookId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [showCard, setShowCard] = useState(true);
  useLiveRefresh(['borrowing_records', 'reservations', 'library_cards', 'books', 'profiles', 'attendance']);

  const tasks = [
    { label: 'Card Applications', count: stats.pendingApprovals, detail: 'pending review', href: '/users?tab=review', icon: Users },
    { label: 'Overdue Borrows', count: stats.overdueBorrows, detail: 'to review', href: '/history?view=logs&status=OVERDUE', icon: AlertTriangle, urgent: true },
    { label: 'Holds Ready', count: stats.readyHolds, detail: 'waiting for pickup', href: '/circulation', icon: BookMarked },
  ].filter((task) => task.count > 0);
  const pending = tasks.reduce((total, task) => total + task.count, 0);

  const metrics = [
    { label: "Today's Visitors", value: stats.attendanceToday, href: '/attendance?view=logs', icon: UserCheck },
    { label: 'Active Borrows', value: stats.activeBorrows, href: '/history?view=logs&status=ACTIVE', icon: RefreshCw },
    { label: 'Inventory', value: stats.totalBooks, href: '/inventory', icon: BookMarked },
    { label: 'User Directory', value: stats.totalUsers, href: '/users', icon: Users },
  ];

  return (
    <div className="relative flex flex-col gap-6 overflow-x-hidden">
      <LiveActivityTicker />

      <section aria-label="Action Center" className="space-y-3 rounded-xl border border-border/40 bg-card p-4">
        <div className="flex items-center justify-between border-b border-border/30 pb-2.5">
          <div className="flex items-center gap-2">
            <div className={cn('h-1.5 w-1.5 rounded-full', tasks.length ? 'bg-foreground' : 'bg-muted-foreground/30')} />
            <h2 className="text-sm font-semibold text-foreground">Action Center</h2>
          </div>
          {pending > 0 && <span className="text-xs text-muted-foreground">{countOf(pending, 'pending task')}</span>}
        </div>

        {tasks.length === 0 ? (
          <p className="flex items-center gap-2.5 rounded-lg border border-border/40 bg-muted/20 p-3 text-xs text-muted-foreground">
            <Check size={14} aria-hidden="true" />
            All caught up. No pending tasks.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-[repeat(auto-fill,minmax(max(12rem,30%),1fr))]">
            {tasks.map(({ label, count, detail, href, icon: Icon, urgent }) => (
              <CardLink
                key={label}
                href={href}
                className="group flex items-center justify-between rounded-lg border-border/40 p-3.5 shadow-none transition-colors hover:border-border hover:bg-muted/40"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className={cn('shrink-0 rounded-md p-2 transition-colors', urgent ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground group-hover:text-foreground')}>
                    <Icon size={15} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-foreground">{label}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">{count}</span> {detail}
                    </span>
                  </span>
                </span>
                <ArrowRight size={14} className="ml-2 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" aria-hidden="true" />
              </CardLink>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Library totals" className="grid grid-cols-[repeat(auto-fit,minmax(max(7rem,40%),1fr))] gap-3.5 sm:gap-4 lg:grid-cols-[repeat(auto-fill,minmax(max(8.5rem,22%),1fr))]">
        {metrics.map(({ label, value, href, icon: Icon }) => (
          <CardLink
            key={label}
            href={href}
            className="group flex flex-col justify-between border-border/40 p-4 transition-all max-[18.6875rem]:p-3 hover:border-primary/30 hover:shadow-md sm:p-5"
          >
            <span className="mb-3 flex items-start justify-between gap-1 sm:mb-4">
              <span className="text-xs font-semibold text-muted-foreground transition-colors group-hover:text-foreground">{label}</span>
              <span className="shrink-0 rounded-lg bg-primary/10 p-2 text-primary transition-transform group-hover:scale-105">
                <Icon size={16} aria-hidden="true" />
              </span>
            </span>
            <span className="flex items-end justify-between gap-2">
              <span className="text-2xl font-bold tabular-nums tracking-tight text-foreground sm:text-3xl">{value}</span>
              <ArrowUpRight size={15} className="text-muted-foreground transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden="true" />
            </span>
          </CardLink>
        ))}
      </section>

      <section className="rounded-xl border border-border/40 bg-card p-4 shadow-sm">
        <div className="mb-4 flex items-center gap-2 border-b border-border/30 pb-3">
          <BookOpen size={14} className="text-primary" aria-hidden="true" />
          <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Recently Cataloged Books</h2>
        </div>
        {stats.recentBooks.length === 0 ? (
          <p className="py-4 text-center text-xs font-medium text-muted-foreground">No recent additions</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 2xl:grid-cols-5">
            {stats.recentBooks.map((book) => (
              <CardButton
                key={book.id}
                onClick={() => {
                  setSelectedBookId(book.id);
                  setModalOpen(true);
                }}
                className="group flex items-center gap-3 border-border/30 p-3 transition-all hover:border-primary/20 hover:bg-muted/20 hover:shadow-md"
              >
                <span className="relative h-12 w-9 shrink-0 overflow-hidden rounded bg-muted/30 shadow-sm ring-1 ring-border/15 transition-all group-hover:ring-primary/25">
                  <BookCover src={book.cover_url} sizes="36px" className="transition-transform duration-300 group-hover:scale-105" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 break-words text-sm font-semibold text-foreground transition-colors group-hover:text-primary">{book.title}</span>
                  <span className="mt-0.5 line-clamp-2 break-words text-xs text-muted-foreground">{book.author}</span>
                </span>
              </CardButton>
            ))}
          </div>
        )}
      </section>

      <section aria-label="My Library Card">
        <Card className="overflow-hidden rounded-xl border border-border/40 bg-card/70 p-4 shadow-sm sm:p-6">
          <div className={cn('flex items-center justify-between gap-2', showCard && 'mb-4 border-b border-border/30 pb-3')}>
            <div className="flex items-center gap-2">
              <Library size={14} className="text-primary" aria-hidden="true" />
              <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">My Library Card</h2>
            </div>
            <button
              type="button"
              aria-expanded={showCard}
              onClick={() => setShowCard((shown) => !shown)}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground touch:min-h-11"
            >
              {showCard ? 'Hide card' : 'Show card'}
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showCard && 'rotate-180')} aria-hidden="true" />
            </button>
          </div>
          {showCard && <LazyMyCard card={card} />}
        </Card>
      </section>

      <BookDetailModal bookId={selectedBookId} open={modalOpen} onOpenChange={setModalOpen} variant="student" />
    </div>
  );
}
