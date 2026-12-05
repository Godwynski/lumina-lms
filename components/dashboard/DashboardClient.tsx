'use client';

import type { User } from '@supabase/supabase-js';
import { 
  Library, 
  Users, 
  RefreshCw, 
  BookOpen, 
  UserCheck, 
  AlertTriangle, 
  ArrowRight, 
  ArrowUpRight,
  BookMarked,
  ChevronDown,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { CardLink, CardButton } from '@/components/ui/card-action';
import { cancelReservation } from '@/lib/actions/reservations';
import { toast } from 'sonner';
import { useTransition, useMemo, useState, useEffect, use, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import Image from 'next/image';

import { resolveStudentId } from "@/lib/library-card-assets";
import { DEFAULT_STUDENT_FAQS } from "@/lib/actions/policy-constants";
import { createClient } from '@/lib/supabase/client';
import { Reservation, ProfileData, Book, Category } from '@/lib/types';
import type { BorrowingRecord } from '@/lib/actions/history';

import { LiveActivityTicker } from './LiveActivityTicker';
import { BookDetailModal } from '@/components/catalog/BookDetailModal';
import { CancelReservationDialog } from '@/components/catalog/CancelReservationDialog';
import { ActivitySection } from './ActivitySection';
import { AnnouncementBanner } from './AnnouncementBanner';
import { SupportSection } from './SupportSection';
import { ROLE_LABELS, getRoleLabel } from '@/components/common/RoleBadge';

const MyCardContainer = dynamic(() => import('@/components/library/MyCardContainer'), {
  ssr: false,
  loading: () => <div className="h-[200px] w-full animate-pulse rounded-xl bg-muted" />
});

type CardData = { card_number: string; status: string; expires_at: string } | null;
type FaqRow = { key: string; value: string | null };

type DashboardStats = {
  activeBorrows: number;
  pendingApprovals: number;
  myActiveBorrows: number;
  recentBooks: { id: string; title: string; author: string; cover_url: string | null; created_at: string }[];
  activeBorrowsList?: BorrowingRecord[];
  attendanceToday: number;
  totalBooks: number;
  totalUsers: number;
  overdueBorrows: number;
  readyHolds: number;
};

interface DashboardProps {
  user: User;
  role: string | null;
  statsPromise: Promise<DashboardStats>;
  profilePromise: Promise<{ data: ProfileData | null }>;
  cardPromise: Promise<{ data: CardData }>;
  faqPromise: Promise<{ data: FaqRow[] | null }>;
  reservationsPromise: Promise<Reservation[]>;
  inventoryBooksPromise: Promise<{ data: Book[]; count: number }>;
  inventoryCategoriesPromise: Promise<Category[]>;
  preferredView?: string;
  activeAttendance?: { id: string; check_in_at: string } | null;
  attendanceLogs: { id: string; check_in_at: string; check_out_at: string | null }[];
}

function RecentBookCover({ src }: { src?: string | null }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgSrc = failed || !src ? "/images/default-book-cover.png" : src;

  return (
    <span className="relative flex h-full w-full items-center justify-center bg-primary/5 text-primary/40">
      <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
      <Image
        src={imgSrc}
        alt=""
        fill
        className={`object-cover group-hover:scale-105 transition-all duration-300 ${loaded || failed || !src ? 'opacity-100' : 'opacity-0'}`}
        unoptimized
        onLoad={(e) => {
          const img = e.currentTarget;
          if (src && !failed && (img.naturalWidth <= 1 || img.naturalHeight <= 1)) {
            setFailed(true);
          } else {
            setLoaded(true);
          }
        }}
        onError={() => setFailed(true)}
      />
    </span>
  );
}

export function DashboardClient({ 
  user, 
  role, 
  statsPromise, 
  profilePromise, 
  cardPromise, 
  faqPromise, 
  reservationsPromise,
  inventoryBooksPromise,
  inventoryCategoriesPromise,
  activeAttendance,
  attendanceLogs
}: DashboardProps) {
  const [mounted, setMounted] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [showStaffCard, setShowStaffCard] = useState(true);
  
  const refreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debouncedRefresh = useCallback(() => {
    if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
    refreshTimeoutRef.current = setTimeout(() => {
      startTransition(() => {
        router.refresh();
      });
    }, 500);
  }, [router, startTransition]);
  
  // Unwrap promises using 'use' hook
  const stats = use(statsPromise);
  const profileResult = use(profilePromise);
  const cardResult = use(cardPromise);
  const faqResult = use(faqPromise);
  const reservations = use(reservationsPromise);
  const inventoryData = use(inventoryBooksPromise);
  use(inventoryCategoriesPromise);
  
  const profileData = profileResult.data;
  const activeBorrowsList = useMemo(() => stats.activeBorrowsList || [], [stats.activeBorrowsList]);

  useEffect(() => {
    // Unique channel name to avoid collisions
    const isStaff = role === 'super_admin' || role === 'librarian' || role === 'library_staff';
    const channelName = `dashboard-${user.id}-${Math.random().toString(36).slice(2, 9)}`;
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'borrowing_records',
        ...(isStaff ? {} : { filter: `user_id=eq.${user.id}` })
      }, () => {
        debouncedRefresh();
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'reservations',
        ...(isStaff ? {} : { filter: `user_id=eq.${user.id}` })
      }, () => {
        debouncedRefresh();
      })
      // General data that affects the dashboard
      .on('postgres_changes', { event: '*', schema: 'public', table: 'library_cards' }, () => {
        debouncedRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'books' }, () => {
        debouncedRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'book_copies' }, () => {
        debouncedRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
        debouncedRefresh();
      })
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'attendance',
        ...(isStaff ? {} : { filter: `user_id=eq.${user.id}` })
      }, () => {
        debouncedRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'system_settings' }, () => {
        debouncedRefresh();
      })
      .subscribe();

    return () => {
      if (refreshTimeoutRef.current) clearTimeout(refreshTimeoutRef.current);
      void supabase.removeChannel(channel);
    };
  }, [supabase, debouncedRefresh, user.id, role]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const { studentCard, studentFaqs } = useMemo(() => {
    let card = null;
    let faqs = [...DEFAULT_STUDENT_FAQS];

    if (profileData) {
      const studentCardData = cardResult.data;
      const faqRows = faqResult.data;

      const resolvedStudentId = resolveStudentId({
        studentId: profileData.student_id,
        fallbackEmail: user.email,
        userId: user.id,
        role: role,
      });

      const now = new Date();
      const currentYear = now.getUTCFullYear();
      const startYear = now.getUTCMonth() >= 5 ? currentYear : currentYear - 1;
      const ayString = `${startYear} - ${startYear + 1}`;
      
      const expiresAt = studentCardData?.expires_at || new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString();

      card = {
        fullName: profileData.full_name || ROLE_LABELS.patron,
        studentId: resolvedStudentId || profileData.student_id || "N/A",
        cardNumber: studentCardData?.card_number || "Pending assignment",
        department: profileData.department || "General",
        status: ((studentCardData?.status?.toLowerCase() || profileData.status?.toLowerCase()) as "active" | "pending" | "suspended" | "expired") || "pending",
        expiryDate: expiresAt,
        academicYear: ayString,
        avatarUrl: profileData.avatar_url,
        qrUrl: null, // signed URL is loaded by MyCardContainer (the library-cards bucket is private)
        address: profileData.address || undefined,
        phone: profileData.phone || undefined,
        roleLabel: getRoleLabel(role, ROLE_LABELS.patron),
      };

      if (faqRows && faqRows.length > 0) {
        const listRow = faqRows.find(row => row.key === "student_faq_list");
        if (listRow?.value) {
          try {
            faqs = JSON.parse(listRow.value);
          } catch (e) {
            console.error("Failed to parse FAQs", e);
          }
        }
      }
    }
    return { studentCard: card, studentFaqs: faqs };
  }, [profileData, cardResult, faqResult, user, role]);

  // The Cancel button only asks; the reservation is released after the patron confirms in the dialog.
  const [pendingCancel, setPendingCancel] = useState<{ id: string; title: string; isReady: boolean } | null>(null);

  const handleCancelReservation = (id: string, title: string) => {
    const isReady = reservations.some((r) => r.id === id && r.status === 'READY');
    setPendingCancel({ id, title, isReady });
  };

  const confirmCancelReservation = () => {
    if (!pendingCancel) return;
    const { id, title } = pendingCancel;
    startTransition(async () => {
      try {
        const res = await cancelReservation(id);
        if (res.success) {
          toast.success(`Reservation for "${title}" cancelled.`);
          setPendingCancel(null);
          router.refresh();
        } else {
          toast.error(res.error || "Cancellation failed");
        }
      } catch (e: unknown) {
        toast.error(e instanceof Error ? e.message : "Cancellation failed");
      }
    });
  };

  const initialData = useMemo(() => {
    if (!selectedBookId) return undefined;
    const resBook = reservations.find(r => r.books?.id === selectedBookId)?.books;
    if (resBook) return resBook as Book;
    const borrowBook = activeBorrowsList.find(b => b.books?.id === selectedBookId)?.books;
    if (borrowBook) return borrowBook as Book;
    return inventoryData.data?.find(b => b.id === selectedBookId);
  }, [selectedBookId, reservations, activeBorrowsList, inventoryData.data]);

  const hasAnyPermission = role === "library_staff"
    ? !!(profileData?.permissions?.manage_circulation || profileData?.permissions?.manage_attendance || profileData?.permissions?.view_admin_dashboard || profileData?.permissions?.manage_inventory)
    : true;

  // =========================================================================
  // VIEW 1: UNIFIED STAFF DASHBOARD (ADMINISTRATORS & LIBRARIANS)
  // =========================================================================
  if (role === "super_admin" || role === "librarian") {
    const isOverdue = stats.overdueBorrows > 0;
    const isPendingApprovals = stats.pendingApprovals > 0;
    const isReadyHolds = stats.readyHolds > 0;
    const hasActions = isOverdue || isPendingApprovals || isReadyHolds;

    return (
      <div className="relative flex flex-col gap-6 overflow-x-hidden">
        <LiveActivityTicker />

        {/* ==================== ACTION CENTER ==================== */}
        <section className="space-y-3">
          <div className="border border-border/40 bg-card rounded-xl p-4 shadow-none space-y-3">
            <div className="flex items-center justify-between border-b border-border/30 pb-2.5">
              <div className="flex items-center gap-2">
                <div className={`h-1.5 w-1.5 rounded-full ${hasActions ? 'bg-foreground' : 'bg-muted-foreground/30'}`} />
                <span className="text-sm font-semibold text-foreground">Action Center</span>
              </div>
              <span className="text-xs text-muted-foreground">Pending tasks</span>
            </div>

            {!hasActions ? (
              <div className="flex items-center gap-2.5 p-3 rounded-lg border border-border/40 bg-muted/20 text-xs text-muted-foreground">
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-muted-foreground"><path d="M20 6 9 17l-5-5"/></svg>
                <span>All caught up. No pending administrative actions.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
                {isPendingApprovals && (
                  <CardLink
                    href="/users?tab=review"
                    className="group border border-border/40 bg-card hover:bg-muted/40 hover:border-border transition-colors cursor-pointer p-3.5 flex items-center justify-between rounded-lg shadow-none"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2 rounded-md bg-muted text-muted-foreground group-hover:text-foreground transition-colors shrink-0">
                        <Users size={15} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground truncate">Card Applications</p>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          <span className="font-semibold text-foreground">{stats.pendingApprovals}</span> pending review
                        </p>
                      </div>
                    </div>
                    <ArrowRight size={14} className="text-muted-foreground group-hover:text-foreground transition-colors shrink-0 ml-2" />
                  </CardLink>
                )}

                {isOverdue && (
                  <CardLink
                    href="/history?view=logs&status=OVERDUE"
                    className="group border border-border/40 bg-card hover:bg-muted/40 hover:border-border transition-colors cursor-pointer p-3.5 flex items-center justify-between rounded-lg shadow-none"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2 rounded-md bg-muted text-muted-foreground group-hover:text-foreground transition-colors shrink-0">
                        <AlertTriangle size={15} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground truncate">Overdue Borrows</p>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          <span className="font-semibold text-foreground">{stats.overdueBorrows}</span> to review
                        </p>
                      </div>
                    </div>
                    <ArrowRight size={14} className="text-muted-foreground group-hover:text-foreground transition-colors shrink-0 ml-2" />
                  </CardLink>
                )}

                {isReadyHolds && (
                  <CardLink
                    href="/circulation"
                    className="group border border-border/40 bg-card hover:bg-muted/40 hover:border-border transition-colors cursor-pointer p-3.5 flex items-center justify-between rounded-lg shadow-none"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2 rounded-md bg-muted text-muted-foreground group-hover:text-foreground transition-colors shrink-0">
                        <BookMarked size={15} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-foreground truncate">Holds Ready</p>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          <span className="font-semibold text-foreground">{stats.readyHolds}</span> waiting for pickup
                        </p>
                      </div>
                    </div>
                    <ArrowRight size={14} className="text-muted-foreground group-hover:text-foreground transition-colors shrink-0 ml-2" />
                  </CardLink>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ==================== SYSTEM METRICS GRID ==================== */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          <CardLink
            href="/attendance?view=logs"
            className="border border-border/40 bg-card shadow-sm hover:shadow-md hover:border-primary/30 transition-all cursor-pointer p-4 sm:p-5 flex flex-col justify-between rounded-xl group"
          >
            <div className="flex items-start justify-between mb-3 sm:mb-4">
              <div className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                Today&apos;s Visitors
              </div>
              <div className="p-2 rounded-lg bg-primary/10 text-primary group-hover:scale-105 transition-transform">
                <UserCheck size={16} />
              </div>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight tabular-nums">
                {stats.attendanceToday}
              </div>
              <ArrowUpRight size={15} className="text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" aria-hidden="true" />
            </div>
          </CardLink>

          <CardLink
            href="/history?view=logs&status=ACTIVE"
            className="border border-border/40 bg-card shadow-sm hover:shadow-md hover:border-primary/30 transition-all cursor-pointer p-4 sm:p-5 flex flex-col justify-between rounded-xl group"
          >
            <div className="flex items-start justify-between mb-3 sm:mb-4">
              <div className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                Active Borrows
              </div>
              <div className="p-2 rounded-lg bg-primary/10 text-primary group-hover:scale-105 transition-transform">
                <RefreshCw size={16} />
              </div>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight tabular-nums">
                {stats.activeBorrows}
              </div>
              <ArrowUpRight size={15} className="text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" aria-hidden="true" />
            </div>
          </CardLink>

          <CardLink
            href="/inventory"
            className="border border-border/40 bg-card shadow-sm hover:shadow-md hover:border-primary/30 transition-all cursor-pointer p-4 sm:p-5 flex flex-col justify-between rounded-xl group"
          >
            <div className="flex items-start justify-between mb-3 sm:mb-4">
              <div className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                Inventory
              </div>
              <div className="p-2 rounded-lg bg-primary/10 text-primary group-hover:scale-105 transition-transform">
                <BookMarked size={16} />
              </div>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight tabular-nums">
                {stats.totalBooks}
              </div>
              <ArrowUpRight size={15} className="text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" aria-hidden="true" />
            </div>
          </CardLink>

          <CardLink
            href="/users"
            className="border border-border/40 bg-card shadow-sm hover:shadow-md hover:border-primary/30 transition-all cursor-pointer p-4 sm:p-5 flex flex-col justify-between rounded-xl group"
          >
            <div className="flex items-start justify-between mb-3 sm:mb-4">
              <div className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                User Directory
              </div>
              <div className="p-2 rounded-lg bg-primary/10 text-primary group-hover:scale-105 transition-transform">
                <Users size={16} />
              </div>
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight tabular-nums">
                {stats.totalUsers}
              </div>
              <ArrowUpRight size={15} className="text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" aria-hidden="true" />
            </div>
          </CardLink>
        </section>

        {/* ==================== RECENTLY CATALOGED BOOKS ==================== */}
        <section className="space-y-3">
          <div className="border border-border/40 bg-card rounded-xl p-4 shadow-sm">
            <div className="flex items-center gap-2 border-b border-border/30 pb-3 mb-4">
              <BookOpen size={14} className="text-primary" />
              <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Recently Cataloged Books</h2>
            </div>
            {stats.recentBooks.length === 0 ? (
              <p className="text-xs font-medium text-muted-foreground py-4 text-center">No recent additions</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {stats.recentBooks.map((book) => (
                  <CardButton
                    key={book.id}
                    onClick={() => {
                      setSelectedBookId(book.id);
                      setModalOpen(true);
                    }}
                    className="group relative overflow-hidden border border-border/30 bg-card hover:bg-muted/20 shadow-sm hover:shadow-md hover:border-primary/20 transition-all cursor-pointer flex items-center gap-3 p-3 rounded-xl"
                  >
                    <div className="relative h-12 w-9 shrink-0 rounded bg-muted/30 overflow-hidden ring-1 ring-border/15 group-hover:ring-primary/25 transition-all shadow-sm">
                      <RecentBookCover src={book.cover_url} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                        {book.title}
                      </p>
                      <p className="truncate text-xs text-muted-foreground mt-0.5">
                        {book.author}
                      </p>
                    </div>
                  </CardButton>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* ==================== MY LIBRARY CARD (DEMOTED / COLLAPSIBLE) ==================== */}
        <section aria-label="My Library Card" className="space-y-3">
          <Card className="border border-border/40 bg-card/70 shadow-sm overflow-hidden relative p-4 sm:p-6 rounded-xl">
            <div className={`flex items-center justify-between gap-2 ${showStaffCard ? 'border-b border-border/30 pb-3 mb-4' : ''}`}>
              <div className="flex items-center gap-2">
                <Library size={14} className="text-primary" />
                <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">My Library Card</h2>
              </div>
              <button
                type="button"
                aria-expanded={showStaffCard}
                onClick={() => setShowStaffCard((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <span>{showStaffCard ? 'Hide card' : 'Show card'}</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showStaffCard ? 'rotate-180' : ''}`} />
              </button>
            </div>
            {showStaffCard && (
              studentCard ? (
                <MyCardContainer initialData={studentCard} variant="dashboard" />
              ) : (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <Library size={36} className="text-muted-foreground/40 mb-2" />
                  <p className="text-sm font-semibold text-muted-foreground">No Digital Card Available</p>
                  <p className="text-xs text-muted-foreground mt-1">Your library card is being provisioned.</p>
                </div>
              )
            )}
          </Card>
        </section>

        <BookDetailModal
          bookId={selectedBookId || ''}
          open={modalOpen}
          onOpenChange={setModalOpen}
          variant="student"
          initialData={initialData}
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: UNIFIED STUDENT DASHBOARD (STUDENT & ACTIVE STUDENT ASSISTANTS)
  // =========================================================================
  const isAssistant = role === "library_staff" && profileData?.status?.toUpperCase() === "ACTIVE" && hasAnyPermission;
  const hasCirculationPerm = !!profileData?.permissions?.manage_circulation;
  const hasAttendancePerm = !!profileData?.permissions?.manage_attendance;

  return (
    <div className="relative flex flex-col gap-6 overflow-x-clip">
      <LiveActivityTicker />

      {/* ==================== LIBRARY CARD CONTAINER ==================== */}
      <section className="grid gap-6 items-start">
        <Card className="border border-border/20 bg-card/30 backdrop-blur-sm shadow-sm overflow-hidden relative p-5 sm:p-7 rounded-xl">
          {studentCard ? (
            <div className="space-y-4">
              <MyCardContainer initialData={studentCard} variant="dashboard" />
              {activeAttendance && (
                <div className="flex items-center justify-between px-3 py-2.5 bg-green-500/[0.03] rounded-xl border border-green-500/20 animate-in fade-in slide-in-from-top-2 duration-500">
                  <div className="flex items-center gap-3">
                    <div className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
                    <span className="text-[11px] font-bold text-green-700 uppercase tracking-widest">Currently Timed In</span>
                  </div>
                  <span className="text-[11px] font-bold text-green-600/80">
                    Since {new Date(activeAttendance.check_in_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <Library size={42} className="text-muted-foreground/20 mb-3" />
              <h2 className="text-lg font-bold text-muted-foreground">No Digital Card Available</h2>
              <p className="text-xs text-muted-foreground mt-1">Please contact the librarian if you believe this is an error.</p>
            </div>
          )}
        </Card>
      </section>

      {/* ==================== ASSISTANT DESK TOOLBAR (SA ONLY) ==================== */}
      {isAssistant && (
        <section className="space-y-3">
          <div className="border border-border/20 bg-card/30 backdrop-blur-sm rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 border-b border-border/20 pb-2">
              <div className="h-1.5 w-1.5 rounded-full bg-primary" />
              <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Assistant Desk Shortcuts</span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {hasCirculationPerm && (
                <CardLink
                  href="/circulation"
                  className="group border border-border/30 bg-card hover:bg-muted/20 hover:border-primary/20 transition-all cursor-pointer p-4 flex items-center gap-3 rounded-xl shadow-none"
                >
                  <div className="p-2 rounded-lg bg-primary/10 text-primary group-hover:scale-105 transition-transform shrink-0">
                    <RefreshCw size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground truncate">Circulation Desk</p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">Checkout &amp; return books</p>
                  </div>
                </CardLink>
              )}

              {hasAttendancePerm && (
                <CardLink
                  href="/attendance?view=logs"
                  className="group border border-border/30 bg-card hover:bg-muted/20 hover:border-primary/20 transition-all cursor-pointer p-4 flex items-center gap-3 rounded-xl shadow-none"
                >
                  <div className="p-2 rounded-lg bg-primary/10 text-primary group-hover:scale-105 transition-transform shrink-0">
                    <UserCheck size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground truncate">Attendance Logs</p>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">Scanner &amp; visitor logs</p>
                  </div>
                </CardLink>
              )}

              <CardLink
                href="/student-catalog"
                className="group border border-border/30 bg-card hover:bg-muted/20 hover:border-primary/20 transition-all cursor-pointer p-4 flex items-center gap-3 rounded-xl shadow-none"
              >
                <div className="p-2 rounded-lg bg-primary/10 text-primary group-hover:scale-105 transition-transform shrink-0">
                  <BookOpen size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground truncate">Catalog</p>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">Search &amp; explore books</p>
                </div>
              </CardLink>
            </div>
          </div>
        </section>
      )}

      <AnnouncementBanner />

      {/* ==================== PERSONAL ACTIVITY SECTION ==================== */}
      <ActivitySection
        activeBorrows={activeBorrowsList}
        reservations={reservations}
        attendanceLogs={attendanceLogs}
        onOpenBook={(id) => {
          setSelectedBookId(id);
          setModalOpen(true);
        }}
        onCancelReservation={handleCancelReservation}
        isPending={isPending}
        mounted={mounted}
      />

      <CancelReservationDialog
        open={pendingCancel !== null}
        onOpenChange={(open) => { if (!open && !isPending) setPendingCancel(null); }}
        bookTitle={pendingCancel?.title ?? ''}
        isReady={pendingCancel?.isReady ?? false}
        isCancelling={isPending}
        onConfirmCancel={confirmCancelReservation}
      />

      {/* ==================== SUPPORT SECTION (FAQS) ==================== */}
      <SupportSection faqs={studentFaqs} />

      <BookDetailModal
        bookId={selectedBookId || ''}
        open={modalOpen}
        onOpenChange={setModalOpen}
        variant="student"
        initialData={initialData}
      />
    </div>
  );
}
