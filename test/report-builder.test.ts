import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockQueryBuilder, createMockSupabaseClient } from "./mocks/supabase";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildReport, requestReport } from "@/lib/actions/reports";
import { createReportSection, isStockDataset, REPORT_DATASETS, reportConfigSchema, type ReportDataset, reportCsv, type ReportConfig } from "@/lib/report-builder";
import { buildReportWorkbook } from "@/lib/report-workbook";
import * as xlsx from "xlsx";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("next/server", () => ({ after: (callback: () => unknown) => callback() }));

let db: ReturnType<typeof createMockSupabaseClient>;
let audit: ReturnType<typeof createMockSupabaseClient>;
const created = "2026-10-31T16:01:00Z";

function config(...sections: ReportConfig["sections"]): ReportConfig {
  return { title: "Library activity", from: "2026-11-01", to: "2026-11-02", sections };
}

function signIn(role: string, status = "ACTIVE", permissions = {}) {
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "actor" } } });
  db.setTableResponse("profiles", { id: "actor", role, status, permissions });
}

beforeEach(() => {
  db = createMockSupabaseClient();
  audit = createMockSupabaseClient();
  vi.mocked(createClient).mockResolvedValue(db.client as never);
  vi.mocked(createAdminClient).mockReturnValue(audit.client as never);
  signIn("librarian");
});

describe("Analytics report builder data", () => {
  it("counts distinct visitors by Manila day, fills an empty day, and keeps identifying fields out", async () => {
    db.setTableResponse("attendance", [
      { id: "1", user_id: "one", check_in_at: created },
      { id: "2", user_id: "one", check_in_at: created },
      { id: "3", user_id: "two", check_in_at: created },
    ]);
    const section = { ...createReportSection("attendance", "a"), metric: "visitors" as const, group: "day" as const };
    const report = await buildReport(config(section));
    expect(report.sections[0].rows).toEqual([["2026-11-01", 2], ["2026-11-02", 0]]);
    expect(db.getTableBuilder("attendance").gte).toHaveBeenCalledWith("check_in_at", "2026-11-01T00:00:00+08:00");
    expect(db.getTableBuilder("attendance").lt).toHaveBeenCalledWith("check_in_at", "2026-11-03T00:00:00+08:00");
    expect(db.getTableBuilder("attendance").select.mock.calls[0][0]).not.toContain("full_name");
    expect(audit.from).not.toHaveBeenCalled();
  });

  it("accepts a report template saved before the borrow rename, and still refuses unknown metrics", async () => {
    const section = createReportSection("borrowing", "b");
    const saved = (metric: string) => reportConfigSchema.safeParse({ ...config(section), sections: [{ ...section, metric }] });
    expect(saved("loans").data?.sections[0].metric).toBe("borrows");
    expect(saved("borrows").data?.sections[0].metric).toBe("borrows");
    expect(saved("lent").success).toBe(false);
  });

  it("uses the return date for return trends and keeps catalog stock outside the period", async () => {
    db.setTableResponse("borrowing_records", [{ id: "1", borrowed_at: "2026-10-01T00:00:00Z", returned_at: created }]);
    db.setTableResponse("books", [
      { id: "1", is_active: true, total_copies: 5, available_copies: 2, categories: { name: "Science" } },
      { id: "2", is_active: true, total_copies: 3, available_copies: 1, categories: { name: "Science" } },
    ]);
    const report = await buildReport(config(
      { ...createReportSection("borrowing", "b"), metric: "returns", group: "day" },
      { ...createReportSection("inventory", "i"), metric: "copies" },
    ));
    expect(report.sections[0].rows).toEqual([["2026-11-01", 1], ["2026-11-02", 0]]);
    expect(db.getTableBuilder("borrowing_records").gte).toHaveBeenCalledWith("returned_at", expect.any(String));
    expect(report.sections[1].rows).toEqual([["Science", 8]]);
    expect(report.sections[1].scope).toMatch(/^Stock as of/);
    expect(db.getTableBuilder("books").gte).not.toHaveBeenCalled();
  });

  it("paginates detail rows, previews a sample, and audits generation without names or filters", async () => {
    const first = createMockQueryBuilder(Array.from({ length: 500 }, (_, i) => ({
      id: String(i), is_active: true, title: `Book ${i}`, author: "A",
    })));
    const last = createMockQueryBuilder([{ id: "500", is_active: true, title: "=HYPERLINK()", author: "B" }]);
    for (const intent of ["preview", "csv"] as const) {
      db.from.mockImplementation((table: string) => table === "profiles" ? db.getTableBuilder(table) : last);
      db.from.mockImplementationOnce((table: string) => db.getTableBuilder(table)).mockReturnValueOnce(first);
      const request = config({ ...createReportSection("inventory", "i"), metric: "records", display: "table", columns: ["title"] });
      const report = await buildReport(request, intent);
      expect(report.sections[0].rowCount).toBe(501);
      expect(report.sections[0].rows).toHaveLength(intent === "preview" ? 8 : 501);
      expect(report.sections[0].headers).toEqual(["Title"]);
      if (intent === "csv") expect(reportCsv(report.sections[0])).toContain("'=HYPERLINK()");
    }
    expect(last.gt).toHaveBeenCalledWith("id", "499");
    expect(audit.getTableBuilder("audit_logs").insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      admin_id: "actor", action: "report_generated", details: { format: "csv", datasets: ["inventory"] },
    }));
  });

  it("rejects invalid dates, disallowed fields, mixed CSV, and dataset escalation before fetching records", async () => {
    const section = createReportSection("attendance", "a");
    await expect(buildReport({ ...config(section), to: "2026-11-31" })).rejects.toThrow(/valid/i);
    await expect(buildReport(config({ ...section, metric: "records", columns: ["phone"] }))).rejects.toThrow(/valid/i);
    await expect(buildReport(config(section, createReportSection("users", "u")), "csv")).rejects.toThrow(/one section/i);
    signIn("library_staff", "ACTIVE", { manage_attendance: true });
    await expect(buildReport(config(section, createReportSection("users", "u")))).rejects.toThrow("Forbidden");
    expect(db.from.mock.calls.every(([table]) => table === "profiles")).toBe(true);
  });

  it("rejects library staff (even with delegated permissions), suspended staff and patrons", async () => {
    db.setTableResponse("attendance", []);
    const request = config(createReportSection("attendance", "a"));
    signIn("library_staff", "ACTIVE", { manage_attendance: true, manage_circulation: true });
    await expect(buildReport(request)).rejects.toThrow("Forbidden");
    signIn("library_staff", "SUSPENDED", { manage_attendance: true });
    await expect(buildReport(request)).rejects.toThrow("Forbidden");
    signIn("patron");
    await expect(buildReport(request)).rejects.toThrow("Forbidden");
    db.auth.getUser.mockResolvedValue({ data: { user: null } });
    await expect(buildReport(request)).rejects.toThrow("Unauthorized");
  });

  it("reuses directory visibility and reports fetch failures without exporting", async () => {
    const section = { ...createReportSection("users", "u"), metric: "records" as const, display: "table" as const, columns: ["full_name"] };
    const directory = createMockQueryBuilder([{ id: "one", full_name: "Staff member", created_at: created }]);
    db.from.mockImplementationOnce(() => db.getTableBuilder("profiles")).mockReturnValueOnce(directory);
    const report = await buildReport(config(section));
    expect(directory.neq).toHaveBeenCalledWith("role", "super_admin");
    expect(report.sections[0].rows).toEqual([["Staff member"]]);
    db.setTableResponse("attendance", null, { message: "backend unavailable" });
    await expect(requestReport(config(createReportSection("attendance", "a")), "excel")).resolves.toEqual({
      success: false, error: "Could not load Attendance. Try again.",
    });
    expect(audit.from).not.toHaveBeenCalled();
  });

  it("exports attendance status and only selected columns with the same scopes in a multi-section workbook", async () => {
    db.setTableResponse("attendance", [{
      id: "one", check_in_at: created, check_out_at: "2026-11-01T02:01:00Z", notes: "No Log Out",
      profiles: { full_name: "Example person", student_id: "12345" },
    }]);
    db.setTableResponse("books", [{ id: "stock", is_active: true, title: "=A1", total_copies: 5 }]);
    const report = await buildReport(config(
      { ...createReportSection("attendance", "a"), metric: "records", display: "table", filter: "No Log Out", columns: ["check_in_at", "status", "notes"] },
      { ...createReportSection("inventory", "i"), metric: "records", display: "table", columns: ["title", "total_copies"] },
    ), "excel");
    const file = buildReportWorkbook(xlsx, report);
    const workbook = xlsx.read(xlsx.write(file, { type: "array", bookType: "xlsx" }), { type: "array" });
    expect(workbook.SheetNames).toEqual(["1. Attendance records", "2. Book list"]);
    const attendance = workbook.Sheets["1. Attendance records"];
    expect(attendance.A2.v).toContain("2026-11-01 to 2026-11-02");
    expect(attendance.A2.v).toContain("Archived records excluded");
    expect(db.getTableBuilder("attendance").eq).toHaveBeenCalledWith("notes", "No Log Out");
    expect(xlsx.utils.sheet_to_json(attendance, { range: 3 })).toEqual([{
      "Check-in": "2026-11-01 00:01", Status: "No Log Out", Notes: "No Log Out",
    }]);
    expect(workbook.Sheets["2. Book list"].A5).toMatchObject({ t: "s", v: "=A1" });
    expect(workbook.Sheets["2. Book list"].B5).toMatchObject({ t: "n", v: 5 });
  });

  it("includes returned receivables in Overdue and applies the library fine rate", async () => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    db.setTableResponse("system_settings", { value: "7" });
    db.setTableResponse("borrowing_records", [
      { id: "1", status: "RETURNED", borrowed_at: now.toISOString(), returned_at: now.toISOString(), fine_amount: 35 },
      { id: "2", status: "ACTIVE", borrowed_at: now.toISOString(), due_date: new Date(now.getTime() - 1000).toISOString(), returned_at: null },
      { id: "3", status: "RETURNED", borrowed_at: now.toISOString(), returned_at: now.toISOString(), fine_amount: 15, fine_settled_at: now.toISOString() },
    ]);
    const section = { ...createReportSection("borrowing", "b"), metric: "records" as const, display: "table" as const, columns: ["status", "fine_amount"] };
    const report = await buildReport({ ...config({ ...section, filter: "OVERDUE" }, { ...section, id: "returned", filter: "RETURNED" }), from: today, to: today });
    expect(report.sections[0].rows).toEqual([["RETURNED", 35], ["OVERDUE", 7]]);
    expect(report.sections[1].rows).toEqual([["RETURNED", 15]]);
    expect(db.getTableBuilder("system_settings").eq).toHaveBeenCalledExactlyOnceWith("key", "overdue_fine_per_day");
  });
});

describe("Accession register and new inventory columns", () => {
  const title = { title: "Botany", author: "Cruz", isbn: "1", edition: "2nd", publisher: "Rex", published_year: 1998, copyright_text: null, section: "Reference", location: "12-C", dewey_decimal: "580", author_number: "C1" };
  const copy = (accession_number: string, accession_sort: number, own = {}) => ({
    id: accession_number, accession_number, accession_sort, status: "AVAILABLE", section: null, location: null, call_number: null, author_number: null,
    books: title, book_copy_lifecycle: null, ...own,
  });
  const register = {
    ...createReportSection("copies", "c"), metric: "records" as const, display: "table" as const,
    columns: ["accession_number", "title", "copyright", "section", "location", "call_number", "author_number", "acquired_on"],
  };

  it("lists one row per copy in accession order, with the copy's own value before its title's", async () => {
    audit.setTableResponse("book_copies", [
      copy("10", 10), copy("9a", 9, { section: "Filipiniana", call_number: "581", books: [{ ...title, copyright_text: "1998-99" }] }),
      copy("9", 9, { book_copy_lifecycle: { acquired_on: "2025-01-02" } }),
    ]);
    const report = await buildReport(config(register), "csv");
    expect(report.sections[0].rows).toEqual([
      ["9", "Botany", 1998, "Reference", "12-C", "580", "C1", "2025-01-02"],
      ["9a", "Botany", "1998-99", "Filipiniana", "12-C", "581", "C1", null],
      ["10", "Botany", 1998, "Reference", "12-C", "580", "C1", null],
    ]);
    expect(report.sections[0].scope).toMatch(/^Stock as of .* All copies$/);
    expect(audit.getTableBuilder("book_copies").gte).not.toHaveBeenCalled();
    const workbook = buildReportWorkbook(xlsx, report);
    expect(workbook.SheetNames).toEqual(["1. Accession register"]);
    // Text, so 0012 or 6367a is not changed by Excel.
    expect(workbook.Sheets["1. Accession register"].A5).toMatchObject({ t: "s", v: "9" });
  });

  it("counts copies by section, shelf and status, and filters by status and search", async () => {
    audit.setTableResponse("book_copies", [
      copy("1", 1), copy("2", 2, { section: "Filipiniana", status: "LOST" }), copy("3", 3),
      copy("4", 4, { books: { ...title, section: null, location: null } }),
    ]);
    const by = async (group: "section" | "location" | "status", extra = {}) =>
      (await buildReport(config({ ...createReportSection("copies", "c"), group, ...extra }))).sections[0].rows;
    expect(await by("section")).toEqual([["Reference", 2], ["Filipiniana", 1], ["No section", 1]]);
    expect(await by("location")).toEqual([["12-C", 3], ["No location", 1]]);
    expect(await by("status")).toEqual([["AVAILABLE", 3], ["LOST", 1]]);
    expect(await by("section", { filter: "LOST" })).toEqual([["Filipiniana", 1]]);
    expect(audit.getTableBuilder("book_copies").eq).toHaveBeenCalledWith("status", "LOST");
    expect(await by("section", { search: "filipiniana" })).toEqual([["Filipiniana", 1]]);
    expect(await by("status", { search: "580" })).toEqual([["AVAILABLE", 3], ["LOST", 1]]);
  });

  it("reads a full-size register and refuses one that is too large", async () => {
    const copies = audit.getTableBuilder("book_copies");
    const pages = (total: number) => {
      let sent = 0;
      copies.limit.mockImplementation(() => {
        const size = Math.min(500, total - sent);
        const from = sent;
        sent += size;
        const page = createMockQueryBuilder(Array.from({ length: size }, (_, i) => copy(String(from + i + 1), from + i + 1)));
        page.gt.mockReturnValue(page);
        return page;
      });
    };
    pages(7488);
    const report = await buildReport(config(register), "excel");
    expect(report.sections[0].rowCount).toBe(7488);
    expect(report.sections[0].rows.at(-1)?.[0]).toBe("7488");
    pages(25_001);
    await expect(buildReport(config(register))).rejects.toThrow("Copies exceeds 25,000 source rows. Choose one copy status.");
  });

  it("shows the new title columns and groups titles by section", async () => {
    db.setTableResponse("books", [{ id: "1", is_active: true, total_copies: 4, ...title }, { id: "2", is_active: true, total_copies: 1, title: "Z" }]);
    const inventory = createReportSection("inventory", "i");
    const report = await buildReport(config(
      { ...inventory, metric: "copies", group: "section" },
      { ...inventory, id: "list", metric: "records", display: "table", columns: ["dewey_decimal", "author_number", "edition", "publisher", "copyright_text"] },
    ));
    expect(report.sections[0].rows).toEqual([["Reference", 4], ["No section", 1]]);
    expect(report.sections[1].headers).toEqual(["Call number", "Author number", "Edition", "Publisher", "Copyright"]);
    expect(report.sections[1].rows[0]).toEqual(["580", "C1", "2nd", "Rex", null]);
  });

  it("keeps dates, line charts and foreign groups away from current-stock reports, and every dataset's defaults valid", () => {
    const valid = (section: object) => reportConfigSchema.safeParse({ ...config(), sections: [section] }).success;
    for (const dataset of Object.keys(REPORT_DATASETS) as ReportDataset[]) {
      const section = createReportSection(dataset, "x");
      expect(valid(section)).toBe(true);
      expect(valid({ ...section, columns: Object.keys(REPORT_DATASETS[dataset].columns) })).toBe(true);
      expect(isStockDataset(dataset)).toBe(dataset === "inventory" || dataset === "copies");
    }
    const copies = createReportSection("copies", "c");
    expect(valid({ ...copies, dates: { from: "2026-11-01", to: "2026-11-02" } })).toBe(false);
    for (const change of [{ display: "line" }, { group: "month" }, { group: "category" }, { filter: "ACTIVE" }, { columns: ["qr_string"] }]) expect(valid({ ...copies, ...change })).toBe(false);
    expect(valid({ ...createReportSection("inventory", "i"), group: "status" })).toBe(false);
    expect(valid({ ...createReportSection("users", "u"), group: "section" })).toBe(false);
  });

  it("denies the register to other roles", async () => {
    for (const role of ["library_staff", "patron"]) {
      signIn(role, "ACTIVE", { manage_inventory: true });
      await expect(buildReport(config(register))).rejects.toThrow("Forbidden");
    }
    expect([...db.from.mock.calls, ...audit.from.mock.calls].some(([table]) => table === "book_copies")).toBe(false);
  });
});

describe("Overdue report snapshot", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T04:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());
  const cutoff = "2026-11-01";
  const due = "2026-10-15T00:00:00Z";
  const profile = { role: "patron", patron_type: "student", full_name: "Example Student", student_id: "S100", department: "BSIT" };
  const section = {
    ...createReportSection("borrowing", "books"), metric: "overdue_books" as const, display: "table" as const,
    columns: ["title", "full_name", "department"], overdueAsOf: cutoff, overdueStudentsOnly: true, overdueDepartment: " bsit ",
  };
  const summary = { ...section, id: "students", metric: "overdue_students" as const };

  it("reconciles the workbook sections from the same rows and uses the Manila cutoff", async () => {
    db.setTableResponse("borrowing_records", [
      { id: "1", user_id: "student", due_date: due, returned_at: null, profiles: profile, book_copies: { books: { title: "Still out" } } },
      { id: "2", user_id: "student", due_date: due, returned_at: "2026-11-01T16:00:00Z", profiles: profile, book_copies: { books: { title: "Returned next day" } } },
      { id: "3", user_id: "student", due_date: due, returned_at: "2026-11-01T15:59:59Z", profiles: profile },
      { id: "4", user_id: "student", due_date: "2026-11-01T16:00:00Z", profiles: profile },
      { id: "5", user_id: "faculty", due_date: due, profiles: { ...profile, patron_type: "faculty" } },
      { id: "6", user_id: "other", due_date: due, profiles: { ...profile, department: "BSCS" } },
    ]);
    const report = await buildReport(config(section, summary), "excel");
    expect(report.sections[0].rows).toEqual([["Still out", "Example Student", "BSIT"], ["Returned next day", "Example Student", "BSIT"]]);
    const preview = await buildReport(config(section));
    expect(preview.sections[0].departmentOptions).toEqual(["BSCS", "BSIT"]);
    expect(report.sections[1].rows).toEqual([["S100", "Example Student", "BSIT", 2, "2026-10-15 08:00"]]);
    expect(report.sections[0].scope).toContain("End of 2026-11-01");
    expect(report.sections[0].scope).toContain("Archived records excluded");
    expect(db.getTableBuilder("borrowing_records").lt).toHaveBeenCalledWith("due_date", "2026-11-02T00:00:00+08:00");
    expect(db.from.mock.calls.filter(([table]) => table === "borrowing_records")).toHaveLength(2);
    expect(buildReportWorkbook(xlsx, report).SheetNames).toEqual(["1. Overdue books", "2. Students and totals"]);
  });

  it("uses the current time when no cutoff is selected and respects the export sample limit", async () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({
      id: String(index), user_id: "student", due_date: due, returned_at: null, profiles: profile,
    }));
    db.setTableResponse("borrowing_records", [
      ...rows, { id: "future", user_id: "student", due_date: "2026-12-01T04:01:00Z", profiles: profile },
    ]);
    const request = config({ ...section, overdueAsOf: null }, { ...summary, overdueAsOf: null });
    const preview = await buildReport(request);
    const exported = await buildReport(request, "excel");
    expect(preview.sections[0].rows).toHaveLength(8);
    expect(preview.sections[0].rowCount).toBe(10);
    const secondPage = await buildReport(request, "preview", 2);
    expect(secondPage.sections[0]).toMatchObject({ previewPage: 2, rowCount: 10 });
    expect(secondPage.sections[0].rows).toHaveLength(2);
    expect(secondPage.sections[1]).toMatchObject({ previewPage: 1, rowCount: 1 });
    expect(preview.sections[1].rows[0][3]).toBe(10);
    expect(exported.sections[0].rows).toHaveLength(10);
    expect(preview.sections[0].scope).toContain("As of now");
  });

  it("uses the overdue book search for both sections regardless of their order", async () => {
    db.setTableResponse("borrowing_records", [
      { id: "1", user_id: "student", due_date: due, profiles: profile, book_copies: { books: { title: "Practical Botany" } } },
      { id: "2", user_id: "student", due_date: due, profiles: profile, book_copies: { books: { title: "History" } } },
    ]);
    const report = await buildReport(config(summary, { ...section, search: "Botany" }), "excel");
    expect(report.sections[0].rows[0]?.[3]).toBe(1);
    expect(report.sections[1].rows).toEqual([["Practical Botany", "Example Student", "BSIT"]]);
    expect(report.sections.map(result => result.scope)).toEqual([
      expect.stringContaining("Search “Botany”"),
      expect.stringContaining("Search “Botany”"),
    ]);

    const empty = await buildReport(config({ ...section, search: "No such title" }, summary));
    expect(empty.sections.map(result => result.rowCount)).toEqual([0, 0]);
  });

  it("rejects a future or invalid cutoff and denies patrons before querying the records", async () => {
    await expect(buildReport(config({ ...section, overdueAsOf: "2199-01-01" }))).rejects.toThrow(/future/i);
    await expect(buildReport(config({ ...section, overdueAsOf: "2026-11-31" }))).rejects.toThrow(/valid/i);
    signIn("patron");
    await expect(buildReport(config(section))).rejects.toThrow("Forbidden");
    expect(db.from.mock.calls.some(([table]) => table === "borrowing_records")).toBe(false);
  });
});

describe("Report preview pages", () => {
  it("returns the requested rows, clamps the last page, and exports the full list", async () => {
    db.setTableResponse("books", Array.from({ length: 18 }, (_, index) => ({
      id: String(index), title: `Title ${String(index + 1).padStart(2, "0")}`, is_active: true,
    })));
    const input = config({ ...createReportSection("inventory", "books"), metric: "records", display: "table", columns: ["title"] });
    const page = await buildReport(input, "preview", 2);
    expect(page.sections[0]).toMatchObject({ previewPage: 2, rowCount: 18 });
    expect(page.sections[0].rows.map(row => row[0])).toEqual(["Title 09", "Title 10", "Title 11", "Title 12", "Title 13", "Title 14", "Title 15", "Title 16"]);
    expect((await buildReport(input, "preview", 99)).sections[0]).toMatchObject({
      previewPage: 3, rows: [["Title 17"], ["Title 18"]],
    });
    expect((await buildReport(input, "excel", 2)).sections[0].rows).toHaveLength(18);
    await expect(buildReport(input, "preview", 1.5)).rejects.toThrow("Choose a valid preview page.");
    signIn("patron");
    await expect(buildReport(input, "preview", 2)).rejects.toThrow("Forbidden");
  });
});
