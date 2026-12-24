import { connection, NextResponse } from "next/server";
import { ZodError } from "zod";
import { withAuthApi } from "@/lib/api-utils";
import { auditLogQuery, parseAuditFilters, withActors } from "@/lib/audit-log-query";
import { isAbortError } from "@/lib/error-utils";

export const GET = withAuthApi(async (request, { supabase }) => {
  await connection();
  try {
    const searchParams = new URL(request.url).searchParams;
    const { limit, offset } = parseAuditFilters(searchParams);
    const { data, error, count } = await auditLogQuery(supabase, searchParams, true).range(offset, offset + limit - 1);
    if (error) throw error;

    return NextResponse.json({ logs: await withActors(supabase, data ?? []), total: count || 0, limit, offset });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ error: "Invalid audit filters." }, { status: 400 });
    if (isAbortError(error)) return new Response(null, { status: 499 }); // Client Closed Request
    console.error("Error fetching audit logs:", error);
    return NextResponse.json({ error: "Failed to fetch audit logs" }, { status: 500 });
  }
}, { allowedRoles: ["super_admin", "librarian"] });
