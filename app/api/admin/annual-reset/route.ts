import { NextResponse } from "next/server";
import { logAuditActivity } from "@/lib/audit";
import { withAuthApi } from "@/lib/api-utils";

export const POST = withAuthApi(async (req, { supabase, user }) => {
  // This suspends every student, so a bare POST must never run it.
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || (body as { confirm?: unknown }).confirm !== "RESET") {
    return NextResponse.json(
      { error: "Confirmation required: send {\"confirm\":\"RESET\"} to run the semestral reset." },
      { status: 400 }
    );
  }

  // One SQL function suspends every student and their library card. Reading the ids back in the
  // app was capped at 1,000 rows, so cards past that stayed active (M8).
  const { data: affectedCount, error } = await supabase.rpc("annual_student_reset");

  if (error) {
    console.error("Semestral reset RPC error:", error);
    return NextResponse.json({ error: "Failed to execute semestral reset" }, { status: 500 });
  }

  await logAuditActivity(
    user.id,
    "system",
    null,
    "annual_reset",
    "Mass suspension of student patron accounts for the new semester (faculty not affected).",
    {
      affectedCount: affectedCount ?? 0,
      role: "patron",
      action: "SUSPENDED"
    },
    { status: "ACTIVE" },
    { status: "SUSPENDED" }
  );

  return NextResponse.json({
    success: true,
    message: "Semestral reset complete. All student patron accounts have been suspended. Faculty accounts were not changed."
  });
}, { allowedRoles: ["super_admin"] });
