"use server";

import { getMe } from "@/lib/auth-helpers";
import { getReportDatasets } from "@/lib/auth/report-access";
import { logAuditActivity } from "@/lib/audit";
import { computeOverdueFine } from "@/lib/fines";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isOverdueReport, REPORT_DATASETS, REPORT_PREVIEW_ROWS, reportConfigSchema, withSharedOverdueScope,
  type ReportCell, type ReportOutput, type ReportResult, type ReportResultSection, type ReportSection,
} from "@/lib/report-builder";

const PAGE_SIZE = 500;
const SECTION_ROW_LIMIT = 25_000;
const EXPORT_ROW_LIMIT = 40_000;
type Session = NonNullable<Awaited<ReturnType<typeof getMe>>>;
type DateRange = { from: string; to: string };
type RawRow = Record<string, unknown> & { id: string };
type Intent = "preview" | ReportOutput;

class ReportError extends Error {}

const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" });
const timeFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dateColumns = new Set(["check_in_at", "check_out_at", "borrowed_at", "due_date", "returned_at", "fine_settled_at", "created_at"]);
const profileColumns = ["full_name", "student_id", "email", "department"];

function shiftDay(day: string, count: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function timeBucket(day: string, group: ReportSection["group"]) {
  if (group === "year") return day.slice(0, 4);
  if (group === "month") return day.slice(0, 7);
  if (group === "week") {
    const weekday = new Date(day + "T00:00:00Z").getUTCDay();
    return shiftDay(day, -((weekday + 6) % 7));
  }
  return day;
}

function relation(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return relation(value[0]);
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function sectionSource(section: ReportSection) {
  const details = section.metric === "records";
  const search = !!section.search.trim();
  const personal = profileColumns.filter(column => details && section.columns.includes(column));
  switch (section.dataset) {
    case "attendance": {
      const names = new Set([...personal, ...(search ? ["full_name", "student_id"] : [])]);
      const fields = ["id", "check_in_at", "check_out_at", "notes", ...(section.metric === "visitors" ? ["user_id"] : [])];
      if (names.size) fields.push(`profiles(${[...names].join(",")})`);
      return { table: "attendance", fields: fields.join(","), date: "check_in_at" };
    }
    case "borrowing": {
      const names = new Set([...personal, ...(search ? profileColumns : [])]);
      const fields = ["id", "borrowed_at", "due_date", "returned_at", "status", "fine_amount", "fine_settled_at", "fine_resolution"];
      if (details || search) fields.push("book_copies(qr_string,books(title,author))");
      if (details) fields.push("fine_remarks");
      if (names.size) fields.push(`profiles!borrowing_records_user_id_fkey(${[...names].join(",")})`);
      const date = section.metric === "returns" ? "returned_at" :
        ["SETTLED", "PAID", "CONDONED"].includes(section.filter) && details ? "fine_settled_at" : "borrowed_at";
      return { table: "borrowing_records", fields: fields.join(","), date };
    }
    case "inventory":
      return { table: "books", fields: "id,title,author,isbn,location,section,dewey_decimal,author_number,edition,publisher,published_year,copyright_text,total_copies,available_copies,is_active,categories(name)", date: null };
    case "copies":
      return { table: "book_copies", fields: "id,accession_number,accession_sort,status,section,location,call_number,author_number,books(title,author,isbn,edition,publisher,published_year,copyright_text,section,location,dewey_decimal,author_number),book_copy_lifecycle(acquisition_method,acquired_on)", date: null };
    case "users": {
      const fields = new Set(["id", "created_at", "role", "status", ...(details ? section.columns : []),
        ...(search ? ["full_name", "email", "student_id", "department"] : [])]);
      return { table: "profiles", fields: [...fields].join(","), date: "created_at" };
    }
  }
}

async function fetchRows(
  session: Session, section: ReportSection, source: ReturnType<typeof sectionSource>, period: DateRange, cutoff?: string,
) {
  const result: RawRow[] = [];
  let cursor: string | undefined;
  const until = shiftDay(period.to, 1);
  // Acquisition details are closed to signed-in users; buildReport has already checked the role.
  const client = section.dataset === "copies" ? createAdminClient() : session.supabase;
  while (true) {
    let query = client.from(source.table).select(source.fields).order("id").limit(PAGE_SIZE);
    if (cursor) query = query.gt("id", cursor);
    if (cutoff) query = query.lt("due_date", cutoff).or(`returned_at.is.null,returned_at.gte.${cutoff}`);
    if (source.date) query = query.gte(source.date, period.from + "T00:00:00+08:00")
      .lt(source.date, until + "T00:00:00+08:00");
    if (section.dataset === "users" && session.role === "librarian") query = query.neq("role", "super_admin");
    if (section.dataset === "users" && section.filter !== "all") query = query.eq("status", section.filter);
    if (section.dataset === "inventory" && section.filter !== "all") query = query.eq("is_active", section.filter === "ACTIVE");
    if (section.dataset === "copies" && section.filter !== "all") query = query.eq("status", section.filter);
    if (section.dataset === "attendance") {
      if (section.filter === "Active") query = query.is("check_out_at", null);
      if (section.filter === "Completed") query = query.not("check_out_at", "is", null);
      if (section.filter === "No Log Out") query = query.eq("notes", "No Log Out");
    }
    if (section.dataset === "borrowing") {
      if (["ACTIVE", "RETURNED"].includes(section.filter)) query = query.eq("status", section.filter);
      if (section.filter === "SETTLED") query = query.not("fine_settled_at", "is", null);
      if (["PAID", "CONDONED"].includes(section.filter)) query = query.eq("fine_resolution", section.filter);
    }
    const { data, error } = await query;
    if (error) throw new ReportError(`Could not load ${REPORT_DATASETS[section.dataset].label}. Try again.`);
    const rows = (data ?? []) as unknown as RawRow[];
    result.push(...rows);
    if (result.length > SECTION_ROW_LIMIT) {
      const filter = section.dataset === "inventory" ? "Choose active or archived titles." : section.dataset === "copies" ? "Choose one copy status." : "Choose a shorter date range.";
      throw new ReportError(`${REPORT_DATASETS[section.dataset].label} exceeds 25,000 source rows. ${filter}`);
    }
    if (rows.length < PAGE_SIZE) return result;
    cursor = rows[rows.length - 1].id;
  }
}

function reportRow(row: RawRow, dataset: ReportSection["dataset"], now: Date, fineRate?: number) {
  switch (dataset) {
    case "attendance":
      return { ...row, ...relation(row.profiles), status: row.notes === "No Log Out" ? "No Log Out" : row.check_out_at ? "Completed" : "Active" };
    case "borrowing": {
      const copy = relation(row.book_copies);
      const isLate = row.status === "ACTIVE" && typeof row.due_date === "string" && Date.parse(row.due_date) < now.getTime();
      const fine = fineRate === undefined ? row.fine_amount : computeOverdueFine({
        due_date: String(row.due_date),
        returned_at: typeof row.returned_at === "string" ? row.returned_at : null,
        status: String(row.status),
        fine_amount: row.fine_amount == null ? null : Number(row.fine_amount),
      }, fineRate);
      return { ...row, ...relation(row.profiles), ...relation(copy.books), qr_string: copy.qr_string, status: isLate ? "OVERDUE" : row.status, fine_amount: fine };
    }
    case "inventory":
      return { ...row, status: row.is_active ? "ACTIVE" : "ARCHIVED", category: relation(row.categories).name };
    case "copies": {
      // A copy holds its own value only when it differs from its title.
      const book = relation(row.books);
      return {
        ...row, title: book.title, author: book.author, isbn: book.isbn, edition: book.edition, publisher: book.publisher,
        copyright: book.copyright_text ?? book.published_year, section: row.section ?? book.section, location: row.location ?? book.location,
        call_number: row.call_number ?? book.dewey_decimal, author_number: row.author_number ?? book.author_number,
        ...relation(row.book_copy_lifecycle),
      };
    }
    case "users":
      return row;
  }
}

function matchesStatus(row: Record<string, unknown>, section: ReportSection) {
  const filter = section.filter;
  if (filter === "all") return true;
  if (section.dataset === "borrowing") {
    const fine = Number(row.fine_amount ?? 0);
    const receivable = row.status === "RETURNED" && fine > 0 && !row.fine_settled_at;
    if (filter === "OVERDUE") return row.status === "OVERDUE" || receivable;
    if (filter === "RETURNED") return row.status === "RETURNED" && !receivable;
    if (["SETTLED", "PAID", "CONDONED"].includes(filter)) {
      return !!row.fine_settled_at && fine > 0 && (filter === "SETTLED" || row.fine_resolution === filter);
    }
  }
  return row.status === filter;
}

function matches(row: Record<string, unknown>, section: ReportSection, search: string) {
  return matchesStatus(row, section) && (!search || ["full_name", "student_id", "email", "title", "author", "qr_string", "isbn", "category", "location", "department", "accession_number", "section", "publisher", "call_number", "dewey_decimal"].some(key =>
    typeof row[key] === "string" && row[key].toLowerCase().includes(search)));
}

function tableCell(row: Record<string, unknown>, key: string): ReportCell {
  const raw = row[key];
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  if (!dateColumns.has(key)) return raw;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : `${dayFormatter.format(date)} ${timeFormatter.format(date)}`;
}

function summarize(
  rows: Record<string, unknown>[], section: ReportSection, dateColumn: string | null, period: DateRange,
): ReportCell[][] {
  const counts = new Map<string, number>();
  const visitors = new Map<string, Set<unknown>>();
  if (dateColumn) {
    for (let day = period.from; day <= period.to; day = shiftDay(day, 1)) {
      counts.set(timeBucket(day, section.group), 0);
    }
  }
  for (const row of rows) {
    const bucket = dateColumn
      ? timeBucket(dayFormatter.format(new Date(String(row[dateColumn]))), section.group)
      : String(row[section.group] || (section.group === "category" ? "Uncategorized" : section.group === "section" ? "No section" : section.group === "status" ? "No status" : "No location"));
    if (section.metric === "visitors") {
      const distinct = visitors.get(bucket) ?? new Set();
      distinct.add(row.user_id);
      visitors.set(bucket, distinct);
      counts.set(bucket, distinct.size);
    } else {
      const value = section.dataset === "inventory" && section.metric === "copies" ? Number(row.total_copies ?? 0) :
        section.metric === "available" ? Number(row.available_copies ?? 0) : 1;
      counts.set(bucket, (counts.get(bucket) ?? 0) + value);
    }
  }
  const entries = [...counts];
  if (!dateColumn) entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return entries;
}

function getPreviewWindow(rowCount: number, requestedPage: number) {
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(rowCount / REPORT_PREVIEW_ROWS)));
  const start = (page - 1) * REPORT_PREVIEW_ROWS;
  return { page, start, end: start + REPORT_PREVIEW_ROWS };
}

function getOverdueSection(
  section: ReportSection, raw: RawRow[], cutoff: string, historic: boolean, intent: Intent, requestedPage: number,
): ReportResultSection {
  const department = section.overdueDepartment?.toLowerCase();
  const search = section.search.trim().toLowerCase();
  const cutoffTime = Date.parse(cutoff);
  const studentsOnly = section.overdueStudentsOnly === true;
  const departmentOptions = new Set<string>();
  const entries = raw.flatMap(row => {
    const due = Date.parse(String(row.due_date));
    if (!Number.isFinite(due) || due >= cutoffTime || (row.returned_at && Date.parse(String(row.returned_at)) < cutoffTime)) return [];
    const patron = relation(row.profiles);
    if (studentsOnly && (patron.role !== "patron" || patron.patron_type !== "student")) return [];
    const name = typeof patron.department === "string" ? patron.department.trim() : "";
    if (intent === "preview" && name) departmentOptions.add(name);
    if (department && name.toLowerCase() !== department) return [];
    const book = relation(row.book_copies);
    const entry: Record<string, unknown> = { ...row, ...patron, ...relation(book.books), qr_string: book.qr_string };
    return matches(entry, section, search) ? [entry] : [];
  }).sort((a, b) => Date.parse(String(a.due_date)) - Date.parse(String(b.due_date)));

  const people = new Map<unknown, { first: Record<string, unknown>; count: number }>();
  for (const entry of entries) {
    const person = people.get(entry.user_id);
    if (person) person.count++;
    else people.set(entry.user_id, { first: entry, count: 1 });
  }

  const books = section.metric === "overdue_books";
  const title = section.name || (books ? "Overdue books" : studentsOnly ? "Students and totals" : "Borrowers and totals");
  const columns = REPORT_DATASETS.borrowing.columns as Record<string, string>;
  const rows = books
    ? entries.map(row => section.columns.map(column => tableCell(row, column)))
    : [...people.values()].map(({ first, count }) => [
      tableCell(first, "student_id"), tableCell(first, "full_name"), tableCell(first, "department"), count, tableCell(first, "due_date"),
    ]);
  const scope = [
    historic ? `End of ${section.overdueAsOf} (Manila time)` : "As of now (Manila time)",
    studentsOnly ? "Students only" : "All borrowers",
    section.overdueDepartment ? `Department ${section.overdueDepartment}` : "All departments",
    search ? `Search “${section.search.trim()}”` : "",
    "Live logs only · Archived records excluded",
  ].filter(Boolean).join(" · ");
  const window = intent === "preview" ? getPreviewWindow(rows.length, requestedPage) : undefined;
  return {
    id: section.id, title, scope, display: "table",
    headers: books ? section.columns.map(column => columns[column])
      : ["Patron ID", studentsOnly ? "Student" : "Borrower", "Department", "Overdue books", "Oldest due"],
    rows: window ? rows.slice(window.start, window.end) : rows,
    ...(window && { previewPage: window.page }),
    rowCount: rows.length,
    ...(intent === "preview" && { departmentOptions: [...departmentOptions].sort((a, b) => a.localeCompare(b)) }),
  };
}

async function getSection(
  session: Session, section: ReportSection, period: DateRange, now: Date, intent: Intent, requestedPage: number, fineRate?: number,
): Promise<ReportResultSection> {
  const source = sectionSource(section);
  const definition = REPORT_DATASETS[section.dataset];
  const metricName = (definition.metrics as Record<string, string>)[section.metric];
  const dateLabel = source.date === "returned_at" ? "Return date" :
    source.date === "fine_settled_at" ? "Settlement date" :
    section.dataset === "attendance" ? "Check-in date" : section.dataset === "users" ? "Registration date" : "Borrow date";
  const range = source.date ? `${dateLabel} · ${period.from} to ${period.to} · Manila time`
    : `Stock as of ${dayFormatter.format(now)} ${timeFormatter.format(now)} Manila time`;
  const status = (definition.filters as Record<string, string>)[section.filter];
  const coverage = section.dataset === "attendance" || section.dataset === "borrowing" ? "Live logs only · Archived records excluded" : "";
  const search = section.search.trim().toLowerCase();
  const entries = (await fetchRows(session, section, source, period))
    .map(row => reportRow(row, section.dataset, now, fineRate)).filter(row => matches(row, section, search));
  const details = section.metric === "records";
  const window = details && intent === "preview" ? getPreviewWindow(entries.length, requestedPage) : undefined;
  let rows: ReportCell[][];
  if (details) {
    const key = source.date ?? "title";
    entries.sort((a, b) => source.date
      ? Date.parse(String(b[key])) - Date.parse(String(a[key]))
      : section.dataset === "copies"
        ? Number(a.accession_sort ?? 0) - Number(b.accession_sort ?? 0) || String(a.accession_number).localeCompare(String(b.accession_number))
        : String(a[key] || "").localeCompare(String(b[key] || "")));
    rows = (window ? entries.slice(window.start, window.end) : entries)
      .map(row => section.columns.map(column => tableCell(row, column)));
  } else {
    rows = summarize(entries, section, source.date, period);
  }
  const groupLabel = { day: "Date", week: "Week of (Monday)", month: "Month", year: "Year", category: "Category", location: "Location", section: "Section", status: "Copy status" }[section.group];
  return {
    id: section.id,
    title: section.name || (details ? metricName : `${metricName} by ${section.group}`),
    scope: [range, status, coverage, search ? "Search filter applied" : ""].filter(Boolean).join(" · "),
    display: section.display,
    headers: details ? section.columns.map(column => (definition.columns as Record<string, string>)[column]) : [groupLabel, metricName],
    rows,
    rowCount: details ? entries.length : rows.length,
    ...(window && { previewPage: window.page }),
  };
}

function includesFines(section: ReportSection) {
  return section.dataset === "borrowing" && section.metric === "records" && section.columns.includes("fine_amount");
}

async function getFineRate(session: Session) {
  const { data, error } = await session.supabase.from("system_settings").select("value").eq("key", "overdue_fine_per_day").maybeSingle();
  if (error) throw new ReportError("Could not load the fine policy. Try again.");
  const rate = data?.value != null && data.value !== "" ? Number(data.value) : 5;
  return Number.isFinite(rate) ? rate : 5;
}

export async function buildReport(input: unknown, intent: Intent = "preview", page = 1): Promise<ReportResult> {
  const me = await getMe();
  if (!me) throw new ReportError("Unauthorized");
  const allowed = getReportDatasets(me.role, me.profile);
  if (!allowed.length) throw new ReportError("Forbidden");
  const parsed = reportConfigSchema.safeParse(input);
  if (!parsed.success) throw new ReportError("Choose valid dates spanning up to five years and select at least one column for each table.");
  if (!["preview", "pdf", "excel", "csv"].includes(intent)) throw new ReportError("Choose a valid export format.");
  const config = parsed.data;
  if (config.sections.some(section => !allowed.includes(section.dataset))) throw new ReportError("Forbidden");
  if (intent === "csv" && config.sections.length !== 1) throw new ReportError("Choose one section for CSV.");
  if (intent === "preview" && (!Number.isSafeInteger(page) || page < 1)) throw new ReportError("Choose a valid preview page.");
  const now = new Date();
  const today = dayFormatter.format(now);
  if (config.sections.some(section => isOverdueReport(section) && section.overdueAsOf && section.overdueAsOf > today)) {
    throw new ReportError("The overdue cutoff cannot be in the future.");
  }
  const overdueRows = new Map<string, Promise<RawRow[]>>();
  const fineRate = config.sections.some(includesFines) ? getFineRate(me) : undefined;
  const sections = await Promise.all(withSharedOverdueScope(config.sections).map(async section => {
    if (!isOverdueReport(section)) {
      return getSection(me, section, section.dates ?? config, now, intent, page, includesFines(section) ? await fineRate : undefined);
    }
    const historic = !!section.overdueAsOf && section.overdueAsOf < today;
    const cutoff = historic ? shiftDay(section.overdueAsOf!, 1) + "T00:00:00+08:00" : now.toISOString();
    let source = overdueRows.get(cutoff);
    if (!source) {
      source = fetchRows(me, section, {
        table: "borrowing_records", date: null,
        fields: "id,user_id,borrowed_at,due_date,returned_at,profiles!borrowing_records_user_id_fkey(full_name,student_id,email,department,role,patron_type),book_copies(qr_string,books(title,author))",
      }, config, cutoff);
      overdueRows.set(cutoff, source);
    }
    return getOverdueSection(section, await source, cutoff, historic, intent, page);
  }));
  if (intent !== "preview") {
    if (sections.reduce((count, section) => count + section.rowCount, 0) > EXPORT_ROW_LIMIT) {
      throw new ReportError("This report exceeds 40,000 output rows. Narrow the scope or export fewer sections.");
    }
    await logAuditActivity(me.user.id, "system", null, "report_generated", null, {
      format: intent, datasets: [...new Set(config.sections.map(section => section.dataset))],
    });
  }
  return { title: config.title, sections };
}

export async function requestReport(input: unknown, intent: Intent = "preview", page = 1) {
  try {
    return { success: true as const, report: await buildReport(input, intent, page) };
  } catch (error) {
    return { success: false as const, error: error instanceof ReportError ? error.message : "Could not build the report. Try again." };
  }
}
