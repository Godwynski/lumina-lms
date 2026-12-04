import { NextResponse } from "next/server";
import { logAuditActivity } from "@/lib/audit";
import { ReservationCreateSchema } from "@/lib/validations/api";
import { isStaff, type Role } from "@/lib/auth/permissions";
import { withAuthApi } from "@/lib/api-utils";

// Any signed-in user; staff may also act on behalf of others (checked below).
export const POST = withAuthApi(async (request, { supabase, user, profile }) => {
  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { ok: false, message: "Invalid JSON body" },
        { status: 400 }
      );
    }

    const parseResult = ReservationCreateSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return NextResponse.json(
        {
          ok: false,
          message: parseResult.error.issues[0]?.message || "Invalid reservation data",
          errors: parseResult.error.issues,
        },
        { status: 400 }
      );
    }

    const { bookId, userId } = parseResult.data;

    if (userId && userId !== user.id) {
      if (!isStaff(profile.role as Role, profile)) {
        return NextResponse.json(
          { ok: false, message: "Only staff members can reserve books on behalf of other users", code: "FORBIDDEN" },
          { status: 403 }
        );
      }
    }

    const { data, error } = await supabase.rpc("create_reservation_atomic", {
      p_actor_id: user.id,
      p_book_id: bookId,
      p_target_user_id: userId ?? null,
    });

    if (error) throw error;

    const result = (data ?? {}) as {
      ok?: boolean;
      code?: string;
      message?: string;
      reservation_id?: string;
      status?: 'READY' | 'ACTIVE';
      queue_position?: number;
      copy_id?: string;
      hold_expires_at?: string;
      hold_expiry_days?: number;
    };

    if (!result.ok) {
      const statusByCode: Record<string, number> = {
        INVALID_INPUT: 400,
        FORBIDDEN: 403,
        UNAUTHORIZED: 401,
        TARGET_USER_NOT_FOUND: 404,
        BOOK_NOT_FOUND: 404,
        DUPLICATE: 409,
        DUPLICATE_ACTIVE_RESERVATION: 409,
        RESERVATION_LIMIT: 409,
        ACCOUNT_INACTIVE: 403,
      };

      return NextResponse.json(
        { ok: false, message: result.message || "Reservation failed", code: result.code },
        { status: statusByCode[result.code ?? ""] ?? 400 }
      );
    }

    // Log successful reservation
    await logAuditActivity(
      user.id,
      "reservation",
      result.reservation_id || null,
      "reserve",
      `Placed reservation for book (ID: ${bookId})${userId ? ` for user ${userId}` : ""}`,
      { 
        status: result.status, 
        queuePosition: result.queue_position,
        targetUserId: userId || user.id
      },
      null,
      { status: result.status, queue_position: result.queue_position }
    );

    const { revalidateTag, revalidatePath } = await import('next/cache');
    revalidateTag('public-books', 'max');
    revalidateTag(`book-${bookId}`, 'max');
    revalidatePath('/student-catalog', 'page');
    revalidatePath('/dashboard', 'page');

    return NextResponse.json(result);
  } catch (error) {
    console.error("Reservation error:", error);
    return NextResponse.json(
      { error: "Reservation failed", ok: false },
      { status: 500 }
    );
  }
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET: Get reservations for a book or user
export const GET = withAuthApi(async (request, { supabase, user, profile }) => {
  try {
    const isStaffUser = isStaff(profile.role as Role, profile);

    const searchParams = new URL(request.url).searchParams;
    const bookId = searchParams.get("bookId");
    const userId = searchParams.get("userId");
    const status = searchParams.get("status")?.toUpperCase();
    if (status && status !== "ACTIVE" && status !== "READY") {
      return NextResponse.json({ error: "status must be ACTIVE or READY" }, { status: 400 });
    }
    if ((bookId && !UUID.test(bookId)) || (userId && !UUID.test(userId))) {
      return NextResponse.json({ error: "bookId and userId must be valid IDs" }, { status: 400 });
    }

    // Open holds: queued (ACTIVE) and waiting at the desk (READY) (P4-CIR-022)
    let query = supabase.from("reservations").select("*").in("status", status ? [status] : ["READY", "ACTIVE"]);

    if (bookId) {
      query = query.eq("book_id", bookId);
    }
    if (userId) {
      if (!isStaffUser && userId !== user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      query = query.eq("user_id", userId);
    } else if (!isStaffUser) {
      query = query.eq("user_id", user.id);
    }

    const { data, error } = await query.order("queue_position");

    if (error) throw error;

    return NextResponse.json(data || []);
  } catch (error) {
    console.error("Get reservations error:", error);
    return NextResponse.json(
      { error: "Failed to fetch reservations" },
      { status: 500 }
    );
  }
});
