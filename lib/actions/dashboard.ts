'use server'

import type { SupabaseClient } from '@supabase/supabase-js';
import { createSafeClient } from '@/lib/supabase/server';
import { getBorrowingHistory, type BorrowingRecord } from './history';
import { computeOverdueFine } from '@/lib/fines';
import { unstable_cache } from 'next/cache';
import { assertRole, getMe } from '@/lib/auth-helpers';
import { isAbortError } from '@/lib/error-utils';
import { overdueBorrowingFilter } from '@/lib/borrowing-status';
import { libraryDate } from '@/lib/date-range';

/**
 * Cache the recentBooks query for 1 hour.
 * This data is not user-specific — it's the latest catalog additions.
 * Using createSafeClient because unstable_cache runs outside the request lifecycle
 * and cannot access cookies().
 */
const getCachedRecentBooks = unstable_cache(
  async () => {
    const supabase = createSafeClient();
    const { data } = await supabase
      .from('books')
      .select('id, title, author, cover_url, created_at')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(5);
    return data ?? [];
  },
  ['dashboard-recent-books'],
  { revalidate: 3600, tags: ['books'] },
);

/** Runs one dashboard query; a failure shows the fallback instead of breaking the whole page. */
async function orElse<T>(run: () => PromiseLike<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (isAbortError(error)) throw error;
    return fallback;
  }
}

/** The number a head-only count query finds. */
const countOf = (query: () => PromiseLike<{ count: number | null }>) =>
  orElse(async () => (await query()).count ?? 0, 0);

const isPriorityBorrow = (b: BorrowingRecord) =>
  b.status === 'OVERDUE' ||
  (b.status === 'ACTIVE' && new Date(b.due_date).getTime() < Date.now()) ||
  (b.status === 'RETURNED' && Number(b.fine_amount ?? 0) > 0 && !b.fine_settled_at);

const head = { count: 'exact', head: true } as const;

async function countCirculation(supabase: SupabaseClient) {
  const [activeBorrows, totalBooks] = await Promise.all([
    // Overdue copies are still out, so they count as active borrows.
    countOf(() => supabase.from('borrowing_records').select('id', head).in('status', ['ACTIVE', 'OVERDUE'])),
    countOf(() => supabase.from('book_copies').select('id, books!inner(is_active)', head)
      .eq('books.is_active', true).in('status', ['AVAILABLE', 'BORROWED', 'MAINTENANCE', 'RESERVED'])),
  ]);
  return { activeBorrows, totalBooks };
}

/** Copies in the catalog and copies out right now. */
export async function getCirculationTotals() {
  return countCirculation((await assertRole(['super_admin', 'librarian'])).supabase);
}

/** Everything on the Super Admin and Librarian dashboard. */
export async function getDashboardStats() {
  const { supabase, role } = await assertRole(['super_admin', 'librarian']);

  // Same people the User Directory lists: librarians never see super admins.
  const visibleProfiles = () => {
    const query = supabase.from('profiles').select('id', head);
    return role === 'librarian' ? query.neq('role', 'super_admin') : query;
  };

  const [totals, recentBooks, pendingApprovals, attendanceToday, totalUsers, overdueBorrows, readyHolds] = await Promise.all([
    countCirculation(supabase),
    orElse(getCachedRecentBooks, []),
    countOf(() => visibleProfiles().eq('status', 'PENDING')),
    countOf(() => supabase.from('attendance').select('id', head).gte('check_in_at', `${libraryDate()}T00:00:00+08:00`)),
    countOf(() => visibleProfiles().neq('status', 'ARCHIVED')),
    countOf(() => supabase.from('borrowing_records').select('id', head).or(overdueBorrowingFilter())),
    countOf(() => supabase.from('reservations').select('id', head).eq('status', 'READY')),
  ]);
  return { ...totals, recentBooks, pendingApprovals, attendanceToday, totalUsers, overdueBorrows, readyHolds };
}

/** The signed-in person's open borrows and unpaid fines: overdue and unpaid first, then by due date. */
export async function getMyCurrentBorrows(): Promise<BorrowingRecord[]> {
  const me = await getMe();
  if (!me) throw new Error('Unauthorized');
  const { records } = await orElse(
    () => getBorrowingHistory(me.user.id, 1, 10, 'CURRENT', undefined, me.supabase),
    { records: [], totalCount: 0 },
  );
  return records
    .map((borrow) => ({ ...borrow, fine_amount: computeOverdueFine(borrow) }))
    .sort((a, b) =>
      Number(isPriorityBorrow(b)) - Number(isPriorityBorrow(a)) ||
      new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
}

/**
 * Resolves the book title for a specific book copy ID.
 * Decouples client realtime listeners from direct relational join queries.
 */
export async function getBookCopyTitle(bookCopyId: string): Promise<string> {
  const me = await getMe();
  if (!me) return 'Resource';
  const { supabase } = me;
  const { data: copy } = await supabase
    .from('book_copies')
    .select('books(title)')
    .eq('id', bookCopyId)
    .single();

  return (copy?.books as unknown as { title: string } | null)?.title || 'Resource';
}
