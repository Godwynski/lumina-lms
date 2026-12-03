import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import { sendOverdueEmail, sendDueSoonEmail } from './mail';

type NotificationType = 'SYSTEM' | 'CIRCULATION' | 'RESERVATION' | 'OVERDUE' | 'ACCOUNT' | 'DUE_SOON' | 'RESERVATION_EXPIRED';
type NotificationPriority = 'low' | 'medium' | 'high';

interface BorrowingRecordWithDetails {
  id: string;
  user_id: string;
  due_date: string;
  profiles: {
    full_name: string | null;
    email: string | null;
  } | null;
  book_copy: {
    book_id: string;
    book: {
      title: string;
      author: string | null;
      cover_url: string | null;
    } | null;
  } | null;
}

const BORROWING_DETAILS = `
  id, user_id, due_date,
  profiles:user_id(full_name, email),
  book_copy:book_copy_id(book:book_id(title, author, cover_url))
`;
const REMINDER_BATCH_SIZE = 5;
const RPC_NOT_IN_SCHEMA = 'PGRST202';
type AdminClient = ReturnType<typeof createAdminClient>;

// Preserve maintenance during rollout to databases that have yet to receive the two RPCs.
async function claimLegacyReminder(
  admin: AdminClient, borrowingId: string, notice: SendNotificationOptions & { type: 'DUE_SOON' | 'OVERDUE' },
) {
  const overdue = notice.type === 'OVERDUE';
  const borrowing = () => admin.from('borrowing_records');
  if (overdue) {
    const { data, error } = await borrowing()
      .update({ status: 'OVERDUE', overdue_notified: true, updated_at: new Date().toISOString() })
      .eq('id', borrowingId).eq('overdue_notified', false).in('status', ['ACTIVE', 'OVERDUE'])
      .select('id').maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
  }

  const finish = async (delivered: boolean) => {
    if (overdue ? delivered : !delivered) return;
    const { error } = await borrowing()
      .update(overdue ? { overdue_notified: false } : { reminder_sent: true })
      .eq('id', borrowingId);
    if (error) throw new Error(error.message);
  };

  try {
    const { data: posted, error } = await admin.from('notifications').select('id')
      .eq('user_id', notice.userId).eq('type', notice.type)
      .eq('metadata->>borrowingId', borrowingId).limit(1).maybeSingle();
    if (error) throw new Error(error.message);
    if (!posted) {
      const sent = await sendNotification({
        ...notice, metadata: { ...notice.metadata, borrowingId },
      });
      if (!sent.success) throw new Error(sent.error);
    }
  } catch (error) {
    await finish(false);
    throw error;
  }
  return finish;
}

async function expireLegacyReservation(admin: AdminClient, id: string, now: string) {
  const { data: hold, error } = await admin.from('reservations')
    .update({ status: 'EXPIRED', updated_at: now })
    .eq('id', id).eq('status', 'READY').lt('hold_expires_at', now)
    .select('user_id, copy_id, books(title)').maybeSingle();
  if (error) throw new Error(error.message);
  if (!hold) return false;
  if (hold.copy_id) {
    const { error: releaseError } = await admin.rpc('release_copy', { p_copy_id: hold.copy_id });
    if (releaseError) throw new Error(releaseError.message);
  }

  const { data: posted, error: lookupError } = await admin.from('notifications').select('id')
    .eq('user_id', hold.user_id).eq('type', 'RESERVATION_EXPIRED')
    .eq('metadata->>reservationId', id).limit(1).maybeSingle();
  if (lookupError) throw new Error(lookupError.message);
  if (!posted) {
    const book = hold.books as unknown as { title: string } | null;
    const sent = await sendNotification({
      userId: hold.user_id,
      title: 'Reservation Expired',
      content: `Your reservation for "${book?.title || 'Book'}" has expired as it was not picked up before the hold deadline.`,
      type: 'RESERVATION_EXPIRED',
      priority: 'low',
      metadata: { reservationId: id },
    });
    if (!sent.success) throw new Error(sent.error);
  }
  return true;
}

export async function runMaintenanceTasks() {
  const admin = createAdminClient();
  const now = new Date();
  const { data: settings } = await admin.from('system_settings').select('key, value');
  const dueSoonDays = parseInt(settings?.find((setting) => setting.key === 'due_soon_reminder_days')?.value || '1', 10);
  const cutoff = new Date(now.getTime() + dueSoonDays * 86_400_000);

  const results = {
    remindersSent: 0,
    overdueTagged: 0,
    reservationsExpired: 0,
    errors: [] as string[],
  };

  async function runReminders(type: 'DUE_SOON' | 'OVERDUE') {
    const overdue = type === 'OVERDUE';
    const label = overdue ? 'Overdue' : 'Due-soon';
    const completedField = overdue ? 'overdue_notified' : 'reminder_sent';
    const query = admin.from('borrowing_records').select(BORROWING_DETAILS).eq(completedField, false);
    const { data, error } = await (overdue
      ? query.in('status', ['ACTIVE', 'OVERDUE']).lt('due_date', now.toISOString())
      : query.eq('status', 'ACTIVE').lte('due_date', cutoff.toISOString()).gt('due_date', now.toISOString()));
    if (error) throw new Error(error.message);

    const records = (data ?? []) as unknown as BorrowingRecordWithDetails[];
    for (let index = 0; index < records.length; index += REMINDER_BATCH_SIZE) {
      await Promise.all(records.slice(index, index + REMINDER_BATCH_SIZE).map(async (record) => {
        try {
          const book = record.book_copy?.book;
          const date = new Date(record.due_date);
          const dueDate = date.toLocaleDateString('en-US', { timeZone: 'Asia/Manila' });
          const bookTitle = book?.title || 'Borrowed Book';
          const overdueDays = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
          const notice = {
            userId: record.user_id,
            type,
            priority: overdue ? 'high' : 'medium',
            title: overdue ? 'URGENT: Book Overdue' : 'Reminder: Book Due Soon',
            content: overdue
              ? `Your borrowed book "${bookTitle}" was due on ${dueDate} and is now ${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue. Please return it immediately to the Main Library circulation desk.`
              : `Your borrowed book "${bookTitle}"${book?.author ? ` by ${book.author}` : ''} is due on ${dueDate}. Please return it by the due date to avoid fines.`,
            metadata: {
              bookId: record.book_copy?.book_id, bookTitle, coverUrl: book?.cover_url,
              dueDate: record.due_date, ...(overdue ? { overdueDays } : {}),
            },
          } satisfies SendNotificationOptions;
          const { data: lease, error: claimError } = await admin.rpc('claim_borrowing_reminder', {
            p_borrowing_id: record.id,
            p_type: type,
            p_title: notice.title,
            p_content: notice.content,
            p_metadata: notice.metadata,
          });
          let finish;
          if (claimError?.code === RPC_NOT_IN_SCHEMA) {
            finish = await claimLegacyReminder(admin, record.id, notice);
            if (!finish) return;
          } else {
            if (claimError) throw new Error(claimError.message);
            if (!lease) return;
            finish = async (delivered: boolean) => {
              const { error: completionError } = await admin.from('borrowing_records')
                .update({ reminder_claim_until: null, ...(delivered ? { [completedField]: true } : {}) })
                .eq('id', record.id)
                .eq('reminder_claim_until', lease);
              if (completionError) throw new Error(completionError.message);
            };
          }

          let delivered = false;
          try {
            const to = record.profiles?.email;
            const email = to ? { to, userName: record.profiles?.full_name || 'Valued Member', bookTitle, dueDate } : null;
            delivered = !email || (overdue ? await sendOverdueEmail({ ...email, overdueDays }) : await sendDueSoonEmail(email)).success;
          } finally {
            await finish(delivered);
          }

          if (!delivered) {
            results.errors.push(`${label} email failed; the reminder will be retried.`);
          } else if (overdue) {
            results.overdueTagged++;
          } else {
            results.remindersSent++;
          }
        } catch (error) {
          results.errors.push(`${label} reminder error: ${error instanceof Error ? error.message : String(error)}`);
        }
      }));
    }
  }

  try {
    await runReminders('DUE_SOON');
  } catch (error) {
    results.errors.push(`Reminders error: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    await runReminders('OVERDUE');
  } catch (error) {
    results.errors.push(`Overdue check error: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    const { data, error } = await admin.from('reservations').select('id')
      .eq('status', 'READY').lt('hold_expires_at', now.toISOString());
    if (error) throw new Error(error.message);

    const expired = data ?? [];
    for (let index = 0; index < expired.length; index += REMINDER_BATCH_SIZE) {
      await Promise.all(expired.slice(index, index + REMINDER_BATCH_SIZE).map(async ({ id }) => {
        try {
          const { data: changed, error: expireError } = await admin.rpc('expire_ready_reservation', { p_reservation_id: id });
          if (expireError && expireError.code !== RPC_NOT_IN_SCHEMA) throw new Error(expireError.message);
          const completed = expireError ? await expireLegacyReservation(admin, id, now.toISOString()) : changed;
          if (completed) results.reservationsExpired++;
        } catch (error) {
          results.errors.push(`Reservation expiry error: ${error instanceof Error ? error.message : String(error)}`);
        }
      }));
    }
  } catch (error) {
    results.errors.push(`Reservation expiry error: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    const { error } = await admin.rpc('auto_checkout_forgotten_attendance');
    if (error) throw new Error(error.message);
  } catch (error) {
    results.errors.push(`Attendance auto-checkout error: ${error instanceof Error ? error.message : String(error)}`);
  }

  return results;
}

interface SendNotificationOptions {
  userId: string;
  title: string;
  content: string;
  type?: NotificationType;
  priority?: NotificationPriority;
  metadata?: Record<string, unknown>;
}

/**
 * Sends a notification to a specific user.
 * Uses the admin client to bypass RLS.
 */
export async function sendNotification({
  userId,
  title,
  content,
  type = 'SYSTEM',
  priority = 'medium',
  metadata = {},
}: SendNotificationOptions) {
  try {
    const supabaseAdmin = createAdminClient();

    const { error } = await supabaseAdmin
      .from('notifications')
      .insert({
        user_id: userId,
        title,
        content,
        type,
        priority,
        metadata,
      });

    if (error) {
      logger.error('notifications', `Failed to send notification to ${userId}: ${error.message}`);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    logger.error('notifications', `Unexpected error sending notification to ${userId}: ${msg}`);
    return { success: false, error: msg };
  }
}

/**
 * Sends a notification to multiple users.
 */
export async function sendBulkNotifications(
  userIds: string[],
  options: Omit<SendNotificationOptions, 'userId'>
) {
  try {
    const supabaseAdmin = createAdminClient();

    const notifications = userIds.map((userId) => ({
      user_id: userId,
      title: options.title,
      content: options.content,
      type: options.type || 'SYSTEM',
      priority: options.priority || 'medium',
      metadata: options.metadata || {},
    }));

    const { error } = await supabaseAdmin
      .from('notifications')
      .insert(notifications);

    if (error) {
      logger.error('notifications', `Failed to send bulk notifications: ${error.message}`);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    logger.error('notifications', `Unexpected error sending bulk notifications: ${msg}`);
    return { success: false, error: msg };
  }
}
