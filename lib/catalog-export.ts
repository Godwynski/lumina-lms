export const AVAILABLE_BOOK_COLUMNS = [
  { id: "title", label: "Title" },
  { id: "author", label: "Author" },
  { id: "isbn", label: "ISBN" },
  { id: "dewey_decimal", label: "Call Number" },
  { id: "author_number", label: "Author Number" },
  { id: "edition", label: "Edition" },
  { id: "publisher", label: "Publisher" },
  { id: "category", label: "Category" },
  { id: "published_year", label: "Published Year" },
  { id: "copyright_text", label: "Copyright" },
  { id: "location", label: "Location" },
  { id: "section", label: "Section" },
  { id: "tags", label: "Tags" },
  { id: "status", label: "Status" },
  { id: "total_copies", label: "Total Copies" },
  { id: "available_copies", label: "Available Copies" },
  { id: "description", label: "Description" },
  { id: "cover_url", label: "Cover URL" },
] as const;

export interface ExportBook {
  id: string;
  title: string;
  author: string;
  isbn: string | null;
  dewey_decimal: string | null;
  description: string | null;
  published_year: number | null;
  cover_url: string | null;
  tags: string[] | null;
  location: string | null;
  section: string | null;
  edition?: string | null;
  publisher?: string | null;
  author_number?: string | null;
  copyright_text?: string | null;
  is_active: boolean;
  created_at: string;
  total_copies?: number | null;
  available_copies?: number | null;
  categories: { name: string } | Array<{ name: string }> | null;
}

export type ExportRow = Record<string, string | number>;

const categoryName = ({ categories }: ExportBook) =>
  (Array.isArray(categories) ? categories.map((category) => category?.name).filter(Boolean).join(", ") : categories?.name) || "Uncategorized";

/** Rows with the chosen columns, under their headings. */
export function exportRows(books: ExportBook[], columns: string[]): ExportRow[] {
  return books.map((book) => Object.fromEntries(
    AVAILABLE_BOOK_COLUMNS.filter(({ id }) => columns.includes(id)).map(({ id, label }): [string, string | number] => {
      if (id === "category") return [label, categoryName(book)];
      if (id === "status") return [label, book.is_active ? "Active" : "Archived"];
      if (id === "tags") return [label, (book.tags ?? []).join(", ")];
      if (id === "total_copies" || id === "available_copies") return [label, book[id] ?? 0];
      return [label, book[id] || ""];
    }),
  ));
}

/** The same choice under field names, with real lists and numbers. */
export function exportJson(books: ExportBook[], columns: string[]) {
  return books.map((book) => Object.fromEntries(
    AVAILABLE_BOOK_COLUMNS.filter(({ id }) => columns.includes(id)).map(({ id }): [string, unknown] => {
      if (id === "category") return [id, categoryName(book)];
      if (id === "status") return [id, book.is_active ? "Active" : "Archived"];
      if (id === "tags") return [id, book.tags ?? []];
      if (id === "published_year") return [id, book.published_year ?? null];
      if (id === "total_copies" || id === "available_copies") return [id, book[id] ?? 0];
      return [id, book[id] || ""];
    }),
  ));
}

export async function saveRowsAsExcel(rows: ExportRow[]) {
  const XLSX = await import("xlsx");
  const sheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Lumina Catalog");
  sheet["!cols"] = Object.keys(rows[0] ?? {}).map((heading) => ({
    wch: Math.min(50, 2 + rows.reduce((width, row) => Math.max(width, String(row[heading] ?? "").length), heading.length)),
  }));
  XLSX.writeFile(workbook, "lumina_catalog_export.xlsx");
}
