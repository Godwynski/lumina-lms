import { revalidatePath } from "next/cache";
import { refreshCatalog } from "@/lib/catalog-cache";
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

      // The database only names the limit. Say what to do about it.
      const message = result.code !== "RESERVATION_LIMIT" ? result.message
        : userId && userId !== user.id ? "This patron has reached the reservation limit."
        : "You have reached your reservation limit. Cancel a reservation on your Dashboard to reserve this book.";

      return NextResponse.json(
        { ok: false, message: message || "Reservation failed", code: result.code },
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

    refreshCatalog();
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

