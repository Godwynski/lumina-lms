'use server';

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { escapeLikePattern } from "@/lib/utils";
import { isAbortError } from "../error-utils";
import { logger } from "@/lib/logger";
import { createSafeAction } from "./action-utils";
import { SupabaseClient } from "@supabase/supabase-js";
import { computeOverdueFine, parseFineRate } from "@/lib/fines";
import { logAuditActivity } from "@/lib/audit";
import { bookConditionSchema } from "@/lib/validations/api";

type BookInfo = {
  id: string;
  title: string;
  author: string;
  cover_url: string | null;
};

export type BorrowStatus = "ACTIVE" | "RETURNED" | "OVERDUE";
export type FineResolution = "PAID" | "CONDONED";

export type BorrowingRecord = {
  id: string;
  book_copy_id: string;
  user_id: string;
  status: BorrowStatus;
  borrowed_at: string;
  due_date: string;
  returned_at: string | null;
  copy_qr?: string | null;
  fine_amount?: number;
  fine_settled_at?: string | null;
  fine_resolution?: FineResolution | null;
  fine_remarks?: string | null;
  fine_settled_by?: string | null;
  borrow_condition?: string | null;
  borrow_condition_remarks?: string | null;
  return_condition?: string | null;
  return_condition_remarks?: string | null;

  books: BookInfo | null;
  profiles: {
    id: string;
    full_name: string | null;
    email: string | null;
    student_id: string | null;
  } | null;
};

interface HistoryRpcRow {
  id: string;
  book_copy_id: string;
  user_id: string;
  status: BorrowStatus;
  borrowed_at: string;
  due_date: string;
  returned_at: string | null;
  fine_amount?: number | string | null;
  fine_settled_at?: string | null;
  fine_resolution?: FineResolution | null;
  fine_remarks?: string | null;
  fine_settled_by?: string | null;
  borrow_condition?: string | null;
  borrow_condition_remarks?: string | null;
  return_condition?: string | null;
  return_condition_remarks?: string | null;
  copy_qr?: string | null;
  total_count?: number | string;
  book_id?: string | null;
  book_title?: string | null;
  book_author?: string | null;
  book_cover_url?: string | null;
  profile_id?: string | null;
  profile_name?: string | null;
  profile_email?: string | null;
  profile_student_id?: string | null;
}

const HISTORY_SORTS = new Set([
  'borrowed_asc', 'borrowed_desc', 'due_asc', 'due_desc', 'title_asc', 'title_desc', 'patron_asc', 'patron_desc',
]);

export async function getBorrowingHistory(
  userId: string | null,
  page: number = 1,
  pageSize: number = 10,
  statusFilter?: string,
  searchQuery?: string,
  preFetchedSupabase?: SupabaseClient,
  resolutionFilter?: string,
  sort?: string
): Promise<{ records: BorrowingRecord[]; totalCount: number }> {
  const supabase = preFetchedSupabase || await createClient();
  // One query for dates, status, barcodes, books and patrons. It takes the search text as a parameter,
  // so punctuation can stay; only LIKE wildcards are escaped.
  const { data, error } = await supabase.rpc('get_borrowing_history_v2', {
    p_user_id: userId,
    p_page: page,
    p_page_size: pageSize,
    p_status: statusFilter && statusFilter !== 'all' ? statusFilter : null,
    p_search: (searchQuery && escapeLikePattern(searchQuery)) || null,
    ...(resolutionFilter && resolutionFilter !== 'all' ? { p_resolution: resolutionFilter.toUpperCase() } : {}),
    ...(sort && HISTORY_SORTS.has(sort) ? { p_sort: sort } : {}),
  });
  if (error) {
    if (!isAbortError(error)) logger.error('history', 'Loading borrowing history failed', { error: error.message });
    throw error;
  }

  const rows = (data ?? []) as HistoryRpcRow[];
  return {
    totalCount: Number(rows[0]?.total_count ?? 0),
    records: rows.map((row) => ({
      id: row.id,
      book_copy_id: row.book_copy_id,
      user_id: row.user_id,
      status: row.status,
      borrowed_at: row.borrowed_at,
      due_date: row.due_date,
      returned_at: row.returned_at,
      copy_qr: row.copy_qr ?? null,
      fine_amount: computeOverdueFine(row),
      fine_settled_at: row.fine_settled_at ?? null,
      fine_resolution: row.fine_resolution ?? null,
      fine_remarks: row.fine_remarks ?? null,
      fine_settled_by: row.fine_settled_by ?? null,
      borrow_condition: row.borrow_condition ?? null,
      borrow_condition_remarks: row.borrow_condition_remarks ?? null,
      return_condition: row.return_condition ?? null,
      return_condition_remarks: row.return_condition_remarks ?? null,
      books: row.book_id ? {
        id: row.book_id,
        title: row.book_title || 'Unknown Title',
        author: row.book_author || 'Unknown Author',
        cover_url: row.book_cover_url || null,
      } : null,
      profiles: row.profile_id ? {
        id: row.profile_id,
        full_name: row.profile_name ?? null,
        email: row.profile_email ?? null,
        student_id: row.profile_student_id ?? null,
      } : null,
    })),
  };
}

/**
 * Fetches all filtered borrowing history rows (not just one page) for xlsx export.
 * Enforces caller scoping so patrons can export only their own history.
 */
export const exportBorrowingHistory = createSafeAction(
  z.object({
    status: z.string().optional().default("all"),
    resolution: z.string().optional().default("all"),
    search: z.string().optional().default(""),
    scope: z.enum(["logs", "personal"]).optional().default("personal"),
  }),
  async ({ status, resolution, search, scope }, { userId, supabase, profile, role }) => {
    const isPrivileged =
      role === "super_admin" ||
      role === "librarian" ||
      (role === "library_staff" && !!profile?.permissions?.manage_circulation);

    const targetUserId = scope === "logs" && isPrivileged ? null : userId;
    const pageSize = 1000;
    const first = await getBorrowingHistory(targetUserId, 1, pageSize, status, search, supabase, resolution);
    const allRecords = [...first.records];
    const totalPages = Math.ceil(first.totalCount / pageSize);
    for (let p = 2; p <= totalPages; p++) {
      const next = await getBorrowingHistory(targetUserId, p, pageSize, status, search, supabase, resolution);
      allRecords.push(...next.records);
    }

    await logAuditActivity(userId, "system", null, "export_history", `Exported ${allRecords.length} borrowing records`, {
      rows: allRecords.length, status, resolution, search, scope: targetUserId ? "personal" : "logs",
    });

    return {
      records: allRecords,
      totalCount: first.totalCount,
    };
  },
  {
    allowedRoles: ["super_admin", "librarian", "library_staff", "patron"],
  }
);

/**
 * Snapshots and settles an overdue fine on a borrowing record as PAID or CONDONED.
 */
export const settleBorrowingFine = createSafeAction(
  z
    .object({
      recordId: z.string().uuid(),
      mode: z.enum(["settle", "return_and_settle", "return_only"]).optional().default("settle"),
      resolution: z.enum(["PAID", "CONDONED"]).optional().default("PAID"),
      remarks: z.string().trim().max(500).optional().nullable(),
      /** Required when this call returns the book (REQ008: condition before any return). */
      condition: bookConditionSchema.optional(),
    })
    .superRefine((val, ctx) => {
      if (val.mode !== "return_only" && val.resolution === "CONDONED") {
        const trimmed = (val.remarks ?? "").trim();
        if (trimmed.length < 5) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["remarks"],
            message: "Remarks of at least 5 characters are required when condoning a fine.",
          });
        }
      }
    }),
  async ({ recordId, mode, resolution, remarks, condition }, { userId, role }) => {
    if (mode !== "return_only" && resolution === "CONDONED" && role !== "librarian" && role !== "super_admin") {
      throw new Error("Only librarians and super admins can condone a fine.");
    }
    const admin = createAdminClient();
    const { data: record, error: fetchError } = await admin
      .from("borrowing_records")
      .select("id, book_copy_id, due_date, returned_at, status, fine_amount, fine_settled_at")
      .eq("id", recordId)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!record) throw new Error("Borrowing record not found.");
    if (record.fine_settled_at) throw new Error("Overdue penalty is already settled.");

    let returnedAt = record.returned_at;
    let snapshotFine: number | null =
      record.fine_amount != null ? Number(record.fine_amount) : null;

    if (!returnedAt) {
      if (mode === "settle") {
        throw new Error("Book must be returned before settling the penalty.");
      }
      if (!condition) {
        throw new Error("Check the book condition before confirming the return.");
      }

      const { data: copy, error: copyError } = await admin
        .from("book_copies")
        .select("qr_string")
        .eq("id", record.book_copy_id)
        .maybeSingle();

      if (copyError) throw copyError;
      if (!copy?.qr_string) throw new Error("Book copy QR code not found.");

      const { data: rpcRaw, error: rpcError } = await admin.rpc("process_qr_return", {
        p_librarian_id: userId,
        p_book_qr: copy.qr_string,
        p_idempotency_key: null,
        p_preview_only: false,
      });

      if (rpcError) throw rpcError;
      const rpcRes = rpcRaw as {
        ok?: boolean;
        message?: string;
        returned_at?: string;
        fine_amount?: number | string | null;
      } | null;

      if (!rpcRes?.ok) {
        throw new Error(rpcRes?.message || "Failed to return overdue book.");
      }

      returnedAt = rpcRes.returned_at || new Date().toISOString();

      const { error: conditionError } = await admin
        .from("borrowing_records")
        .update({
          return_condition: condition.condition,
          return_condition_remarks: condition.remarks?.trim() || null,
        })
        .eq("id", recordId);
      if (conditionError) {
        throw new Error("The book was returned, but its condition was not saved.");
      }
      if (rpcRes.fine_amount != null) {
        snapshotFine = Number(rpcRes.fine_amount);
      }
    } else if (mode === "return_only") {
      throw new Error("Book is already returned.");
    }

    if (mode === "return_only") {
      revalidatePath("/history");
      revalidatePath("/circulation");
      revalidatePath("/dashboard");
      return { id: recordId, fine_amount: snapshotFine ?? 0, fine_settled_at: null as string | null };
    }

    const { data: setting } = await admin
      .from("system_settings")
      .select("value")
      .eq("key", "overdue_fine_per_day")
      .maybeSingle();

    const fineRate = parseFineRate(setting?.value);
    const finalFine =
      snapshotFine != null
        ? snapshotFine
        : computeOverdueFine({ ...record, returned_at: returnedAt }, fineRate);

    if (finalFine <= 0) {
      throw new Error("This record has no overdue penalty to settle.");
    }

    const settledAt = new Date().toISOString();
    const trimmedRemarks = remarks?.trim() || null;
    const { data: settled, error: updateError } = await admin
      .from("borrowing_records")
      .update({
        fine_amount: finalFine,
        fine_settled_at: settledAt,
        fine_resolution: resolution,
        fine_remarks: trimmedRemarks,
        fine_settled_by: userId,
        updated_at: settledAt,
      })
      .eq("id", recordId)
      .is("fine_settled_at", null)
      .select("id")
      .maybeSingle();

    if (updateError) throw updateError;
    if (!settled) throw new Error("Overdue penalty is already settled.");

    revalidatePath("/history");
    revalidatePath("/circulation");
    revalidatePath("/dashboard");

    return {
      id: recordId,
      fine_amount: finalFine,
      fine_settled_at: settledAt,
      fine_resolution: resolution,
      fine_remarks: trimmedRemarks,
      fine_settled_by: userId,
    };
  },
  {
    allowedRoles: ["super_admin", "librarian", "library_staff"],
    allowedPermissions: ["manage_circulation"],
  }
);

/** Contact details and a borrowing summary for the borrower modal (P4-HIS-002). */
export const getBorrowerDetails = createSafeAction(
  z.object({ userId: z.string().uuid() }),
  async ({ userId }, { supabase }) => {
    const [{ data: profile }, { data: card }, { data: borrows }] = await Promise.all([
      supabase.from("profiles").select("phone, department").eq("id", userId).maybeSingle(),
      supabase.from("library_cards").select("card_number").eq("user_id", userId).maybeSingle(),
      supabase
        .from("borrowing_records")
        .select("status, due_date, returned_at, fine_amount, fine_settled_at")
        .eq("user_id", userId)
        .or("status.in.(ACTIVE,OVERDUE),and(fine_settled_at.is.null,fine_amount.gt.0)"),
    ]);
    const now = Date.now();
    const rows = borrows ?? [];
    const open = rows.filter(r => r.status === "ACTIVE" || r.status === "OVERDUE");
    return {
      phone: profile?.phone ?? null,
      department: profile?.department ?? null,
      cardNumber: card?.card_number ?? null,
      activeBorrows: open.length,
      overdueBorrows: open.filter(r => r.status === "OVERDUE" || new Date(r.due_date).getTime() < now).length,
      unpaidFines: rows.filter(r => !r.fine_settled_at).reduce((sum, r) => sum + computeOverdueFine(r), 0),
    };
  },
  {
    allowedRoles: ["super_admin", "librarian", "library_staff"],
    allowedPermissions: ["manage_circulation"],
  }
);

export const getUserBorrowingHistory = createSafeAction(
  z.object({
    userId: z.string().min(1),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(50).default(10),
    sort: z.enum(["title_asc", "title_desc", "borrowed_asc", "borrowed_desc", "due_asc", "due_desc"]).optional(),
  }),
  async ({ userId, page, pageSize, sort }, { supabase }) => {
    return getBorrowingHistory(userId, page, pageSize, "all", undefined, supabase, undefined, sort);
  },
  {
    allowedRoles: ["super_admin", "librarian"],
  }
);
