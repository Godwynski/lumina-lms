'use server';

import { z } from 'zod';
import { createSafeAction } from './action-utils';
import { accessionNumberSchema } from '@/lib/validations/catalog';
import { toIdentifier } from '@/lib/identifiers';
import { logger } from '@/lib/logger';
import { revalidateTag, revalidatePath } from 'next/cache';
import { SupabaseClient } from '@supabase/supabase-js';
import { sendNotification } from '@/lib/notifications';
import { format } from 'date-fns';
import { createAdminClient } from '@/lib/supabase/admin';
import { computeOverdueFine } from '@/lib/fines';
import { SELF_BORROW_MESSAGE, toBorrowWording } from '@/lib/circulation-wording';
import { bookConditionSchema, type BookConditionInput } from '@/lib/book-condition';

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


export interface BorrowingBlock {
  overdueCount: number;
  receivableTotal: number;
}

/**
 * Computes borrowing eligibility metrics (overdue borrows & unsettled receivable fines)
 * without throwing for overdue/fine blocks. Still throws if profile is missing/inactive.
 */
async function checkUserBorrowingEligibility(
  supabase: SupabaseClient,
  userId: string,
  options: { skipProfileCheck?: boolean } = {}
): Promise<BorrowingBlock> {
  if (!options.skipProfileCheck) {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('status, full_name')
      .eq('id', userId)
      .single();

    if (profileError || !profile) {
      throw new Error('User profile not found.');
    }

    if (profile.status?.toUpperCase() !== 'ACTIVE') {
      throw new Error(`Account is ${profile.status?.toLowerCase() || 'inactive'}. Borrowing is restricted.`);
    }
  }

  const [{ data: records, error: recordsError }, { data: setting }] = await Promise.all([
    supabase
      .from('borrowing_records')
      .select('id, status, due_date, returned_at, fine_amount, fine_settled_at')
      .eq('user_id', userId)
      .or('status.in.(ACTIVE,OVERDUE,LOST),fine_settled_at.is.null'),
    supabase
      .from('system_settings')
      .select('value')
      .eq('key', 'overdue_fine_per_day')
      .maybeSingle(),
  ]);

  if (recordsError) {
    throw new Error('Failed to verify borrowing history.');
  }

  const parsedRate = setting?.value != null && setting.value !== '' ? Number(setting.value) : 5;
  const fineRate = Number.isNaN(parsedRate) ? 5 : parsedRate;
  const nowMs = Date.now();

  let overdueCount = 0;
  let receivableTotal = 0;

  for (const row of records ?? []) {
    const status = String(row.status ?? '').toUpperCase();
    const dueMs = new Date(row.due_date).getTime();
    // An unreturned lost book blocks borrowing like an overdue one.
    const isOverdue =
      status === 'OVERDUE' ||
      (status === 'LOST' && row.returned_at == null) ||
      (status === 'ACTIVE' && !Number.isNaN(dueMs) && dueMs < nowMs);
    if (isOverdue) {
      overdueCount += 1;
    }

    if (row.fine_settled_at == null && (row.fine_amount != null || status === 'ACTIVE' || status === 'OVERDUE' || status === 'LOST')) {
      const fine = computeOverdueFine(
        {
          due_date: row.due_date,
          returned_at: row.returned_at ?? null,
          status: row.status,
          fine_amount: row.fine_amount,
        },
        fineRate
      );
      if (fine > 0) {
        receivableTotal = Number((receivableTotal + fine).toFixed(2));
      }
    }
  }

  return { overdueCount, receivableTotal };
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

function formatBlockErrorMessage(block: BorrowingBlock): string {
  if (block.overdueCount > 0 && block.receivableTotal > 0) {
    return `User has ${block.overdueCount} overdue book(s) and ₱${block.receivableTotal.toFixed(2)} in unpaid fines. Please settle them before borrowing more.`;
  }
  if (block.overdueCount > 0) {
    return `User has ${block.overdueCount} overdue book(s). Please return them before borrowing more.`;
  }
  return `User has ₱${block.receivableTotal.toFixed(2)} in unpaid fines. Please settle them before borrowing more.`;
}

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

    // 1. Try resolving as Library Card (Student)
    if (expectedType !== 'book') {
      const cardSelect = `
          card_number,
          status,
          user_id,
          profiles:user_id (
            full_name,
            student_id,
            status
          )
        `;
      let { data: card, error: cardError } = await supabase
        .from('library_cards')
        .select(cardSelect)
        .eq('card_number', value)
        .maybeSingle();

      if (cardError) throw new Error(cardError.message);

      // Fallback: a typed student ID. Use that student's real card, since checkout looks up the
      // card number and card numbers are random LIB-… values, not student IDs.
      if (!card) {
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('id')
          .eq('student_id', value)
          .maybeSingle();

        if (profileError) throw new Error(profileError.message);

        if (profile) {
          const { data: ownCard, error: ownCardError } = await supabase
            .from('library_cards')
            .select(cardSelect)
            .eq('user_id', profile.id)
            .maybeSingle();
          if (ownCardError) throw new Error(ownCardError.message);
          card = ownCard;
        }
      }

      if (card) {
        if (card.user_id === staffUserId) {
          throw new Error(SELF_BORROW_MESSAGE);
        }

        // Validation logic
        if (card.status?.toUpperCase() !== 'ACTIVE') {
          throw new Error('Library card is not active.');
        }

        const profile = Array.isArray(card.profiles) ? card.profiles[0] : card.profiles;
        if (profile?.status?.toUpperCase() !== 'ACTIVE') {
          throw new Error(`Patron account is ${profile?.status?.toLowerCase() || 'inactive'}.`);
        }

        const block = await checkUserBorrowingEligibility(supabase, card.user_id, {
          skipProfileCheck: true,
        });

        return {
          type: 'student',
          data: {
            cardNumber: card.card_number,
            status: card.status,
            userId: card.user_id,
            fullName: profile?.full_name ?? 'Patron',
            studentId: profile?.student_id ?? 'N/A',
            block,
          }
        };
      }
    }

    // 2. Try resolving as Book Copy
    if (expectedType !== 'student') {
      const copySelect = `
          id,
          qr_string,
          status,
          book_id,
          books:book_id (
            title
          )
        `;
      let { data: copy, error: copyError } = await supabase
        .from('book_copies')
        .select(copySelect)
        .eq('qr_string', value)
        .maybeSingle();

      // Typed entry: staff often key in the accession number printed on the label.
      if (!copy && !copyError && isAccessionNumber(value)) {
        ({ data: copy, error: copyError } = await supabase
          .from('book_copies')
          .select(copySelect)
          .ilike('accession_number', value)
          .maybeSingle());
      }

      if (copyError) throw new Error(copyError.message);

      if (copy) {
        const book = Array.isArray(copy.books) ? copy.books[0] : copy.books;
        return {
          type: 'book',
          data: {
            copyId: copy.id,
            qrString: copy.qr_string,
            status: copy.status,
            bookId: copy.book_id,
            bookTitle: book?.title ?? 'Unknown title',
          }
        };
      }
    }

    const errorMessage = isManual 
      ? 'The identifier is not recognized by the circulation system.'
      : 'Scanned QR is not recognized by the circulation system.';

    throw new Error(errorMessage);
  },
  { allowedRoles: ['super_admin', 'librarian', 'library_staff'], allowedPermissions: ['manage_circulation'] }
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

    // 1. Pre-validation: Eligibility & Override Check (only if not preview)
    let studentUserId: string | null = null;
    let eligibility: BorrowingBlock = { overdueCount: 0, receivableTotal: 0 };
    let isBlocked = false;

    if (!previewOnly) {
       if (trimmedOverride && staffRole !== 'librarian' && staffRole !== 'super_admin') {
         throw new Error('Only librarians and super admins can override borrowing blocks.');
       }

       // First resolve the student to get user_id
       const { data: card } = await supabase
         .from('library_cards')
         .select('user_id')
         .eq('card_number', cardNumber)
         .single();
       
       if (card) {
         if (card.user_id === String(staff.id)) {
           throw new Error(SELF_BORROW_MESSAGE);
         }
         studentUserId = card.user_id;
         eligibility = await checkUserBorrowingEligibility(supabase, card.user_id);
         isBlocked = eligibility.overdueCount > 0 || eligibility.receivableTotal > 0;
         if (isBlocked && !trimmedOverride) {
           throw new Error(formatBlockErrorMessage(eligibility));
         }
       }
    }

    // 2. Execute RPC using Admin Client to bypass client execution restrictions
    const admin = createAdminClient();
    const hasOverride = !previewOnly && isBlocked && Boolean(trimmedOverride);
    const { data, error } = await admin.rpc('process_qr_checkout', {
      p_librarian_id: String(staff.id),
      p_card_qr: cardNumber,
      p_book_qr: bookQr.trim(),
      p_idempotency_key: idempotencyKey ?? null,
      p_preview_only: previewOnly,
      ...(hasOverride
        ? {
            p_override_reason: trimmedOverride,
            p_override_meta: {
              overdueCount: eligibility.overdueCount,
              receivableTotal: eligibility.receivableTotal,
            },
          }
        : {}),
    });

    if (error) {
      logger.error('circulation', 'Checkout RPC error', { error: error.message, bookQr });
      throw new Error(toBorrowWording(error.message) || 'Borrowing failed.');
    }

    const result = (data ?? {}) as { 
      ok?: boolean; 
      code?: string; 
      message?: string;
      borrowing_id?: string;
      book_title?: string;
      student_name?: string;
      due_date?: string;
    };

    if (!result.ok) {
      logger.warn('circulation', `Checkout failed: ${result.message}`, { bookQr, code: result.code });
      
      let message = toBorrowWording(result.message) || 'Borrowing failed.';
      if (isManual && message.toLowerCase().includes('not found')) {
        message = 'The identifier is not recognized by the circulation system.';
      }
      
      throw new Error(message);
    }

    if (!previewOnly) {
      await saveBookCondition(result.borrowing_id, 'borrow', condition!);
      logger.info('circulation', 'Checkout successful', { bookQr, librarianId: staff.id });

      // Notify the student
      if (studentUserId) {
        await sendNotification({
          userId: studentUserId,
          title: "Book Borrowed",
          content: `You have successfully borrowed "${result.book_title}". Due date: ${result.due_date ? format(new Date(result.due_date), "MMM dd, yyyy") : 'N/A'}.`,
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
      revalidateTag('catalog', 'max');
      revalidateTag('public-books', 'max');
    }

    return result;
  },
  { 
    allowedRoles: ['super_admin', 'librarian', 'library_staff'],
    allowedPermissions: ['manage_circulation']
  }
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
    if (!previewOnly && settleFine && resolution === 'CONDONED' && staffRole !== 'librarian' && staffRole !== 'super_admin') {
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
      throw new Error(error.message || 'Return failed.');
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
      
      let message = result.message || 'Return failed.';
      if (isManual && message.toLowerCase().includes('not found')) {
        message = 'The identifier is not recognized by the circulation system.';
      }
      
      throw new Error(message);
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
      revalidateTag('catalog', 'max');
      revalidateTag('public-books', 'max');
    }

    return result;
  },
  { 
    allowedRoles: ['super_admin', 'librarian', 'library_staff'],
    allowedPermissions: ['manage_circulation']
  }
);
