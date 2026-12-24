import { connection, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { ZodError } from "zod";
import { withAuthApi } from "@/lib/api-utils";
import { logAuditActivity } from "@/lib/audit";
import { auditLogQuery, parseAuditFilters, withActors } from "@/lib/audit-log-query";
import { toBorrowAuditReason } from "@/lib/circulation-wording";
import { toCsv } from "@/lib/csv";
import { isAbortError } from "@/lib/error-utils";
import { fetchAll } from "@/lib/fetch-all";
import { fileStamp } from "@/lib/utils";

const FORMATS: Record<string, string> = {
  csv: "text/csv",
  json: "application/json",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const DEFAULT_COLUMNS = ["created_at", "full_name", "email", "entity_type", "action", "reason", "old_value", "new_value", "details"];
const HEADERS: Record<string, string> = {
  book_title: "Book",
  book_isbn: "ISBN",
  copy_barcode: "Copy barcode",
  copy_accession: "Accession Number",
  student_name: "Student",
  student_number: "Patron ID",
  created_at: "Timestamp",
  full_name: "Admin Name",
  email: "Email",
  entity_type: "Entity",
  entity_id: "Entity ID",
  action: "Action",
  reason: "Reason",
  old_value: "Old Value",
  new_value: "New Value",
  details: "Details",
};

type Row = Record<string, unknown> & { admin_id: string | null };
type Entry = Awaited<ReturnType<typeof withActors<Row>>>[number];

const valueOf = (entry: Entry, column: string) => {
  if (column === "full_name") return entry.profiles?.full_name || "Unknown";
  if (column === "email") return entry.profiles?.email || "";
  return entry[column as keyof Entry];
};

/** JSON keeps the stored values; "full_name" and "email" are the actor's. */
const toJson = (entries: Entry[], columns: string[]) => JSON.stringify(entries.map((entry) => Object.fromEntries(
  columns.map((column) => [
    column === "full_name" ? "admin_name" : column === "email" ? "admin_email" : column,
    valueOf(entry, column),
  ]),
)), null, 2);

const toCell = (entry: Entry, column: string) => {
  const value = valueOf(entry, column);
  if (!value) return "";
  // Manila wall-clock time ("sv-SE" gives yyyy-MM-dd HH:mm:ss); the server runs in UTC (M9).
  if (column === "created_at") return new Date(String(value)).toLocaleString("sv-SE", { timeZone: "Asia/Manila" });
  return typeof value === "object" ? JSON.stringify(value) : value;
};

function toExcel(headers: string[], rows: unknown[][]) {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, ...rows]), "Audit Logs");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

export const GET = withAuthApi(async (request, { supabase, role, user }) => {
  await connection();
  try {
    const searchParams = new URL(request.url).searchParams;
    parseAuditFilters(searchParams);
    const format = searchParams.get("format") || "csv";
    if (!Object.hasOwn(FORMATS, format)) {
      return NextResponse.json({ error: "Unsupported export format. Use csv, json or xlsx." }, { status: 400 });
    }

    // Page through everything that matches (M8), with the same whole Manila days as the screen (M9).
    const logs = await fetchAll<Row>((from, to) => auditLogQuery(supabase, searchParams).range(from, to), "Failed to export audit logs");

    const entries = (await withActors(supabase, logs))
      .filter((entry) => role !== "librarian" || entry.profiles?.role !== "super_admin")
      .map((entry) => ({ ...entry, reason: toBorrowAuditReason(entry.reason as string | null) }));

    await logAuditActivity(user.id, "system", null, "export_audit_logs", `Exported ${entries.length} audit entries`, {
      rows: entries.length, format, filters: Object.fromEntries(searchParams),
    });

    const known = (searchParams.get("columns") ?? "").split(",").filter((column) => Object.hasOwn(HEADERS, column));
    const columns = known.length ? known : DEFAULT_COLUMNS;
    const headers = columns.map((column) => HEADERS[column]);
    const cells = () => entries.map((entry) => columns.map((column) => toCell(entry, column)));
    const body = format === "json" ? toJson(entries, columns)
      : format === "xlsx" ? toExcel(headers, cells())
        : toCsv(headers, cells());

    return new NextResponse(body, {
      headers: {
        "Content-Type": FORMATS[format],
        "Content-Disposition": `attachment; filename="audit_logs_${fileStamp()}.${format}"`,
      },
    });
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ error: "Invalid audit filters." }, { status: 400 });
    if (isAbortError(error)) return new Response(null, { status: 499 }); // Client Closed Request
    console.error("Error exporting audit logs:", error);
    return NextResponse.json({ error: "Failed to export audit logs" }, { status: 500 });
  }
}, { allowedRoles: ["super_admin", "librarian"] });
