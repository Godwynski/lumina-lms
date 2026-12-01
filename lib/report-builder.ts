import { z } from "zod";
import { toCsv } from "@/lib/csv";

const TIME_GROUPS = ["day", "week", "month", "year"] as const;

export const REPORT_DATASETS = {
  attendance: {
    label: "Attendance",
    groups: TIME_GROUPS,
    metrics: { visits: "Check-ins", visitors: "Distinct visitors", records: "Attendance records" },
    columns: { check_in_at: "Check-in", check_out_at: "Check-out", full_name: "Patron", student_id: "Patron ID", status: "Status", notes: "Notes" },
    defaults: ["check_in_at", "check_out_at", "status"],
    filters: { all: "All visits", Active: "Active", Completed: "Completed", "No Log Out": "No log-out" },
    search: "Patron name or ID",
  },
  borrowing: {
    label: "Borrowing",
    groups: TIME_GROUPS,
    metrics: { borrows: "Books borrowed", returns: "Returns", records: "Borrowing records", overdue_books: "Overdue books", overdue_students: "Borrowers and totals" },
    columns: { title: "Book title", author: "Author", borrowed_at: "Borrowed", due_date: "Due", returned_at: "Returned", status: "Status", full_name: "Borrower", student_id: "Patron ID", department: "Department", email: "Email", qr_string: "Copy QR", fine_amount: "Fine amount (PHP)", fine_resolution: "Fine resolution", fine_settled_at: "Settled", fine_remarks: "Fine remarks" },
    defaults: ["title", "borrowed_at", "due_date", "returned_at", "status"],
    filters: { all: "All borrows", ACTIVE: "Active", OVERDUE: "Overdue & receivables", RETURNED: "Returned", SETTLED: "Settled", PAID: "Fine paid", CONDONED: "Fine condoned" },
    search: "Book, borrower, or copy QR",
  },
  inventory: {
    label: "Books & Inventory",
    groups: ["category", "location", "section"],
    metrics: { titles: "Catalog titles", copies: "Total copies", available: "Available copies", records: "Book list" },
    columns: { title: "Title", author: "Author", isbn: "ISBN", category: "Category", location: "Location", section: "Section", dewey_decimal: "Call number", author_number: "Author number", edition: "Edition", publisher: "Publisher", published_year: "Publication year", copyright_text: "Copyright", total_copies: "Total copies", available_copies: "Available copies", status: "Catalog status" },
    defaults: ["title", "author", "category", "total_copies", "available_copies"],
    filters: { ACTIVE: "Active titles", ARCHIVED: "Archived titles", all: "All titles" },
    search: "Title, author, ISBN, publisher, call number, category, or location",
  },
  copies: {
    label: "Copies",
    groups: ["section", "location", "status"],
    metrics: { copies: "Number of copies", records: "Accession register" },
    columns: { accession_number: "Accession number", title: "Title", author: "Author", edition: "Edition", publisher: "Publisher", copyright: "Copyright", isbn: "ISBN", section: "Section", location: "Location", call_number: "Call number", author_number: "Author number", acquisition_method: "Acquired by", acquired_on: "Date acquired", status: "Copy status" },
    defaults: ["accession_number", "title", "author", "call_number", "section", "location", "status"],
    filters: { all: "All copies", AVAILABLE: "Available", BORROWED: "Borrowed", RESERVED: "Reserved", MAINTENANCE: "Maintenance", LOST: "Lost", SOLD: "Sold", DONATED_OUT: "Donated out" },
    search: "Accession number, title, author, call number, section, or location",
  },
  users: {
    label: "Users",
    groups: TIME_GROUPS,
    metrics: { registrations: "New registrations", records: "User list" },
    columns: { created_at: "Registered", full_name: "Name", email: "Email", student_id: "Patron ID", role: "Role", status: "Account status", department: "Department", patron_type: "Patron type" },
    defaults: ["created_at", "role", "status", "department"],
    filters: { all: "All accounts", ACTIVE: "Active", PENDING: "Pending", INACTIVE: "Inactive", SUSPENDED: "Suspended", ARCHIVED: "Archived" },
    search: "Name, email, ID, or department",
  },
} as const;

export const REPORT_GROUPS = {
  day: "Day", week: "Week", month: "Month", year: "Year", category: "Category", location: "Location", section: "Section", status: "Copy status",
} as const;
export const REPORT_SECTION_LIMIT = 8;
export const REPORT_PREVIEW_ROWS = 8;
export const OVERDUE_BOOK_COLUMNS = ["title", "author", "full_name", "student_id", "department", "qr_string", "borrowed_at", "due_date"] as const;

const datasets = z.enum(["attendance", "borrowing", "inventory", "copies", "users"]);
// Templates saved before the rename still say "loans".
const metrics = z.preprocess((value) => value === "loans" ? "borrows" : value,
  z.enum(["visits", "visitors", "borrows", "returns", "titles", "copies", "available", "registrations", "records", "overdue_books", "overdue_students"]));
const groups = z.enum(["day", "week", "month", "year", "category", "location", "section", "status"]);
const display = z.enum(["line", "bar", "table"]);
const dateFields = z.object({ from: z.iso.date(), to: z.iso.date() });
export function reportRangeError(range: { from: string; to: string }) {
  if (!range.from || !range.to) return "Enter both a start and an end date.";
  if (!dateFields.safeParse(range).success || range.from < "1900-01-01" || range.to > "2199-12-31") {
    return "Enter dates between 1900 and 2199.";
  }
  if (range.from > range.to) return "Start date must be on or before end date.";
  if (Date.parse(range.to) - Date.parse(range.from) > 1827 * 86_400_000) return "Choose a date range of up to five years.";
}
const dates = dateFields.refine(range => !reportRangeError(range));
const sectionSchema = z.object({
  id: z.string().min(1).max(50),
  name: z.string().trim().max(80).optional(),
  dataset: datasets,
  metric: metrics,
  group: groups,
  display,
  columns: z.array(z.string()).min(1).max(16),
  filter: z.string().max(20),
  search: z.string().max(120),
  dates: dates.nullable(),
  overdueAsOf: z.iso.date().refine(day => day >= "1900-01-01" && day <= "2199-12-31").nullish(),
  overdueDepartment: z.string().trim().max(120).optional(),
  overdueStudentsOnly: z.boolean().optional(),
});

export const reportConfigSchema = z.object({
  ...dates.shape,
  title: z.string().trim().min(1).max(100),
  sections: z.array(sectionSchema).min(1).max(REPORT_SECTION_LIMIT),
}).refine(report => dates.safeParse(report).success
  && new Set(report.sections.map(({ id }) => id)).size === report.sections.length
  && report.sections.every(section => {
    const dataset = REPORT_DATASETS[section.dataset];
    const isSnapshot = isStockDataset(section.dataset);
    return Object.hasOwn(dataset.metrics, section.metric)
      && Object.hasOwn(dataset.filters, section.filter)
      && section.columns.every(column => Object.hasOwn(dataset.columns, column))
      && new Set(section.columns).size === section.columns.length
      && (dataset.groups as readonly string[]).includes(section.group)
      && (!isSnapshot || (!section.dates && section.display !== "line"))
      && (!(section.metric === "records" || isOverdueReport(section)) || section.display === "table")
      && (!isOverdueReport(section) || section.filter === "all")
      && (section.metric !== "overdue_books" || section.columns.every(column => OVERDUE_BOOK_COLUMNS.some(key => key === column)));
  }), "Choose a valid date range of up to five years, with valid sections and columns.");

export type ReportDataset = z.infer<typeof datasets>;
export type ReportSection = z.infer<typeof sectionSchema>;
export type ReportConfig = z.infer<typeof reportConfigSchema>;

/** Stock datasets show what is held now, so they have no dates and no line charts. */
export function isStockDataset(dataset: ReportDataset) {
  return REPORT_DATASETS[dataset].groups !== TIME_GROUPS;
}

export function isOverdueReport(section: ReportSection) {
  return section.metric === "overdue_books" || section.metric === "overdue_students";
}

export function getOverdueScope(sections: ReportSection[]) {
  const section = sections.find(item => item.metric === "overdue_books") ?? sections.find(isOverdueReport);
  if (!section) return;
  const { overdueAsOf, overdueDepartment, overdueStudentsOnly, search } = section;
  return { overdueAsOf, overdueDepartment, overdueStudentsOnly, search };
}

export function withSharedOverdueScope(sections: ReportSection[]) {
  const scope = getOverdueScope(sections);
  return scope ? sections.map(section => isOverdueReport(section) ? { ...section, ...scope } : section) : sections;
}
export type ReportOutput = "pdf" | "excel" | "csv";
export type ReportCell = string | number | null;
export type ReportResultSection = {
  id: string;
  title: string;
  scope: string;
  display: ReportSection["display"];
  headers: string[];
  rows: ReportCell[][];
  rowCount: number;
  previewPage?: number;
  departmentOptions?: string[];
};
export type ReportResult = { title: string; sections: ReportResultSection[] };

export function createReportSection(dataset: ReportDataset, id: string): ReportSection {
  const definition = REPORT_DATASETS[dataset];
  return {
    id, dataset, metric: Object.keys(definition.metrics)[0] as ReportSection["metric"],
    group: isStockDataset(dataset) ? definition.groups[0] : "month",
    display: isStockDataset(dataset) ? "bar" : "line",
    filter: Object.keys(definition.filters)[0],
    columns: [...definition.defaults], dates: null, search: "",
  };
}

export function reportCsv(section: ReportResultSection): string {
  return toCsv(section.headers, section.rows);
}
