'use server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getMe } from '@/lib/auth-helpers';
import { createSafeAction } from './action-utils';
import { revalidatePath } from 'next/cache';
import { refreshCatalog } from '@/lib/catalog-cache';
import { z } from 'zod';
import { sendNotification } from '@/lib/notifications';

type ReservationRow = { user_id: string; book_id: string; status: string | null; copy_id: string | null };

/** Marks a reservation CANCELLED, passes a held copy to the next in line, and refreshes the pages that show it. */
async function cancelAndRelease(adminClient: ReturnType<typeof createAdminClient>, reservationId: string, reservation: ReservationRow) {
  if (reservation.status !== 'ACTIVE' && reservation.status !== 'READY') {
    throw new Error('Only waiting or ready reservations can be cancelled.');
  }

  // Only if the status is still what was read, so a hold borrowed in between is not cancelled and its copy released.
  const { data: cancelled, error } = await adminClient
    .from('reservations')
    .update({ status: 'CANCELLED', updated_at: new Date().toISOString() })
    .eq('id', reservationId)
    .eq('status', reservation.status)
    .select('id')
    .maybeSingle();

  if (error) throw error;
  if (!cancelled) throw new Error('This reservation just changed. Refresh the page and try again.');

  if (reservation.status === 'READY' && reservation.copy_id) {
    // Gives the held copy to the next in line (or back to the shelf) and compacts the queue.
    const { error: releaseError } = await adminClient.rpc('release_copy', { p_copy_id: reservation.copy_id });
    if (releaseError) throw releaseError;
  } else {
    await adminClient.rpc('compress_reservation_queue', { p_book_id: reservation.book_id });
  }

  refreshCatalog();
  revalidatePath('/dashboard', 'page');
  revalidatePath('/student-catalog', 'page');
}

export async function getBookAvailabilityStatus(bookId: string) {
  const me = await getMe();
  const supabase = me?.supabase ?? await createClient();

  // NOTE: expired holds are not cleaned up here, to avoid background work on every catalog page load.
  // That runs when a reservation is placed.
  const [{ data: nextDue }, { data: mine }, { count: outOfService }, { data: places }] = await Promise.all([
    // Earliest due date for this book (an RPC, since RLS hides other students' borrows).
    supabase.rpc('get_next_due_date', { p_book_id: bookId }),
    me
      ? supabase
        .from('reservations')
        .select('id, status, hold_expires_at, queue_position')
        .eq('user_id', me.user.id)
        .eq('book_id', bookId)
        .in('status', ['ACTIVE', 'READY'])
        .maybeSingle()
      : { data: null },
    // Copies in repair or lost: not borrowed, so no return will free them (P3-CAT-019).
    supabase
      .from('book_copies')
      .select('id', { count: 'exact', head: true })
      .eq('book_id', bookId)
      .in('status', ['MAINTENANCE', 'LOST']),
    // Copies kept somewhere other than the title's usual shelf.
    supabase
      .from('book_copies')
      .select('section, location, call_number')
      .eq('book_id', bookId)
      .not('status', 'in', '(SOLD,DONATED_OUT,LOST)')
      .or('section.not.is.null,location.not.is.null,call_number.not.is.null'),
  ]);

  const isReady = mine?.status === 'READY';
  const holdExpiresAt: string | null = isReady ? mine.hold_expires_at : null;
  return {
    nextAvailableDate: isReady ? holdExpiresAt : (nextDue as string | null) || null,
    hasReservation: Boolean(mine),
    isReady,
    queuePosition: mine && !isReady ? (mine.queue_position as number | null) : null,
    holdExpiresAt,
    reservationId: (mine?.id as string | undefined) ?? null,
    outOfServiceCount: outOfService ?? 0,
    otherPlaces: distinctPlaces(places),
  };
}

type CopyPlaceRow = { section: string | null; location: string | null; call_number: string | null };

function distinctPlaces(places: CopyPlaceRow[] | null): CopyPlaceRow[] | undefined {
  if (!places?.length) return undefined;
  return [...new Map(places.map(({ section, location, call_number }) =>
    [JSON.stringify([section, location, call_number]), { section, location, call_number }])).values()];
}

export const cancelReservation = createSafeAction(
  z.string(),
  async (reservationId, { userId }) => {
    const adminClient = createAdminClient();

    // Fetch reservation including status and copy_id so we can release if READY
    const { data: reservation, error: fetchError } = await adminClient
      .from('reservations')
      .select('user_id, book_id, status, copy_id')
      .eq('id', reservationId)
      .single();

    if (fetchError || !reservation) throw new Error('Reservation not found');
    if (reservation.user_id !== userId) throw new Error('Unauthorized');

    await cancelAndRelease(adminClient, reservationId, reservation);

    return [{ success: true }, {
      entityId: reservationId,
      reason: `Cancelled reservation for book: ${reservation.book_id}`,
      oldValue: { status: reservation.status },
      newValue: { status: 'CANCELLED' },
      details: { bookId: reservation.book_id }
    }];
  },
  {
    auditAction: "cancel",
    auditEntity: "reservation",
    allowedRoles: ['super_admin', 'librarian', 'library_staff', 'patron']
  }
);

/**
 * Library staff cancel a student's reservation, for example when the copy is being read
 * inside the library. A reason is required, and the student is notified with it.
 */
export const staffCancelReservation = createSafeAction(
  z.object({
    reservationId: z.string().uuid(),
    reason: z
      .string()
      .trim()
      .min(5, 'Give a reason of at least 5 characters.')
      .max(300, 'Keep the reason to 300 characters or fewer.'),
  }),
  async ({ reservationId, reason }) => {
    const adminClient = createAdminClient();

    const { data: reservation, error: fetchError } = await adminClient
      .from('reservations')
      .select('user_id, book_id, status, copy_id, books(title)')
      .eq('id', reservationId)
      .single();

    if (fetchError || !reservation) throw new Error('Reservation not found');
    await cancelAndRelease(adminClient, reservationId, reservation);

    const book = Array.isArray(reservation.books) ? reservation.books[0] : reservation.books;
    const title = (book as { title?: string } | null)?.title ?? 'a book';
    await sendNotification({
      userId: reservation.user_id,
      title: 'Reservation Cancelled',
      content: `The library cancelled your reservation for "${title}". Reason: ${reason}`,
      type: 'RESERVATION',
      priority: 'high',
      metadata: { reservationId, bookId: reservation.book_id, bookTitle: title, reason, cancelledBy: 'library' },
    });

    return [{ success: true }, {
      entityId: reservationId,
      reason: `Library cancelled reservation: ${reason}`,
      oldValue: { status: reservation.status },
      newValue: { status: 'CANCELLED' },
      details: { bookId: reservation.book_id, studentId: reservation.user_id },
    }];
  },
  {
    auditAction: 'cancel',
    auditEntity: 'reservation',
    allowedRoles: ['super_admin', 'librarian', 'library_staff'],
    allowedPermissions: ['manage_circulation'],
  }
);

export async function getMyReservations() {
  const me = await getMe();
  if (!me) return [];

  const { data, error } = await me.supabase
    .from('reservations')
    .select(`
      id,
      status,
      queue_position,
      hold_expires_at,
      books (
        id,
        title,
        author,
        cover_url
      )
    `)
    .eq('user_id', me.user.id)
    .in('status', ['ACTIVE', 'READY'])
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return data;
}
