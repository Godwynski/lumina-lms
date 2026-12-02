import type * as XLSXTypes from "xlsx";
import { copyAcquisitionSchema, hasCopyAcquisition, type CopyAcquisition } from "@/lib/copy-acquisition";
import { isIsbnShaped, isValidIsbn } from "@/lib/isbn";

export const MAX_IMPORT_ROWS = 500;
export const MAX_COPIES_PER_ROW = 50;

export interface ParsedBook {
  title: string;
  author: string;
  isbn: string;
  category: string;
  published_year: string;
  description: string;
  stock: number;
  location: string;
  section: string;
  dewey_decimal: string;
  tags: string;
  edition: string;
  publisher: string;
  author_number: string;
  cover_url: string;
  rowNumber: number;
  acquisition?: CopyAcquisition;
  acquisitionError?: string;
  /** Why this row cannot be imported. */
  problems?: string[];
  /** What was changed or left blank so the row can still be imported. */
  warnings?: string[];
}

export interface ImportColumnDef {
  field: keyof ParsedBook | "acquisition_method" | "acquisition_date" | "price_per_copy";
  header: string;
  aliases: readonly string[];
  sample: string | number;
}

/**
 * Single source of truth for accepted catalog import columns, header aliases,
 * and template sample values so the downloadable template always matches the parser.
 */
const ACQUISITION_COLUMNS = [
  { field: "acquisition_method", header: "Acquisition method", aliases: ["acquisition_method"], sample: "Bought" },
  { field: "acquisition_date", header: "Acquisition date", aliases: ["acquisition_date", "acquired_on"], sample: "2024-01-15" },
  { field: "price_per_copy", header: "Price per copy", aliases: ["price_per_copy", "purchase_price"], sample: "350.50" },
] as const satisfies readonly ImportColumnDef[];

export const IMPORT_COLUMNS: readonly ImportColumnDef[] = [
  { field: "title", header: "Title", aliases: ["title", "book_title", "name"], sample: "Clean Code" },
  { field: "author", header: "Author", aliases: ["author", "writer", "authors"], sample: "Robert C. Martin" },
  { field: "isbn", header: "ISBN", aliases: ["isbn", "isbn_number", "code"], sample: "9780132350884" },
  { field: "category", header: "Category", aliases: ["category", "category_name", "genre"], sample: "Computer Science" },
  { field: "published_year", header: "Published Year", aliases: ["published_year", "year", "pub_year"], sample: "2008" },
  {
    field: "description",
    header: "Description",
    aliases: ["description", "desc", "summary"],
    sample: "A handbook of agile software craftsmanship.",
  },
  { field: "stock", header: "Copies", aliases: ["stock", "copies", "quantity", "copies_count"], sample: 3 },
  { field: "location", header: "Location", aliases: ["location", "shelving", "shelf"], sample: "Main Hall" },
  { field: "section", header: "Section", aliases: ["section"], sample: "CS-A" },
  { field: "dewey_decimal", header: "Dewey Decimal", aliases: ["dewey", "dewey_decimal", "call_number"], sample: "005.1" },
  { field: "tags", header: "Tags", aliases: ["tags", "subjects", "keywords"], sample: "software, craftsmanship" },
  { field: "edition", header: "Edition", aliases: ["edition", "edition_volume", "edition_or_volume"], sample: "1st" },
  { field: "publisher", header: "Publisher", aliases: ["publisher"], sample: "Prentice Hall" },
  { field: "author_number", header: "Author Number", aliases: ["author_number", "author_no"], sample: "M37c" },
  { field: "cover_url", header: "Cover URL", aliases: ["cover_url", "cover", "image_url"], sample: "" },
  ...ACQUISITION_COLUMNS,
] as const;

export function normalizeImportKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9]/g, "_");
}

const ALIASES = new Set<string>(IMPORT_COLUMNS.flatMap((column) => column.aliases));

/** Headings that hold values but are not imported. */
export function unusedImportColumns(rows: Record<string, unknown>[]): string[] {
  const unused = new Set<string>();
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      if (key !== "__rowNum__" && !ALIASES.has(normalizeImportKey(key)) && String(value ?? "").trim()) unused.add(key.startsWith("__EMPTY") ? "a column with no heading" : key);
    }
  }
  return [...unused];
}

/** Four digits from 1000 up to next year, as the catalog stores it. */
export function importYear(value: unknown): number | null {
  const text = String(value ?? "").trim();
  return /^\d{4}$/.test(text) && Number(text) >= 1000 && Number(text) <= new Date().getFullYear() + 1 ? Number(text) : null;
}

function readCopies(raw: unknown, warnings: string[]): number {
  if (raw === undefined) return 1;
  const copies = Math.floor(Number(raw));
  if (Number.isNaN(copies)) {
    warnings.push(`Copies "${raw}" is not a number; 1 copy will be added`);
    return 1;
  }
  if (copies > MAX_COPIES_PER_ROW) warnings.push(`Copies is ${raw}; the limit is ${MAX_COPIES_PER_ROW} per row`);
  else if (copies < 0) warnings.push("Copies is below zero; the title will have no copies");
  else if (copies !== Number(raw)) warnings.push(`Copies "${raw}" is not a whole number; ${copies} will be added`);
  return Math.min(MAX_COPIES_PER_ROW, Math.max(0, copies));
}

/** Blanks what cannot be stored. A wrong check digit is kept, because some books are printed with one. */
function checkIsbn(isbn: string, warnings: string[]): string {
  const value = isbn.trim();
  if (!value || isValidIsbn(value)) return value;
  if (isIsbnShaped(value)) {
    warnings.push(`ISBN "${value}" does not pass its check digit; check it for a typo`);
    return value;
  }
  warnings.push(`ISBN "${value}" is not 10 or 13 digits; it will be left blank${/e\+/i.test(value) ? " (format the column as text in Excel)" : ""}`);
  return "";
}

function pickAliasValue(cleanRow: Record<string, unknown>, aliases: readonly string[]): unknown {
  for (const alias of aliases) {
    if (cleanRow[alias] !== undefined && cleanRow[alias] !== "") {
      return cleanRow[alias];
    }
  }
  return undefined;
}

export function parseImportRows(jsonArray: Record<string, unknown>[]): ParsedBook[] {
  return jsonArray.map((row, index) => {
    const cleanRow: Record<string, unknown> = {};
    Object.keys(row).forEach((key) => {
      cleanRow[normalizeImportKey(key)] = row[key];
    });

    const parsed: Record<string, string | number> = {};
    const problems: string[] = [];
    const warnings: string[] = [];
    for (const col of IMPORT_COLUMNS) {
      const raw = pickAliasValue(cleanRow, col.aliases);
      if (col.field === "stock") {
        parsed.stock = readCopies(raw, warnings);
      } else if (col.field === "tags") {
        parsed.tags = Array.isArray(raw) ? raw.join(", ") : String(raw ?? "");
      } else if (col.field === "acquisition_date" && raw instanceof Date) {
        parsed.acquisition_date = Number.isNaN(raw.getTime()) ? "Invalid date" : raw.toISOString().split("T")[0];
      } else {
        parsed[col.field] = String(raw ?? "");
      }
    }

    if (!String(parsed.title).trim()) problems.push("No title");
    if (!String(parsed.author).trim()) problems.push("No author");
    parsed.isbn = checkIsbn(String(parsed.isbn), warnings);
    const year = String(parsed.published_year).trim();
    if (year && importYear(year) === null) {
      warnings.push(`Published year "${year}" is not a year; it will be left blank`);
      parsed.published_year = "";
    }
    if (parsed.cover_url && !/^https:\/\//i.test(String(parsed.cover_url).trim())) {
      warnings.push("Cover URL does not start with https://; it will be left blank");
      parsed.cover_url = "";
    }

    const { acquisition_method, acquisition_date, price_per_copy, ...book } = parsed;
    const rowNumber = typeof row.__rowNum__ === "number" ? row.__rowNum__ + 1 : index + 1;
    const method = String(acquisition_method ?? "").trim().toUpperCase();
    const acquisition = copyAcquisitionSchema.safeParse({
      method: method === "BOUGHT" ? "PURCHASED" : method || null,
      acquiredOn: String(acquisition_date ?? "").trim() || null,
      purchasePrice: String(price_per_copy ?? "").trim() || null,
    });
    const normalized = { ...book, rowNumber } as ParsedBook;
    if (!acquisition.success) {
      normalized.acquisitionError = acquisition.error.issues[0].message;
      problems.push(normalized.acquisitionError);
    }
    else if (hasCopyAcquisition(acquisition.data)) normalized.acquisition = acquisition.data;
    if (problems.length) normalized.problems = problems;
    if (warnings.length) normalized.warnings = warnings;
    return normalized;
  });
}

export function readImportSheet(XLSX: typeof XLSXTypes, sheet: XLSXTypes.WorkSheet): { books: ParsedBook[]; unused: string[] } {
  const formatted = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: false, defval: "" });
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: true, defval: "", UTC: true });
  const rawByRow = new Map(raw.map(row => [row.__rowNum__, row]));
  const acquisitionKeys = new Set<string>(ACQUISITION_COLUMNS.flatMap(column => column.aliases));
  for (const row of formatted) {
    // Formatted stock/ISBN fields retain their spreadsheet representation. Use the
    // date and price cells' underlying values so display formatting cannot round them.
    for (const [key, value] of Object.entries(rawByRow.get(row.__rowNum__) ?? {})) {
      if (acquisitionKeys.has(normalizeImportKey(key))) row[key] = value;
    }
  }
  return { books: parseImportRows(formatted), unused: unusedImportColumns(formatted) };
}

export function parseImportSheet(XLSX: typeof XLSXTypes, sheet: XLSXTypes.WorkSheet): ParsedBook[] {
  return readImportSheet(XLSX, sheet).books;
}

export function filterValidImportBooks(rows: ParsedBook[]): ParsedBook[] {
  return rows.filter((b) => !b.problems?.length);
}

export function getImportTemplateHeaders(): string[] {
  return IMPORT_COLUMNS.map((col) => col.header);
}

export function getImportTemplateSampleRow(): Record<string, string | number> {
  return Object.fromEntries(IMPORT_COLUMNS.map((col) => [col.header, col.sample]));
}

export function buildImportTemplateWorkbook(XLSX: typeof XLSXTypes): XLSXTypes.WorkBook {
  const headers = getImportTemplateHeaders();
  const sampleRow = getImportTemplateSampleRow();
  const worksheet = XLSX.utils.json_to_sheet([sampleRow], { header: headers });
  worksheet["!cols"] = headers.map((header) => {
    const valLen = String(sampleRow[header] ?? "").length;
    return { wch: Math.min(Math.max(header.length, valLen) + 4, 48) };
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Import Template");
  return workbook;
}
