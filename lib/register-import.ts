import type * as XLSXTypes from "xlsx";
import { z } from "zod";
import { accessionNumberSchema, newAccessionNumberSchema } from "@/lib/validations/catalog";

/** The library's own inventory list: one row per copy, identified by its accession number. */
const FIELDS = [
  { field: "accession", header: "Accession No.", aliases: ["accessionno", "accesionno", "accessionnumber", "accessionnum", "accno", "accession"], max: 20 },
  { field: "title", header: "Book Title", aliases: ["booktitle", "title"], max: 500 },
  { field: "edition", header: "Edition", aliases: ["edition", "editionvolume", "editionorvolume", "volume"], max: 120 },
  { field: "author", header: "Author", aliases: ["author", "authors"], max: 255 },
  { field: "publisher", header: "Publisher", aliases: ["publisher"], max: 255 },
  { field: "section", header: "Class.", aliases: ["class", "classification", "section"], max: 80 },
  { field: "call_number", header: "Call No.", aliases: ["callno", "callnumber", "deweydecimal"], max: 40 },
  { field: "author_number", header: "Author No.", aliases: ["authorno", "authornumber"], max: 40 },
  { field: "copyright", header: "Copyright", aliases: ["copyright", "copyrightyear", "year"], max: 40 },
  { field: "location", header: "Shelf No.", aliases: ["shelfno", "shelfnumber", "shelf", "shelflocation", "location"], max: 80 },
] as const;

type Field = (typeof FIELDS)[number]["field"];
type Cells = Record<Field, string>;

const COPY_FIELDS = ["section", "location", "call_number", "author_number"] as const;
const HEADER_SCAN_ROWS = 15;
export const REGISTER_BATCH_COPIES = 400;
const MAX_REGISTER_BATCH_COPIES = 1000;

const text = (max: number) => z.string().trim().max(max).nullable();
const registerBookSchema = z.object({
  title: z.string().trim().min(1).max(500),
  author: z.string().trim().min(1).max(255),
  edition: text(120),
  publisher: text(255),
  author_number: text(40),
  copyright_text: text(40),
  published_year: z.number().int().min(1000).max(9999).nullable(),
  section: text(80),
  location: text(80),
  dewey_decimal: text(40),
  // Same limit as the category API, so a category made by the import can be edited.
  category: text(100),
});
const registerCopySchema = z.object({
  accession_number: newAccessionNumberSchema,
  section: text(80),
  location: text(80),
  call_number: text(40),
  author_number: text(40),
});
export const registerBatchSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  batch: z.number().int().min(1),
  batches: z.number().int().min(1),
  titles: z.array(z.object({ book: registerBookSchema, copies: z.array(registerCopySchema).min(1) })).min(1),
}).refine(({ titles }) => titles.reduce((sum, title) => sum + title.copies.length, 0) <= MAX_REGISTER_BATCH_COPIES, "Too many copies in one batch.");

export type RegisterBook = z.infer<typeof registerBookSchema>;
export type RegisterCopy = z.infer<typeof registerCopySchema> & { row: RegisterRow; flags: string[] };
export interface RegisterTitle { book: RegisterBook; copies: RegisterCopy[] }
export interface RegisterRow { sheet: string; rowNumber: number; cells: Cells }
export interface ReviewRow { row: RegisterRow; reasons: string[] }
export interface RegisterParse {
  sheets: { name: string; rows: number }[];
  skippedSheets: string[];
  totalRows: number;
  titles: RegisterTitle[];
  /** Rows that cannot be saved at all. */
  blocked: ReviewRow[];
}

const clean = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim();
const headerKey = (value: unknown) => clean(value).toLowerCase().replace(/[^a-z0-9]/g, "");
/** Same words, whatever the spacing, case or punctuation. "C", "C++" and "C#" stay different. */
const looseKey = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, "") || value.toLowerCase();

/** "2nd ed." and "2nd Edition" are the same edition. */
export function editionKey(edition?: string | null): string {
  return looseKey((edition ?? "").toLowerCase()
    .replace(/\beditions?\b|\bed\b/g, "").replace(/\bvolume\b/g, "vol").replace(/\brevised\b/g, "rev"));
}

export function registerTitleKey(book: { title: string; author: string; edition?: string | null; copyright_text?: string | null; published_year?: number | null }): string {
  return [book.title, book.author, editionKey(book.edition), book.copyright_text || String(book.published_year ?? "")].map(looseKey).join("|");
}

/** What one copy keeps for itself: only the values that differ from its title. */
export function copyOverrides(
  book: { section?: string | null; location?: string | null; dewey_decimal?: string | null; author_number?: string | null },
  copy: { section: string | null; location: string | null; call_number: string | null; author_number: string | null },
) {
  const usual = { section: book.section, location: book.location, call_number: book.dewey_decimal, author_number: book.author_number };
  return Object.fromEntries(COPY_FIELDS.flatMap((field) =>
    copy[field] && copy[field] !== (usual[field] ?? null) ? [[field, copy[field]]] : [])) as Partial<Record<(typeof COPY_FIELDS)[number], string>>;
}

const CLASS_NAMES = new Map(Object.entries({
  ref: "Reference", fil: "Filipiniana", fic: "Fiction", nonfil: "Non-Filipiniana", per: "Periodical", thesis: "Thesis",
  termpaper: "Term Paper", shsfil: "SHS Filipiniana", shsref: "SHS Reference", shsfic: "SHS Fiction", shsnonfil: "SHS Non-Filipiniana",
  // Meaning not confirmed by the library, so these keep the register's own code.
  for: "For", tr: "TR", trfil: "TR-Fil", trnonfil: "TR-Non-Fil",
}));
for (const name of [...CLASS_NAMES.values()]) CLASS_NAMES.set(headerKey(name), name);

/** Category for reports, from the call number range (Dewey classes) or a fiction class. */
export function registerCategory(callNumber: string, section: string): string | null {
  if (/^(shs )?fiction/i.test(section) || /^f(ic)?\b/i.test(callNumber)) return "Literature & Fiction";
  if (!/^\d{3}(\.|$)/.test(callNumber)) return null;
  const value = Number(callNumber.slice(0, 3));
  const ranges: [number, number, string][] = [
    [4, 6, "Computer Science"], [0, 99, "General Works"], [100, 199, "Philosophy & Ethics"], [200, 299, "Religion"],
    [320, 329, "Law & Politics"], [340, 349, "Law & Politics"], [330, 339, "Business & Economics"], [380, 389, "Business & Economics"],
    [370, 379, "Education"], [300, 399, "Social Sciences"], [400, 499, "Language"], [510, 519, "Mathematics"],
    [500, 599, "Science & Technology"], [610, 619, "Health & Medicine"], [650, 659, "Business & Economics"],
    [600, 699, "Science & Technology"], [700, 799, "Art & Design"], [800, 899, "Literature & Fiction"], [900, 999, "History & Biography"],
  ];
  return ranges.find(([from, to]) => value >= from && value <= to)?.[2] ?? null;
}

function parseCopyright(value: string): Pick<RegisterBook, "copyright_text" | "published_year"> & { odd: boolean } {
  const bare = value.replace(/^(?:©|c(?:opyright)?\.?)\s*(?=\d)/i, "");
  const latest = new Date().getFullYear() + 1;
  const yearOf = (digits: string | undefined) => {
    const year = Number(digits);
    return year >= 1000 && year <= latest ? year : null;
  };
  if (!bare) return { copyright_text: null, published_year: null, odd: false };
  if (/^\d{4}$/.test(bare) && yearOf(bare)) return { copyright_text: null, published_year: yearOf(bare), odd: false };
  const range = /^(\d{4})\s*[-–/]\s*\d{2,4}$/.exec(bare);
  if (range && yearOf(range[1])) return { copyright_text: bare, published_year: yearOf(range[1]), odd: false };
  return { copyright_text: bare, published_year: null, odd: !/^n\.?\s?d\.?$/i.test(bare) };
}

// A Dewey number may carry prime marks, as in 005.13'3.
const CALL_NUMBER = /^(\d{1,3})(\.\d+(?:['’]\d+)*)?$/;

function padCallNumber(value: string): string {
  const match = CALL_NUMBER.exec(value);
  return match ? match[1].padStart(3, "0") + (match[2] ?? "") : value;
}

function cellText(cell: XLSXTypes.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return "";
  // The value, not its display: a "4.2" display of 4.22 would lose a digit.
  if (cell.t === "n") return clean(Number(Number(cell.v).toFixed(8)));
  return clean(cell.t === "d" ? cell.w : cell.v);
}

function registerField(header: string) {
  const key = headerKey(header);
  return FIELDS.find(({ aliases }) => (aliases as readonly string[]).includes(key))?.field;
}

function readSheet(XLSX: typeof XLSXTypes, name: string, sheet: XLSXTypes.WorkSheet): RegisterRow[] | null {
  if (!sheet["!ref"]) return null;
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const columns = new Map<Field, number>();
  let headerRow = -1;
  for (let r = range.s.r; r <= range.e.r && r < range.s.r + HEADER_SCAN_ROWS && headerRow < 0; r++) {
    columns.clear();
    for (let c = range.s.c; c <= range.e.c; c++) {
      const field = registerField(cellText(sheet[XLSX.utils.encode_cell({ r, c })]));
      if (field && !columns.has(field)) columns.set(field, c);
    }
    if (columns.has("accession") && columns.has("title")) headerRow = r;
  }
  if (headerRow < 0) return null;

  const rows: RegisterRow[] = [];
  for (let r = headerRow + 1; r <= range.e.r; r++) {
    const cells = Object.fromEntries(FIELDS.map(({ field }) => [field, columns.has(field)
      ? cellText(sheet[XLSX.utils.encode_cell({ r, c: columns.get(field)! })]) : ""])) as Cells;
    const repeatedHeader = headerKey(cells.title) === "booktitle";
    if (Object.values(cells).some(Boolean) && !repeatedHeader) rows.push({ sheet: name, rowNumber: r + 1, cells });
  }
  return rows;
}

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].reduce((best, entry) => entry[1] > best[1] ? entry : best, ["", 0] as [string, number])[0];
}

function blockedReasons({ cells }: RegisterRow, repeats: Map<string, number>): string[] {
  const reasons: string[] = [];
  if (!cells.accession) reasons.push("No accession number");
  else if (!accessionNumberSchema.safeParse(cells.accession).success) reasons.push("Accession number has characters that are not allowed");
  else if (!newAccessionNumberSchema.safeParse(cells.accession).success) reasons.push("Accession number starts with ACC-, which is given automatically");
  if ((repeats.get(cells.accession.toUpperCase()) ?? 0) > 1 && cells.accession) reasons.push("Accession number is repeated in this file");
  if (!cells.title) reasons.push("No title");
  else if (/^found\.?$/i.test(cells.title)) reasons.push('Title is only "Found"');
  for (const { field, header, max } of FIELDS) {
    if (field !== "accession" && cells[field].length > max) reasons.push(`${header} is longer than ${max} characters`);
  }
  return reasons;
}

function rowFlags(cells: Cells, section: string, callNumber: string, oddYear: boolean): string[] {
  const flags: string[] = [];
  if (!cells.author) flags.push("No author");
  if (oddYear) flags.push(`Odd copyright year: ${cells.copyright}`);
  const shelvedByNumber = !/fiction|thesis|term paper|periodical/i.test(section) || /non-fil/i.test(section);
  if (callNumber && shelvedByNumber && !CALL_NUMBER.test(callNumber)) flags.push(`Odd call number: ${cells.call_number}`);
  if (cells.section && !CLASS_NAMES.has(headerKey(cells.section))) flags.push(`Unknown class: ${cells.section}`);
  const editionIsName = /^\p{Lu}[\p{L}'-]+,\s*\p{Lu}/u.test(cells.edition) && !/\d/.test(cells.edition);
  if (editionIsName || /^\d{4}$/.test(cells.edition) || /^\d/.test(cells.section) || /^\d{3}(\.\d+)?$/.test(cells.author_number)) {
    flags.push("Columns may be shifted");
  }
  return flags;
}

/** Null when no sheet has an accession number column: the file is an ordinary title list. */
export function parseRegisterWorkbook(XLSX: typeof XLSXTypes, workbook: XLSXTypes.WorkBook): RegisterParse | null {
  const sheets: RegisterParse["sheets"] = [];
  const skippedSheets: string[] = [];
  const rows: RegisterRow[] = [];
  for (const name of workbook.SheetNames) {
    const found = readSheet(XLSX, name, workbook.Sheets[name]);
    if (!found) skippedSheets.push(name);
    else {
      sheets.push({ name, rows: found.length });
      rows.push(...found);
    }
  }
  if (!sheets.length) return null;

  return reviewRegisterRows(rows, sheets, skippedSheets);
}

export function parseRegisterJson(records: Record<string, unknown>[]): RegisterParse | null {
  const fields = new Map<string, Field>();
  for (const record of records) {
    for (const header of Object.keys(record)) {
      const field = registerField(header);
      if (field) fields.set(header, field);
    }
  }
  const recognized = new Set(fields.values());
  if (!recognized.has("accession") || !recognized.has("title")) return null;

  const sheet = "JSON register";
  const rows = records.map((record, index): RegisterRow => {
    const cells = Object.fromEntries(FIELDS.map(({ field }) => [field, ""])) as Cells;
    for (const [header, value] of Object.entries(record)) {
      const field = fields.get(header);
      if (field && !cells[field] && (typeof value === "string" || typeof value === "number")) {
        cells[field] = clean(value);
      }
    }
    return { sheet, rowNumber: index + 1, cells };
  });
  return reviewRegisterRows(rows, [{ name: sheet, rows: rows.length }], []);
}

function reviewRegisterRows(rows: RegisterRow[], sheets: RegisterParse["sheets"], skippedSheets: string[]): RegisterParse {
  const repeats = new Map<string, number>();
  for (const { cells } of rows) {
    const key = cells.accession.toUpperCase();
    repeats.set(key, (repeats.get(key) ?? 0) + 1);
  }

  const blocked: ReviewRow[] = [];
  const groups = new Map<string, { row: RegisterRow; copy: RegisterCopy; copyright: ReturnType<typeof parseCopyright> }[]>();
  for (const row of rows) {
    const reasons = blockedReasons(row, repeats);
    if (reasons.length) {
      blocked.push({ row, reasons });
      continue;
    }
    const { cells } = row;
    const copyright = parseCopyright(cells.copyright);
    const section = CLASS_NAMES.get(headerKey(cells.section)) ?? cells.section;
    const call_number = padCallNumber(cells.call_number);
    const copy: RegisterCopy = {
      accession_number: cells.accession,
      section: section || null,
      location: cells.location.toUpperCase() || null,
      call_number: call_number || null,
      author_number: cells.author_number || null,
      row,
      flags: rowFlags(cells, section, call_number, copyright.odd),
    };
    const key = registerTitleKey({ title: cells.title, author: cells.author || "No author", edition: cells.edition, ...copyright });
    const entries = groups.get(key);
    if (entries) entries.push({ row, copy, copyright });
    else groups.set(key, [{ row, copy, copyright }]);
  }

  const titles = [...groups.values()].map((entries): RegisterTitle => {
    const cell = (field: Field) => mostCommon(entries.map(({ row }) => row.cells[field]));
    const usual = (field: (typeof COPY_FIELDS)[number]) => mostCommon(entries.map(({ copy }) => copy[field] ?? ""));
    const book: RegisterBook = {
      title: cell("title"),
      author: cell("author") || "No author",
      edition: cell("edition") || null,
      publisher: cell("publisher") || null,
      author_number: usual("author_number") || null,
      copyright_text: entries[0].copyright.copyright_text,
      published_year: entries[0].copyright.published_year,
      section: usual("section") || null,
      location: usual("location") || null,
      dewey_decimal: usual("call_number") || null,
      category: registerCategory(usual("call_number"), usual("section")),
    };
    const labels = { section: "Class", location: "Shelf", call_number: "Call number", author_number: "Author number" };
    for (const { row, copy } of entries) {
      for (const field of COPY_FIELDS) if (!copy[field] && usual(field)) copy.flags.push(`${labels[field]} is blank; the title's value is used`);
      if (row.cells.publisher && book.publisher && looseKey(row.cells.publisher) !== looseKey(book.publisher)) {
        copy.flags.push(`Publisher is spelled differently; "${book.publisher}" is used`);
      }
    }
    return { book, copies: entries.map(({ copy }) => copy) };
  });
  return { sheets, skippedSheets, totalRows: rows.length, titles, blocked };
}

export interface SavedCopy { accession_number: string; titleKey: string; title: string }

/** Takes out copies already saved, and blocks numbers that belong to a different title. */
export function compareWithSaved(parse: RegisterParse, saved: SavedCopy[]) {
  const byNumber = new Map(saved.map((copy) => [copy.accession_number.toUpperCase(), copy]));
  const blocked = [...parse.blocked];
  let alreadySaved = 0;
  const titles = parse.titles.flatMap(({ book, copies }) => {
    const remaining = copies.filter((copy) => {
      const match = byNumber.get(copy.accession_number.toUpperCase());
      if (!match) return true;
      if (match.titleKey === registerTitleKey(book) || looseKey(match.title) === looseKey(book.title)) alreadySaved++;
      else blocked.push({ row: copy.row, reasons: [`Accession number is already used by "${match.title}"`] });
      return false;
    });
    return remaining.length ? [{ book, copies: remaining }] : [];
  });
  return { titles, blocked, alreadySaved };
}

export function withoutFlagged(titles: RegisterTitle[]): RegisterTitle[] {
  return titles.flatMap(({ book, copies }) => {
    const good = copies.filter((copy) => !copy.flags.length);
    return good.length ? [{ book, copies: good }] : [];
  });
}

/** Keep a title together unless its copies exceed the server's batch limit. */
export function planRegisterBatches(titles: RegisterTitle[], max = REGISTER_BATCH_COPIES): RegisterTitle[][] {
  const batchSize = Math.min(Math.max(1, max), MAX_REGISTER_BATCH_COPIES);
  const groups = titles.flatMap((title) => {
    if (title.copies.length <= MAX_REGISTER_BATCH_COPIES) return [title];
    const parts: RegisterTitle[] = [];
    for (let index = 0; index < title.copies.length; index += batchSize) {
      parts.push({ ...title, copies: title.copies.slice(index, index + batchSize) });
    }
    return parts;
  });
  const batches: RegisterTitle[][] = [];
  let size = Infinity;
  for (const title of groups) {
    if (size + title.copies.length > batchSize) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(title);
    size += title.copies.length;
  }
  return batches;
}

/** Keeps the register's own headings, so a corrected copy of this file imports like the original. */
export function buildReviewWorkbook(XLSX: typeof XLSXTypes, rows: ReviewRow[]): XLSXTypes.WorkBook {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Sheet", "Row", "Reason", ...FIELDS.map(({ header }) => header)],
    ...rows.map(({ row, reasons }) => [row.sheet, row.rowNumber, reasons.join("; "), ...FIELDS.map(({ field }) => row.cells[field])]),
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Needs review");
  return workbook;
}

export const REGISTER_HEADERS = FIELDS.map(({ header }) => header);
