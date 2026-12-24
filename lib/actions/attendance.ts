"use server";

import { getMe } from "@/lib/auth-helpers";
import { revalidatePath } from "next/cache";
import { createSafeAction } from "./action-utils";
import { z } from "zod";
import { libraryDate } from "@/lib/date-range";
import { toIdentifier } from "@/lib/identifiers";
import { logger } from "@/lib/logger";
import { sendNotification } from "@/lib/notifications";
import { formatDisplayTime } from "@/lib/utils";
import { isValidPolicyValue } from "./policy-constants";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface AttendanceRecord {
  id: string;
  check_in_at: string;
  check_out_at: string | null;
  user_id: string;
  notes?: string | null;
  profiles?: {
    full_name: string | null;
    student_id?: string | null;
  };
}

export type AttendanceActionStatus = "IN" | "OUT" | "ALREADY_IN" | "NOT_CHECKED_IN";
export type AttendanceActionOutcome =
  | "CHECKED_IN"
  | "UPDATED"
  | "ALREADY_IN"
  | "CHECKED_OUT"
  | "NOT_CHECKED_IN";

export interface AttendanceActionResult {
  status: AttendanceActionStatus;
  outcome: AttendanceActionOutcome;
  recordedAt: string | null;
  message: string;
  description: string;
  userName: string;
  userId: string;
}

const RECENT_CHECKIN_WINDOW_MS = 60_000;
const DEFAULT_CLOSING_TIME = "17:00";
const NO_LOG_OUT = "No Log Out";
const attendanceDateRange = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() })
  .refine(({ from, to }) => !from || !to || from <= to);

/** Finds the active patron behind a library card number or a student ID. */
async function findPatron(supabase: SupabaseClient, cardNumber: string, isManual: boolean) {
  const { data: card, error: cardError } = await supabase
    .from("library_cards")
    .select("user_id, profiles(full_name, status)")
    .eq("card_number", cardNumber)
    .ilike("status", "active")
    .maybeSingle();
  if (cardError) {
    logger.error("Attendance", "Failed to query library card", { cardNumber }, cardError);
    throw new Error("Database error while checking library card.");
  }

  let patron: { id: string; full_name?: string | null; status?: string | null };
  if (card) {
    const profile = Array.isArray(card.profiles) ? card.profiles[0] : card.profiles;
    patron = { ...(profile as { full_name: string | null; status: string | null } | null), id: card.user_id };
  } else {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, status")
      .eq("student_id", cardNumber)
      .maybeSingle();
    if (error) {
      logger.error("Attendance", "Failed to query profile by student ID", { studentId: cardNumber }, error);
      throw new Error("Database error while checking student ID.");
    }
    if (!data) {
      throw new Error(isManual
        ? "The identifier is not recognized by the system. Please ensure the user has an active account."
        : "Invalid or inactive library card. Please ensure the card is activated in the system.");
    }
    patron = data;
  }

  if (patron.status?.toUpperCase() !== "ACTIVE") {
    throw new Error(`User account is ${patron.status?.toLowerCase() || "inactive"}. Attendance restricted.`);
  }
  return { userId: patron.id, userName: patron.full_name || "User" };
}

/** When a visit nobody checked out ends: closing time that day, but never before the check-in. */
async function forgottenVisitEnd(supabase: SupabaseClient, checkInAt: string): Promise<string> {
  const { data } = await supabase
    .from("system_settings")
    .select("value")
    .eq("key", "library_closing_time")
    .maybeSingle();
  const saved = typeof data?.value === "string" ? data.value.trim() : "";
  const closingTime = isValidPolicyValue("library_closing_time", saved) ? saved : DEFAULT_CLOSING_TIME;
  const closingAt = Date.parse(`${libraryDate(checkInAt)}T${closingTime}:00+08:00`);
  return new Date(Math.max(Date.parse(checkInAt), closingAt)).toISOString();
}

/**
 * Records an explicit check-in or check-out for a patron by library card or student ID.
 * Identical rules apply for QR camera scans and manual entries.
 */
export const recordAttendanceByCard = createSafeAction(
  z.object({
    cardNumber: z.string(),
    mode: z.enum(["in", "out"]),
    isManual: z.boolean().default(false),
  }),
  async ({ cardNumber, mode, isManual }, { supabase }): Promise<AttendanceActionResult> => {
    // Card numbers and patron IDs are saved in capitals; a typed lowercase ID is the same ID.
    const patron = await findPatron(supabase, toIdentifier(cardNumber), isManual);
    const { userId, userName } = patron;

    const { data: open, error: openError } = await supabase
      .from("attendance")
      .select("id, check_in_at")
      .eq("user_id", userId)
      .is("check_out_at", null)
      .order("check_in_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (openError) {
      logger.error("Attendance", "Failed to query active record", { userId }, openError);
      throw new Error("Database error while checking active sessions.");
    }

    const now = new Date().toISOString();
    // Set when the open visit is from an earlier day. A visit from today stays open after closing
    // time, so evening check-outs and repeat scans behave normally (P4-ATT-003/006).
    const forgottenEnd = open && libraryDate(open.check_in_at) < libraryDate(now)
      ? await forgottenVisitEnd(supabase, open.check_in_at)
      : null;

    const saved = async (result: Omit<AttendanceActionResult, "userId" | "userName">, notice?: { title: string; content: string }) => {
      if (notice) await sendNotification({ userId, ...notice, type: "SYSTEM", priority: "medium" });
      revalidatePath("/attendance", "page");
      revalidatePath("/dashboard", "page");
      return { ...result, ...patron };
    };

    if (mode === "out") {
      if (!open) {
        return {
          status: "NOT_CHECKED_IN",
          outcome: "NOT_CHECKED_IN",
          recordedAt: null,
          message: `${userName} is not currently checked in.`,
          description: "No active check-in session found.",
          ...patron,
        };
      }

      const endedAt = forgottenEnd ?? now;
      const { error } = await supabase
        .from("attendance")
        .update({ check_out_at: endedAt, ...(forgottenEnd && { notes: NO_LOG_OUT }) })
        .eq("id", open.id);
      if (error) throw new Error("Failed to register Time Out.");

      return saved({
        status: "OUT",
        outcome: "CHECKED_OUT",
        recordedAt: endedAt,
        message: forgottenEnd ? `Previous check-in for ${userName} closed as No Log Out.` : `Goodbye, ${userName}!`,
        description: forgottenEnd ? "Closed previous session as No Log Out." : "Timed out successfully.",
      }, {
        title: "Attendance: Time Out",
        content: forgottenEnd
          ? `Your previous attendance session was closed as No Log Out at ${formatDisplayTime(endedAt)}.`
          : `You have successfully recorded your Time Out at ${formatDisplayTime(endedAt)}.`,
      });
    }

    if (open && !forgottenEnd) {
      if (Date.parse(now) - Date.parse(open.check_in_at) >= RECENT_CHECKIN_WINDOW_MS) {
        return {
          status: "ALREADY_IN",
          outcome: "ALREADY_IN",
          recordedAt: open.check_in_at,
          message: "You are already checked in",
          description: `${userName} is already checked in.`,
          ...patron,
        };
      }
      const { error } = await supabase.from("attendance").update({ check_in_at: now }).eq("id", open.id);
      if (error) throw new Error("Failed to update Time In.");
      return saved({
        status: "IN",
        outcome: "UPDATED",
        recordedAt: now,
        message: `Check-in updated for ${userName}.`,
        description: "Check-in time updated.",
      });
    }

    if (open) {
      const { error } = await supabase
        .from("attendance")
        .update({ check_out_at: forgottenEnd, notes: NO_LOG_OUT })
        .eq("id", open.id);
      if (error) throw new Error("Failed to close previous attendance session.");
    }

    const { error } = await supabase.from("attendance").insert({ user_id: userId, check_in_at: now });
    if (error) {
      // Another desk checked them in first: one open visit per person is allowed.
      throw new Error(error.code === "23505"
        ? "An active attendance session is already in progress for this card."
        : "Failed to register Time In.");
    }
    return saved({
      status: "IN",
      outcome: "CHECKED_IN",
      recordedAt: now,
      message: `Welcome, ${userName}!`,
      description: "Timed in successfully.",
    }, {
      title: "Attendance: Time In",
      content: `You have successfully recorded your Time In at ${formatDisplayTime(now)}.`,
    });
  },
  {
    allowedRoles: ["super_admin", "librarian", "library_staff"],
    allowedPermissions: ["manage_attendance"],
  }
);

const staffAttendanceSorts = {
  'checkin-desc': ['check_in_at', false],
  'checkin-asc': ['check_in_at', true],
  'checkout-desc': ['check_out_at', false],
  'checkout-asc': ['check_out_at', true],
  'patron-asc': ['profiles(full_name)', true],
  'patron-desc': ['profiles(full_name)', false],
} as const;

export type AttendanceSort = keyof typeof staffAttendanceSorts;

type AttendanceHistoryOptions = {
  page: number;
  search?: string;
  dateRange?: { from?: string; to?: string };
  sort?: string;
};

export type AttendanceHistoryPage = {
  records: AttendanceRecord[];
  total: number;
  page: number;
  pageSize: number;
};

function staffHistoryQuery(supabase: SupabaseClient, options: AttendanceHistoryOptions) {
  const sort = options.sort ?? 'checkin-desc';
  if (!Object.hasOwn(staffAttendanceSorts, sort)) throw new Error('Invalid attendance sort');
  const dates = attendanceDateRange.safeParse(options.dateRange ?? {});
  if (!dates.success) throw new Error('Invalid date range');
  const { from, to } = dates.data;
  const search = options.search?.replace(/[,()%*\\:]/g, " ").trim();
  const profiles = search ? 'profiles!inner(full_name, student_id)' : 'profiles(full_name, student_id)';
  let query = supabase.from('attendance')
    .select(`id, check_in_at, check_out_at, user_id, notes, ${profiles}` as const, { count: 'exact' });
  if (from) query = query.gte('check_in_at', `${from}T00:00:00+08:00`);
  if (to) {
    const end = new Date(`${to}T00:00:00+08:00`);
    end.setUTCDate(end.getUTCDate() + 1);
    query = query.lt('check_in_at', end.toISOString());
  }
  if (search) {
    query = query.or(`full_name.ilike.%${search}%,student_id.ilike.%${search}%`, { referencedTable: 'profiles' });
  }
  const [column, ascending] = staffAttendanceSorts[sort as AttendanceSort];
  return query.order(column, { ascending, nullsFirst: false }).order('id', { ascending: false });
}

/** One page of everyone's visits, for people who manage attendance. */
export async function getAttendanceHistoryPage(options: AttendanceHistoryOptions): Promise<AttendanceHistoryPage> {
  const me = await getMe();
  if (!me) throw new Error('Unauthorized');
  if (!me.hasPermission('manage_attendance')) throw new Error('Forbidden');
  const pageSize = 10;
  let page = options.page;
  if (!Number.isSafeInteger(page) || page < 1 || page > Math.floor(Number.MAX_SAFE_INTEGER / pageSize)) {
    throw new Error('Invalid attendance page');
  }

  const readPage = (target: number) =>
    staffHistoryQuery(me.supabase, options).range((target - 1) * pageSize, target * pageSize - 1);
  let result = await readPage(page);
  if (page > 1 && result.error?.code === 'PGRST103') {
    // The total can shrink between the count the caller saw and this request.
    const probe = await staffHistoryQuery(me.supabase, options).limit(1);
    if (probe.error) throw probe.error;
    page = Math.max(1, Math.ceil((probe.count ?? 0) / pageSize));
    result = await readPage(page);
  }
  if (result.error) throw result.error;
  return {
    page,
    pageSize,
    total: result.count ?? 0,
    records: (result.data ?? []).map(({ profiles, ...record }) => ({
      ...record,
      profiles: Array.isArray(profiles) ? profiles[0] : profiles,
    })) as AttendanceRecord[],
  };
}

const MY_ATTENDANCE_BATCH = 1000; // PostgREST returns at most 1,000 rows per request
const MY_ATTENDANCE_LIMIT = 10_000;

/** The signed-in person's own visits, newest first. */
export async function getMyAttendance(): Promise<AttendanceRecord[]> {
  const me = await getMe();
  if (!me) throw new Error("Unauthorized");

  const records: AttendanceRecord[] = [];
  while (records.length < MY_ATTENDANCE_LIMIT) {
    const { data, error } = await me.supabase
      .from("attendance")
      .select("id, check_in_at, check_out_at, user_id, notes")
      .eq("user_id", me.user.id)
      .order("check_in_at", { ascending: false })
      .order("id", { ascending: false })
      .range(records.length, records.length + MY_ATTENDANCE_BATCH - 1);
    if (error) throw error;
    records.push(...data);
    if (data.length < MY_ATTENDANCE_BATCH) break;
  }
  return records;
}
