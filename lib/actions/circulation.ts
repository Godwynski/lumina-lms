'use server';

import { z } from 'zod';
import { createSafeAction } from './action-utils';
import { accessionNumberSchema } from '@/lib/validations/catalog';
import { isManager } from '@/lib/auth/permissions';
import { toIdentifier } from '@/lib/identifiers';
import { publicErrorMessage } from '@/lib/error-utils';
import { logger } from '@/lib/logger';
import { revalidatePath } from 'next/cache';
import { refreshCatalog } from '@/lib/catalog-cache';
import { SupabaseClient } from '@supabase/supabase-js';
import { sendNotification } from '@/lib/notifications';
import { formatDisplayDate } from '@/lib/utils';
import { createAdminClient } from '@/lib/supabase/admin';
import { blockMessage, getBorrowingBlock, isBlocked, type BorrowingBlock } from '@/lib/borrowing-eligibility';
import { SELF_BORROW_MESSAGE, toBorrowWording } from '@/lib/circulation-wording';
import type { BookConditionInput } from '@/lib/book-condition';
import { bookConditionSchema } from '@/lib/validations/api';

const CONDITION_REQUIRED = 'Check the book condition before confirming.';

/**
 * Saves the condition the librarian recorded on the borrowing record. The borrow or
 * return itself is already committed, so a failure here asks for a retry: the same
 * request key replays the transaction and this write runs again.
 */
async function saveBookCondition(
  borrowingId: string | undefined,
  stage: 'borrow' | 'return',
  condition: BookConditionInput,
) {
  if (!borrowingId) throw new Error(`The ${stage} was saved, but the book condition was not. Please confirm again.`);
  const admin = createAdminClient();
  const { error } = await admin
    .from('borrowing_records')
    .update({
      [`${stage}_condition`]: condition.condition,
      [`${stage}_condition_remarks`]: condition.remarks?.trim() || null,
    })
    .eq('id', borrowingId);
  if (error) {
    logger.error('circulation', 'Saving book condition failed', { error: error.message, borrowingId, stage });
    throw new Error(`The ${stage} was saved, but the book condition was not. Please confirm again.`);
  }
}


/** Accession numbers are matched in either letter case; anything else could hold a search wildcard such as * or %. */
const isAccessionNumber = (value: string) => accessionNumberSchema.safeParse(value).success;

/** Typed entry: staff often key in the accession number printed on the label instead of the QR text. */
async function toCopyQr(supabase: SupabaseClient, value: string): Promise<string> {
  const trimmed = value.trim();
  // QR codes are saved in capitals (QR-6010), so a typed "qr-6010" is the same copy.
  if (/^QR-/i.test(trimmed)) return trimmed.toUpperCase();
  if (!isAccessionNumber(trimmed)) return trimmed;
  const { data } = await supabase
    .from('book_copies')
    .select('qr_string')
    .ilike('accession_number', trimmed)
    .maybeSingle();
  return data?.qr_string ?? trimmed;
}

const CARD_COLUMNS = 'card_number, status, user_id, profiles:user_id(full_name, student_id, status)';
const COPY_COLUMNS = 'id, qr_string, status, book_id, books:book_id(title)';

/** The card with this number. A typed patron ID finds that patron's card: card numbers are random (LIB-…). */
async function findCard(supabase: SupabaseClient, value: string) {
  const { data: card, error } = await supabase.from('library_cards').select(CARD_COLUMNS).eq('card_number', value).maybeSingle();
  if (error) throw error;
  if (card) return card;

  const { data: profile, error: profileError } = await supabase.from('profiles').select('id').eq('student_id', value).maybeSingle();
  if (profileError) throw profileError;
  if (!profile) return null;

  const { data: ownCard, error: ownCardError } = await supabase.from('library_cards').select(CARD_COLUMNS).eq('user_id', profile.id).maybeSingle();
  if (ownCardError) throw ownCardError;
  return ownCard;
}

/** The copy with this QR code, or with this accession number: staff often key in the number on the label. */
async function findCopy(supabase: SupabaseClient, value: string) {
  const { data: copy, error } = await supabase.from('book_copies').select(COPY_COLUMNS).eq('qr_string', value).maybeSingle();
  if (error) throw error;
  if (copy || !isAccessionNumber(value)) return copy;

  const { data: byAccession, error: accessionError } = await supabase
    .from('book_copies').select(COPY_COLUMNS).ilike('accession_number', value).maybeSingle();
  if (accessionError) throw accessionError;
  return byAccession;
}

const one = <T>(related: T | T[]) => (Array.isArray(related) ? related[0] : related);

const UNKNOWN_IDENTIFIER = 'No library card or book copy matches this code. Check it and try again.';

/** The database's reason, except that a typed code that matches nothing is called an identifier, not a scan. */
const refusal = (reason: string, isManual: boolean) =>
  isManual && reason.toLowerCase().includes('not found') ? UNKNOWN_IDENTIFIER : reason;

const DESK = {
  allowedRoles: ['super_admin', 'librarian', 'library_staff'],
  allowedPermissions: ['manage_circulation'],
} satisfies Parameters<typeof createSafeAction>[2];

/**
 * Resolves a scanned value (Library Card or Book QR) to its entity.
 */
export const resolveScan = createSafeAction(
  z.object({
    scanValue: z.string().min(1),
    expectedType: z.enum(['auto', 'student', 'book']).default('auto'),
    isManual: z.boolean().default(false)
  }),
  async ({ scanValue, expectedType, isManual }, { supabase, userId: staffUserId }) => {
    // Card numbers, patron IDs and QR codes are saved in capitals; a typed lowercase ID is the same ID.
    const value = toIdentifier(scanValue);

    if (expectedType !== 'book') {
      const card = await findCard(supabase, value);
      if (card) {
        if (card.user_id === staffUserId) throw new Error(SELF_BORROW_MESSAGE);
        if (card.status?.toUpperCase() !== 'ACTIVE') throw new Error('Library card is not active.');
        const profile = one(card.profiles);
        if (profile?.status?.toUpperCase() !== 'ACTIVE') {
          throw new Error(`Patron account is ${profile?.status?.toLowerCase() || 'inactive'}.`);
        }
        return {
          type: 'student',
          data: {
            cardNumber: card.card_number,
            status: card.status,
            userId: card.user_id,
            fullName: profile?.full_name ?? 'Patron',
            studentId: profile?.student_id ?? 'N/A',
            block: await getBorrowingBlock(supabase, card.user_id),
          },
        };
      }
    }

    if (expectedType !== 'student') {
      const copy = await findCopy(supabase, value);
      if (copy) {
        return {
          type: 'book',
          data: {
            copyId: copy.id,
            qrString: copy.qr_string,
            status: copy.status,
            bookId: copy.book_id,
            bookTitle: one(copy.books)?.title ?? 'Unknown title',
          },
        };
      }
    }

    throw new Error(isManual ? UNKNOWN_IDENTIFIER : 'This QR code is not a library card or book label. Scan the card, or the label on the book.');
  },
  DESK,
);

/**
 * Processes a book checkout.
 */
export const checkoutBook = createSafeAction(
  z.object({
    studentCardQr: z.string().min(1),
    condition: bookConditionSchema.optional(),
    bookQr: z.string().min(1),
    idempotencyKey: z.string().optional(),
    previewOnly: z.boolean().optional().default(false),
    isManual: z.boolean().default(false),
    overrideReason: z
      .string()
      .trim()
      .min(10, 'Override reason must be at least 10 characters.')
      .max(300, 'Override reason must be 300 characters or fewer.')
      .optional()
      .nullable(),
  }).superRefine((val, ctx) => {
    if (!val.previewOnly && !val.condition) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['condition'], message: CONDITION_REQUIRED });
    }
  }),
  async ({ studentCardQr, bookQr: rawBookQr, idempotencyKey, previewOnly, isManual, overrideReason, condition }, { supabase, profile: staff, role: staffRole }) => {
    const bookQr = await toCopyQr(supabase, rawBookQr);
    const cardNumber = toIdentifier(studentCardQr);
    const trimmedOverride = overrideReason?.trim() || null;

    // Who is borrowing, and whether late books or fines block them (a preview only shows the book).
    let studentUserId: string | null = null;
    let block: BorrowingBlock | null = null;
    if (!previewOnly) {
      if (trimmedOverride && !isManager(staffRole)) {
        throw new Error('Only librarians and super admins can override borrowing blocks.');
      }
      const { data: card, error: cardError } = await supabase
        .from('library_cards')
        .select('user_id, profiles:user_id(status)')
        .eq('card_number', cardNumber)
        .maybeSingle();
      if (cardError) throw cardError;
      if (card) {
        if (card.user_id === String(staff.id)) throw new Error(SELF_BORROW_MESSAGE);
        const status = one(card.profiles)?.status;
        if (status?.toUpperCase() !== 'ACTIVE') {
          throw new Error(`Account is ${status?.toLowerCase() || 'inactive'}. Borrowing is restricted.`);
        }
        studentUserId = card.user_id;
        const found = await getBorrowingBlock(supabase, card.user_id);
        if (isBlocked(found)) block = found;
        if (block && !trimmedOverride) throw new Error(blockMessage(block));
      }
    }

    // Only the service role may run this function.
    const admin = createAdminClient();
    const { data, error } = await admin.rpc('process_qr_checkout', {
      p_librarian_id: String(staff.id),
      p_card_qr: cardNumber,
      p_book_qr: bookQr.trim(),
      p_idempotency_key: idempotencyKey ?? null,
      p_preview_only: previewOnly,
      ...(block ? { p_override_reason: trimmedOverride, p_override_meta: block } : {}),
    });

    if (error) {
      logger.error('circulation', 'Checkout RPC error', { error: error.message, bookQr });
      throw new Error(toBorrowWording(publicErrorMessage(error)) || 'Borrowing failed.');
    }

    const result = (data ?? {}) as { 
      ok?: boolean; 
      idempotent?: boolean;
      code?: string; 
      message?: string;
      borrowing_id?: string;
      book_title?: string;
      student_name?: string;
      due_date?: string;
    };

    if (!result.ok) {
      logger.warn('circulation', `Checkout failed: ${result.message}`, { bookQr, code: result.code });
      throw new Error(refusal(toBorrowWording(result.message) || 'Borrowing failed.', isManual));
    }

    if (!previewOnly) {
      await saveBookCondition(result.borrowing_id, 'borrow', condition!);
      logger.info('circulation', 'Checkout successful', { bookQr, librarianId: staff.id });

      // A replayed request already sent this notice.
      if (studentUserId && !result.idempotent) {
        await sendNotification({
          userId: studentUserId,
          title: "Book Borrowed",
          content: `You have successfully borrowed "${result.book_title}". Due date: ${result.due_date ? formatDisplayDate(result.due_date) : 'N/A'}.`,
          type: "CIRCULATION",
          priority: "medium",
          metadata: {
            borrowingId: result.borrowing_id,
            bookTitle: result.book_title,
            dueDate: result.due_date
          }
        });
      }
      
      revalidatePath('/circulation', 'page');
      refreshCatalog();
    }

    return result;
  },
  DESK,
);

/**
 * Processes a book return.
 */
export const returnBook = createSafeAction(
  z
    .object({
      bookQr: z.string().min(1),
      idempotencyKey: z.string().optional(),
      previewOnly: z.boolean().optional().default(false),
      isManual: z.boolean().default(false),
      settleFine: z.boolean().optional().default(false),
      resolution: z.enum(['PAID', 'CONDONED']).optional().default('PAID'),
      remarks: z.string().trim().max(500).optional().nullable(),
      condition: bookConditionSchema.optional(),
    })
    .superRefine((val, ctx) => {
      if (!val.previewOnly && !val.condition) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['condition'], message: CONDITION_REQUIRED });
      }
      if (!val.previewOnly && val.settleFine && val.resolution === 'CONDONED') {
        const trimmed = (val.remarks ?? '').trim();
        if (trimmed.length < 5) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['remarks'],
            message: 'Remarks of at least 5 characters are required when condoning a fine.',
          });
        }
      }
    }),
  async ({ bookQr: rawBookQr, idempotencyKey, previewOnly, isManual, settleFine, resolution, remarks, condition }, { supabase, profile: staff, role: staffRole }) => {
    if (!previewOnly && settleFine && resolution === 'CONDONED' && !isManager(staffRole)) {
      throw new Error('Only librarians and super admins can condone a fine.');
    }
    const bookQr = await toCopyQr(supabase, rawBookQr);
    // Find the current borrower to notify them
    let studentUserId: string | null = null;
    if (!previewOnly) {
      const { data: copy } = await supabase
        .from('book_copies')
        .select('id,book_id')
        .eq('qr_string', bookQr.trim())
        .maybeSingle();
      
      if (copy) {
        const { data: record } = await supabase
          .from('borrowing_records')
          .select('user_id')
          .eq('book_copy_id', copy.id)
          .in('status', ['ACTIVE', 'OVERDUE', 'LOST'])
          .is('returned_at', null)
          .maybeSingle();
        
        if (record) {
          studentUserId = record.user_id;
        }
      }
    }

    const admin = createAdminClient();
    const { data, error } = await admin.rpc('process_qr_return', {
      p_librarian_id: String(staff.id),
      p_book_qr: bookQr.trim(),
      p_idempotency_key: idempotencyKey ?? null,
      p_preview_only: previewOnly,
      ...(previewOnly
        ? {}
        : {
            p_settle_fine: settleFine,
            p_resolution: resolution,
            p_remarks: remarks?.trim() || null,
          }),
    });

    if (error) {
      logger.error('circulation', 'Return RPC error', { error: error.message, bookQr });
      throw error;
    }

    const result = (data ?? {}) as {
      ok?: boolean;
      idempotent?: boolean;
      code?: string;
      message?: string;
      borrowing_id?: string;
      book_title?: string;
      student_name?: string;
      reservation_ready?: boolean;
      reserved_for?: string;
      borrowed_at?: string;
      due_date?: string;
      fine_amount?: number | string;
      overdue_days?: number;
      borrow_condition?: string | null;
      borrow_condition_remarks?: string | null;
    };

    if (!result.ok) {
      logger.warn('circulation', `Return failed: ${result.message}`, { bookQr, code: result.code });
      throw new Error(refusal(result.message || 'Return failed.', isManual));
    }

    if (previewOnly && result.borrowing_id) {
      // Show the condition recorded at borrow, so new damage can be traced to this borrow.
      const { data: borrowed } = await admin
        .from('borrowing_records')
        .select('borrow_condition, borrow_condition_remarks')
        .eq('id', result.borrowing_id)
        .maybeSingle();
      result.borrow_condition = borrowed?.borrow_condition ?? null;
      result.borrow_condition_remarks = borrowed?.borrow_condition_remarks ?? null;
    }

    // An orphaned copy (marked borrowed with no borrow record) has nothing to attach a condition to.
    if (!previewOnly && result.borrowing_id) {
      await saveBookCondition(result.borrowing_id, 'return', condition!);
    }

    if (!previewOnly && !result.idempotent) {
      logger.info('circulation', 'Return successful', { bookQr, librarianId: staff.id });

      // Notify the student
      if (studentUserId) {
        await sendNotification({
          userId: studentUserId,
          title: "Book Returned",
          content: `You have successfully returned "${result.book_title}". Thank you!`,
          type: "CIRCULATION",
          priority: "medium",
          metadata: {
            bookTitle: result.book_title,
            returnedAt: new Date().toISOString()
          }
        });
      }

      revalidatePath('/circulation', 'page');
      revalidatePath('/history');
      revalidatePath('/dashboard');
      refreshCatalog();
    }

    return result;
  },
  DESK,
);
