'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';
import { createAdminClient } from '@/lib/supabase/admin';
import { enqueueCatalogEnrichment, type EnrichmentBook } from '@/lib/catalog-import-worker';
import { scheduleCatalogImport } from '@/lib/catalog-import-scheduler';
import { logAuditActivity } from '@/lib/audit';
import { revalidateTag } from 'next/cache';
import { assertStaffCatalogAccess, getCatalogStaff } from './auth';
import { getBookOrdering } from '@/lib/catalog-sort';
import { assertRole } from '@/lib/auth-helpers';
import { copyAcquisitionSchema, hasCopyAcquisition, type CopyAcquisition, type CopyLifecycle } from '@/lib/copy-acquisition';
import { toCsv } from '@/lib/csv';
import { bookSearchFilter } from '@/lib/actions/books-core';
import { createSafeAction } from '@/lib/actions/action-utils';
import { importYear, MAX_COPIES_PER_ROW, MAX_IMPORT_ROWS } from '@/lib/catalog-import';
import { cleanIsbn, isIsbnShaped, toIsbn13 } from '@/lib/isbn';
import { copyOverrides, editionKey, registerBatchSchema, registerTitleKey, type SavedCopy } from '@/lib/register-import';

export interface ImportBookRow {
  title?: string;
  author?: string;
  isbn?: string | number;
  category?: string;
  category_name?: string;
  published_year?: string;
  description?: string;
  stock?: string | number;
  copiesCount?: string | number;
  cover_url?: string;
  tags?: string | string[];
  location?: string;
  section?: string;
  dewey_decimal?: string | number;
  edition?: string;
  publisher?: string;
  author_number?: string;
  rowNumber?: number;
  acquisition?: CopyAcquisition;
}

export interface GoogleOrOpenLibraryBookDetails {
  title: string;
  author: string;
  publisher: string | null;
  published_year: number | null;
  description: string | null;
  dewey_decimal: string | null;
  tags: string[];
}

export interface ExportBooksFilters {
  query?: string;
  categoryId?: string;
  status?: 'ACTIVE' | 'ARCHIVED' | 'ALL';
  section?: string;
  location?: string;
  sort?: string;
}

/**
 * Fetches books with their categories for client-side Excel/CSV/report export,
 * honoring any active inventory filters.
 */
export async function getBooksForExport(filters?: ExportBooksFilters) {
  const { supabase, user } = await getCatalogStaff();
  const cleanQuery = filters?.query?.trim();
  const searchFilter = cleanQuery ? await bookSearchFilter(cleanQuery, supabase) : null;

  const buildQuery = () => {
    let dbQuery = supabase
      .from('books')
      .select(`
        id, title, author, isbn, dewey_decimal, description,
        published_year, cover_url, tags, location, section, is_active, created_at,
        edition, publisher, author_number, copyright_text,
        total_copies, available_copies,
        categories(name)
      `);
    if (!filters) return dbQuery.order('title').order('id');

    const status = filters.status || 'ACTIVE';
    if (status !== 'ALL') dbQuery = dbQuery.eq('is_active', status === 'ACTIVE');
    if (searchFilter) dbQuery = dbQuery.or(searchFilter);
    if (filters.section) dbQuery = dbQuery.eq('section', filters.section);
    if (filters.location) dbQuery = dbQuery.ilike('location', filters.location.replace(/[\\%_]/g, '\\$&'));
    if (filters.categoryId && filters.categoryId !== 'all') {
      const categoryIds = filters.categoryId.split(',').filter(Boolean);
      if (categoryIds.length > 0) dbQuery = dbQuery.in('category_id', categoryIds);
    }

    const { sortBy, sortOrder } = getBookOrdering(filters.sort || 'title_asc', false);
    const sortColumn = sortBy === 'availability' ? 'available_copies' : sortBy === 'relevance' ? 'title' : sortBy;
    const ascending = sortOrder === 'asc';
    return dbQuery.order(sortColumn, { ascending }).order('id', { ascending });
  };

  const books: NonNullable<Awaited<ReturnType<typeof buildQuery>>['data']> = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
    if (error) {
      logger.error('catalog', 'Failed to fetch books for export', { error: error.message });
      throw new Error(`Failed to fetch books for export: ${error.message}`);
    }
    books.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  await logAuditActivity(user.id, 'system', null, 'export_catalog', `Exported ${books.length} titles`, { rows: books.length, filters: filters ?? null });
  return books;
}

const MAX_LABELS = 200;
const PAGE_SIZE = 1000; // PostgREST returns at most 1,000 rows per request

interface CopyRecordExportRow {
  accession_number: string | null;
  status: string | null;
  section: string | null;
  location: string | null;
  call_number: string | null;
  author_number: string | null;
  books: {
    title: string; author: string | null; isbn: string | null; edition: string | null; publisher: string | null;
    copyright_text: string | null; published_year: number | null; section: string | null; location: string | null;
    dewey_decimal: string | null; author_number: string | null;
  } | null;
  book_copy_lifecycle: CopyLifecycle | null;
}

/** Staff register with one row per copy, including copies of archived titles. */
export async function getCopyRecordsForExport() {
  const { user } = await assertRole(['librarian', 'super_admin']);
  const supabase = createAdminClient();
  const rows: unknown[][] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('book_copies')
      .select(`
        accession_number, status, section, location, call_number, author_number,
        books(title, author, isbn, edition, publisher, copyright_text, published_year, section, location, dewey_decimal, author_number),
        book_copy_lifecycle(acquisition_method, acquired_on, purchase_price, disposition_on, sale_amount, last_lost_on)
      `)
      .order('accession_sort')
      .order('accession_number')
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      logger.error('catalog', 'Failed to export copy records', { error: error.message });
      throw new Error('Failed to export copy records.');
    }
    // PostgREST embeds an object for each of these to-one relationships.
    const page = data as unknown as CopyRecordExportRow[];
    for (const copy of page) {
      const book = copy.books;
      const lifecycle = copy.book_copy_lifecycle;
      rows.push([
        copy.accession_number, book?.title, book?.author, book?.isbn, copy.status,
        lifecycle?.acquisition_method, lifecycle?.acquired_on, lifecycle?.purchase_price,
        lifecycle?.disposition_on, lifecycle?.sale_amount, lifecycle?.last_lost_on,
        book?.edition, book?.publisher, copy.section ?? book?.section, copy.call_number ?? book?.dewey_decimal,
        copy.author_number ?? book?.author_number, book?.copyright_text ?? book?.published_year, copy.location ?? book?.location,
      ]);
    }
    if (page.length < PAGE_SIZE) break;
  }

  await logAuditActivity(user.id, 'system', null, 'export_copies', `Exported ${rows.length} copy records`, { rows: rows.length });
  return toCsv([
    'Accession number', 'Title', 'Author', 'ISBN', 'Status', 'Acquisition method',
    'Acquisition date', 'Price per copy', 'Disposition date', 'Proceeds', 'Last loss date',
    'Edition', 'Publisher', 'Section', 'Call number', 'Author number', 'Copyright', 'Shelf location',
  ], rows);
}

export interface ImportRowOutcome {
  row: number;
  title: string;
  author: string;
  isbn: string;
  /** new: a new title. copies: copies for a title that is already there. skipped: nothing is saved. */
  outcome: 'new' | 'copies' | 'skipped';
  copies: number;
  reason: string;
}

/** Works out what each row would do, without saving anything. */
async function planCatalogImport(supabase: SupabaseClient, books: ImportBookRow[], addCopiesToDuplicates = false) {
  if (books.length > MAX_IMPORT_ROWS) {
    throw new Error(`Maximum batch size is ${MAX_IMPORT_ROWS} rows per import.`);
  }

  const getRowNumber = (row: ImportBookRow, index: number) =>
    row.rowNumber && Number.isSafeInteger(row.rowNumber) && row.rowNumber > 0 ? row.rowNumber : index + 1;
  const acquisitionByRow = books.map((row, index) => {
    if (row.acquisition == null) return null;
    const acquisition = copyAcquisitionSchema.safeParse(row.acquisition);
    if (!acquisition.success) {
      throw new Error(`Row ${getRowNumber(row, index)}: ${acquisition.error.issues[0].message}`);
    }
    return hasCopyAcquisition(acquisition.data) ? acquisition.data : null;
  });

  // Every existing book, page by page, so the duplicate check also sees books past the first 1,000.
  const existingBooks: { id: string; isbn: string | null; title: string | null; author: string | null; edition?: string | null; cover_url?: string | null }[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('books')
      .select('id, isbn, title, author, edition, cover_url')
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      throw new Error(`Failed to perform duplicate check database prep: ${error.message}`);
    }
    const page = Array.isArray(data) ? data : [];
    existingBooks.push(...page);
    if (page.length < PAGE_SIZE) break;
  }

  // Lookup maps: value is an existing book id, or a pending row index (new in this file).
  const titleKey = (title: string, author: string) => `${title.trim().toLowerCase()}|||${author.trim().toLowerCase()}`;
  const isbnMap = new Map<string, string | number>();
  const titleAuthorMap = new Map<string, { ref: string | number; edition: string }[]>();
  const addTitle = (key: string, ref: string | number, edition?: string | null) =>
    titleAuthorMap.set(key, [...(titleAuthorMap.get(key) ?? []), { ref, edition: editionKey(edition) }]);
  for (const b of existingBooks) {
    if (b.isbn) isbnMap.set(toIsbn13(b.isbn), b.id);
    if (b.title && b.author) {
      addTitle(titleKey(b.title, b.author), b.id, b.edition);
    }
  }

  const categoryCache = new Map<string, string>(); // lowerCategoryName -> categoryId
  const { data: existingCategories } = await supabase.from('categories').select('id, name');
  if (Array.isArray(existingCategories)) {
    existingCategories.forEach(c => {
      if (c && c.name) categoryCache.set(c.name.trim().toLowerCase(), c.id);
    });
  }

  const logs: string[] = [];
  const rows: ImportRowOutcome[] = [];
  let duplicateCount = 0;
  const newBooks: {
    row: string;
    acquisitions: (CopyAcquisition | null)[];
    book: Record<string, unknown>;
    categoryName?: string;
  }[] = [];
  const copyRows: { book_id: string; acquisition?: CopyAcquisition }[] = [];
  const enrichmentBooks = new Map<string, EnrichmentBook>();
  const existingById = new Map(existingBooks.map(book => [book.id, book]));

  for (let i = 0; i < books.length; i++) {
    const row = books[i];
    const indexStr = `Row ${getRowNumber(row, i)}`;
    const title = row.title?.trim();
    const author = row.author?.trim();

    if (!title || !author) {
      logs.push(`[${indexStr}] Skipped: Missing title or author`);
      rows.push({ row: getRowNumber(row, i), title: title ?? '', author: author ?? '', isbn: String(row.isbn ?? ''), outcome: 'skipped', copies: 0, reason: 'No title or author' });
      continue;
    }

    const isbn = row.isbn ? String(row.isbn).trim() : '';
    const isbnKey = cleanIsbn(isbn) && toIsbn13(isbn);
    const edition = row.edition?.trim() ?? '';
    const key = titleKey(title, author);
    const stock = parseInt(String(row.stock ?? row.copiesCount ?? '1'), 10);
    const copies = isNaN(stock) ? 1 : Math.min(Math.max(stock, 0), MAX_COPIES_PER_ROW);
    const acquisition = acquisitionByRow[i];
    if (!isNaN(stock) && stock > MAX_COPIES_PER_ROW) {
      logs.push(`[${indexStr}] Stock capped at ${MAX_COPIES_PER_ROW} copies (file said ${stock}).`);
    }

    const outcome = (kind: ImportRowOutcome['outcome'], added: number, reason: string) =>
      rows.push({ row: getRowNumber(row, i), title, author, isbn, outcome: kind, copies: added, reason });

    const isbnMatch = isbnKey ? isbnMap.get(isbnKey) : undefined;
    const sameTitle = titleAuthorMap.get(key) ?? [];
    const sameEdition = edition ? sameTitle.filter((entry) => entry.edition === editionKey(edition)) : [];
    // A title saved without an edition may be this one, so it is never doubled.
    const candidates = sameEdition.length ? sameEdition
      : edition ? sameTitle.filter((entry) => !entry.edition)
        : sameTitle;
    if (isbnMatch === undefined && candidates.length > 1) {
      duplicateCount++;
      logs.push(`[${indexStr}] Skipped: several editions of "${title}" by ${author} exist. Add copies from the title's page.`);
      outcome('skipped', 0, 'Several editions of this title are in the catalog. Give the edition or the ISBN, or add copies from the title\'s page');
      continue;
    }
    const match = isbnMatch ?? candidates[0]?.ref;
    if (match !== undefined) {
      if (typeof match === 'string') {
        const existing = existingById.get(match);
        enrichmentBooks.set(match, {
          id: match, isbn: existing?.isbn || isbn || null, title: existing?.title || title,
          cover_url: row.cover_url || enrichmentBooks.get(match)?.cover_url || existing?.cover_url || null,
        });
      } else if (row.cover_url && !newBooks[match].book.cover_url) {
        newBooks[match].book.cover_url = row.cover_url;
      }
      duplicateCount++;
      const where = typeof match === 'number' ? 'an earlier row' : 'the catalog';
      const reason = isbnMatch !== undefined ? `matching ISBN (${isbn})` : `matching Title & Author ("${title}" by ${author})`;
      if (!addCopiesToDuplicates || copies === 0) {
        logs.push(`[${indexStr}] Skipped duplicate (${reason}).`);
        outcome('skipped', 0, `Already in ${where}: ${reason}`);
      } else if (typeof match === 'number') {
        const pendingCopies = newBooks[match].acquisitions;
        const accepted = Math.min(copies, MAX_COPIES_PER_ROW - pendingCopies.length);
        pendingCopies.push(...Array.from({ length: accepted }, () => acquisition));
        logs.push(`[${indexStr}] Duplicate of an earlier row (${reason}): adding ${accepted} of ${copies} requested copies.`);
        outcome(accepted ? 'copies' : 'skipped', accepted, `Same title as an earlier row: ${accepted} of ${copies} copies added`);
      } else {
        for (let copy = 0; copy < copies; copy++) {
          copyRows.push(acquisition ? { book_id: match, acquisition } : { book_id: match });
        }
        logs.push(`[${indexStr}] Duplicate (${reason}): adding ${copies} copies to the existing book.`);
        outcome('copies', copies, `Already in the catalog: ${reason}`);
      }
      continue;
    }

    const categoryName = row.category?.trim() || row.category_name?.trim();
    const categoryId = categoryName ? categoryCache.get(categoryName.toLowerCase()) ?? null : null;

    let tagsArray: string[] = [];
    if (Array.isArray(row.tags)) {
      tagsArray = row.tags.map((t: unknown) => String(t).trim());
    } else if (typeof row.tags === 'string') {
      tagsArray = row.tags.split(',').map((t: string) => t.trim()).filter(Boolean);
    }

    const index = newBooks.length;
    if (isbnKey) isbnMap.set(isbnKey, index);
    addTitle(key, index, edition);
    outcome('new', copies, 'New title');
    newBooks.push({
      row: indexStr,
      acquisitions: Array.from({ length: copies }, () => acquisition),
      ...(!categoryId && categoryName ? { categoryName } : {}),
      book: {
        title,
        author,
        isbn: isbn || null,
        category_id: categoryId || null,
        description: row.description || null,
        published_year: importYear(row.published_year),
        cover_url: row.cover_url || null,
        tags: tagsArray,
        location: row.location || null,
        section: row.section || null,
        dewey_decimal: row.dewey_decimal ? String(row.dewey_decimal).trim() : null,
        edition: edition || null,
        publisher: row.publisher?.trim() || null,
        author_number: row.author_number?.trim() || null,
        is_active: true,
      },
    });
  }

  return { rows, logs, newBooks, copyRows, enrichmentBooks, duplicateCount };
}

/** What an import would do, row by row. Saves nothing. */
export async function previewBatchImport(books: ImportBookRow[], options: { addCopiesToDuplicates?: boolean } = {}) {
  const { supabase } = await assertRole(['librarian', 'super_admin']);
  const { rows } = await planCatalogImport(supabase, books, options.addCopiesToDuplicates);
  return rows;
}

/**
 * Applies new titles and copies in one transaction.
 * Books that already exist (same ISBN, or same title + author + edition) are skipped unless
 * `addCopiesToDuplicates` is set, so running the same file twice never doubles the stock.
 */
export async function batchImportBooks(
  books: ImportBookRow[],
  options: { addCopiesToDuplicates?: boolean } = {}
) {
  const { supabase, user } = await assertRole(['librarian', 'super_admin']);
  const { rows, logs, newBooks, copyRows, enrichmentBooks, duplicateCount } =
    await planCatalogImport(supabase, books, options.addCopiesToDuplicates);

  let applied: { books: (EnrichmentBook & { author: string; copyIds: string[] })[]; copyIds: string[] } = { books: [], copyIds: [] };
  if (newBooks.length > 0 || copyRows.length > 0) {
    const { data, error } = await createAdminClient().rpc('apply_catalog_spreadsheet', {
      p_books: newBooks.map(({ book, acquisitions, categoryName }) => ({
        book, acquisitions, ...(categoryName ? { categoryName } : {}),
      })),
      p_copies: copyRows,
      p_actor_id: user.id,
      p_audit_action: 'batch_import',
      p_audit_reason: `Batch import: {{books}} books created, {{copies}} copies added, ${duplicateCount} duplicates.`,
      p_audit_details: {
        rows: books.length,
        duplicates: duplicateCount,
        addCopiesToDuplicates: Boolean(options.addCopiesToDuplicates),
      },
    });
    if (error) throw new Error(`Import failed. No books or copies were saved. ${error.message}`);
    if (!data) throw new Error('Could not verify the spreadsheet import result.');
    applied = data;
  } else {
    await logAuditActivity(
      user.id,
      'book',
      null,
      'batch_import',
      `Batch import: 0 books created, 0 copies added, ${duplicateCount} duplicates.`,
      { rows: books.length, imported: 0, copiesAdded: 0, duplicates: duplicateCount, addCopiesToDuplicates: Boolean(options.addCopiesToDuplicates), bookIds: [], copyIds: [] }
    );
  }

  const bookIds = new Set(copyRows.map(copy => copy.book_id));
  const { copyIds } = applied;
  const importedCount = applied.books.length;
  const copiesAddedCount = copyIds.length;
  for (const [index, { id, title, author, isbn, cover_url, copyIds: bookCopyIds }] of applied.books.entries()) {
    bookIds.add(id);
    enrichmentBooks.set(id, { id, isbn, title, cover_url });
    logs.push(`[${newBooks[index].row}] Imported "${title}" by ${author} (${bookCopyIds.length} copies).`);
  }

  // Automatic accession numbers, so the labels can be printed straight away.
  let accessions: { first: string; last: string; copyIds: string[] } | undefined;
  if (copyIds.length > 0 && copyIds.length <= MAX_LABELS) {
    const { data } = await createAdminClient().from('book_copies').select('accession_number').in('id', copyIds).order('accession_sort');
    if (Array.isArray(data) && data.length) accessions = { first: data[0].accession_number, last: data[data.length - 1].accession_number, copyIds };
  }

  let enrichmentJobId: string | undefined;
  if (enrichmentBooks.size) {
    try {
      enrichmentJobId = await enqueueCatalogEnrichment([...enrichmentBooks.values()], user.id) || undefined;
      if (enrichmentJobId) scheduleCatalogImport();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown queue error';
      logs.push(`Books saved, but metadata and cover enrichment could not be started: ${message}`);
      logger.warn('catalog', 'Batch import enrichment could not be started', { error });
    }
  }

  revalidateTag('public-books', 'max');
  revalidateTag('catalog', 'max');
  revalidateTag('books', 'max');
  if (newBooks.some(book => book.categoryName)) revalidateTag('categories', 'max');

  return {
    success: true,
    imported: importedCount,
    copiesAdded: copiesAddedCount,
    duplicates: duplicateCount,
    ...(enrichmentJobId ? { enrichmentJobId } : {}),
    ...(accessions ? { accessions } : {}),
    rows,
    logs
  };
}

type LabelCopy = { qr_string: string; accession_number: string; books: { title: string } | null };

function labelCopies(supabase: SupabaseClient) {
  return supabase
    .from('book_copies')
    .select('qr_string, accession_number, books(title)')
    .not('status', 'in', '(SOLD,DONATED_OUT,LOST)');
}

const toLabel = ({ qr_string, accession_number, books }: LabelCopy) => ({
  qrString: qr_string, accessionNumber: accession_number, title: books?.title ?? '',
});

/** Labels for a range of accession numbers, optionally restricted to copies from a completed import. */
export async function getLabelsByAccession(from: string, to: string, copyIds?: string[]) {
  const supabase = await assertStaffCatalogAccess();
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (copyIds !== undefined && (!Array.isArray(copyIds) || copyIds.length === 0 || copyIds.length > MAX_LABELS
    || copyIds.some((id) => typeof id !== 'string' || !uuid.test(id)))) {
    return { success: false as const, error: 'Could not identify the imported copies.' };
  }
  const pattern = /^(ACC-)?(\d{1,12})$/i;
  const start = pattern.exec(from.trim());
  const end = pattern.exec(to.trim());
  if (!start || !end || Boolean(start[1]) !== Boolean(end[1]) || Number(start[2]) > Number(end[2])) {
    return { success: false as const, error: 'Enter a first and last accession number, for example 4622 to 4700.' };
  }
  let query = labelCopies(supabase)
    .gte('accession_sort', Number(start[2]))
    .lte('accession_sort', Number(end[2]));
  query = start[1] ? query.ilike('accession_number', 'ACC-%') : query.not('accession_number', 'ilike', 'ACC-%');
  if (copyIds) query = query.in('id', copyIds);
  const { data, error } = await query.order('accession_sort').order('accession_number').limit(MAX_LABELS + 1);
  if (error) return { success: false as const, error: 'Could not load the labels.' };
  if (data.length > MAX_LABELS) return { success: false as const, error: `That range has more than ${MAX_LABELS} copies. Print a smaller range.` };
  const copies = data as unknown as LabelCopy[];
  return {
    success: true as const,
    labels: copies.map(toLabel),
  };
}

/** withLetters: a typed register range, which also takes copies with a letter after the number (6368a). */
type AccessionSpan = { first: number; last: number; automatic: boolean; withLetters: boolean };

/**
 * A register number with letters, such as F-1203 or 7504A, typed on its own. Only numbers can
 * form a range. "ACC-" stays reserved for the system's numbers, so "3-ACC-4" is still a mistake.
 */
const isLetteredAccession = (entry: string) =>
  /^[A-Za-z0-9-]{1,20}$/.test(entry) && /[A-Za-z]/.test(entry) && !/acc-/i.test(entry);

function parseLabelSelection(selection: string): { spans: AccessionSpan[]; lettered: string[] } | null {
  if (typeof selection !== 'string' || selection.length > 8000) return null;
  const entries = selection.trim().split(/\s*[,;]\s*|\s*\n\s*/);

  const spans: AccessionSpan[] = [];
  const lettered = new Map<string, string>();
  for (const entry of entries) {
    const match = /^(ACC-)?(\d{1,12})(?:\s*[-–]\s*(ACC-)?(\d{1,12}))?$/i.exec(entry);
    if (!match) {
      if (!isLetteredAccession(entry)) return null;
      lettered.set(entry.toUpperCase(), entry);
      continue;
    }
    if (!match[1] && match[3]) return null;
    const first = Number(match[2]);
    const last = Number(match[4] ?? match[2]);
    if (last < first) return null;
    spans.push({ first, last, automatic: Boolean(match[1]), withLetters: !match[1] && match[4] !== undefined });
  }

  return { spans: mergeSpans(spans, true), lettered: [...lettered.values()] };
}

/**
 * Joins touching or overlapping spans of one series. With byLetters, spans that take lettered
 * copies stay apart from exact ones (what to query); without it, they join (what was requested).
 */
function mergeSpans(spans: AccessionSpan[], byLetters = false) {
  const group = (span: AccessionSpan) => Number(span.automatic) * 2 + Number(byLetters && span.withLetters);
  const merged: AccessionSpan[] = [];
  for (const span of [...spans].sort((a, b) => group(a) - group(b) || a.first - b.first)) {
    const previous = merged.at(-1);
    if (previous && group(previous) === group(span) && span.first <= previous.last + 1) previous.last = Math.max(previous.last, span.last);
    else merged.push({ ...span });
  }
  return merged;
}

export async function getLabelsForSelection(selection: string) {
  const supabase = await assertStaffCatalogAccess();
  const parsed = parseLabelSelection(selection);
  if (!parsed) {
    return { success: false as const, error: 'Enter accession numbers or ascending ranges, for example 3, 250-260, 79, F-1203 or ACC-00250–ACC-00260.' };
  }
  const { spans, lettered } = parsed;
  if (spans.length + lettered.length > MAX_LABELS) {
    return { success: false as const, error: 'Use at most 200 individual numbers or separate ranges per selection.' };
  }

  const copies: LabelCopy[] = [];
  // Keep the encoded filters short enough for the database HTTP endpoint.
  const rangesPerRequest = 20;
  // Lettered numbers hold only letters, digits and "-", so they are safe in the filter; matched in any letter case.
  const filtersAll = [
    ...spans.map(({ first, last, automatic, withLetters }) => {
      const series = automatic ? 'imatch.^ACC-[0-9]+$' : withLetters ? 'match.^[0-9]+[A-Za-z]*$' : 'match.^[0-9]+$';
      return `and(accession_sort.gte.${first},accession_sort.lte.${last},accession_number.${series})`;
    }),
    ...lettered.map((accession) => `accession_number.ilike.${accession}`),
  ];
  for (let start = 0; start < filtersAll.length; start += rangesPerRequest) {
    const filters = filtersAll.slice(start, start + rangesPerRequest);
    const { data, error } = await labelCopies(supabase).or(filters.join(','))
      .order('accession_sort').order('accession_number').limit(MAX_LABELS + 1 - copies.length);
    if (error) return { success: false as const, error: 'Could not load the labels.' };
    // A copy can match a range and a single (6360-6370 and 6368a); print it once.
    const seen = new Set(copies.map(({ qr_string }) => qr_string));
    copies.push(...(data as unknown as LabelCopy[]).filter(({ qr_string }) => !seen.has(qr_string) && seen.add(qr_string)));
    if (copies.length > MAX_LABELS) {
      return { success: false as const, error: 'This selection has more than 200 labels. Remove some accession numbers or use smaller ranges.' };
    }
  }

  const accessionKey = (number: number, automatic: boolean) => automatic ? `ACC-${number}` : String(number);
  const found = new Set(copies.filter(({ accession_number }) => /^(ACC-)?\d+$/i.test(accession_number)).map(({ accession_number }) => accessionKey(
    Number(accession_number.replace(/^ACC-/i, '')), /^ACC-/i.test(accession_number),
  )));
  const foundLettered = new Set(copies.map(({ accession_number }) => accession_number.toUpperCase()));
  const missingLettered = lettered.filter((accession) => !foundLettered.has(accession.toUpperCase()));
  // Two spans of the same series can overlap when only one takes lettered copies (5 and 1-10).
  const requested = mergeSpans(spans).reduce((count, { first, last }) => count + last - first + 1, 0);
  const examples: string[] = missingLettered.slice(0, 8);
  for (const { first, last, automatic } of mergeSpans(spans)) {
    for (let number = first; number <= last && examples.length < 8; number++) {
      if (!found.has(accessionKey(number, automatic))) {
        examples.push(automatic ? `ACC-${String(number).padStart(5, '0')}` : String(number));
      }
    }
  }
  return { success: true as const, labels: copies.map(toLabel), missing: { count: requested - found.size + missingLettered.length, examples } };
}

/** Register accession numbers already in the catalog, so an import can skip them. */
export async function getSavedRegisterCopies(): Promise<SavedCopy[]> {
  await assertRole(['librarian', 'super_admin']);
  const supabase = createAdminClient();
  const saved: SavedCopy[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('book_copies')
      .select('accession_number, books(title, author, edition, copyright_text, published_year)')
      .not('accession_number', 'ilike', 'ACC-%')
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error('Could not check which accession numbers are already saved.');
    const page = data as unknown as { accession_number: string; books: Parameters<typeof registerTitleKey>[0] }[];
    saved.push(...page.map(({ accession_number, books }) => ({ accession_number, title: books.title, titleKey: registerTitleKey(books) })));
    if (page.length < PAGE_SIZE) return saved;
  }
}

/** Saves one batch of the accession register in a single transaction: all of it, or none of it. */
export const importRegisterBatch = createSafeAction(
  registerBatchSchema,
  async ({ fileName, batch, batches, titles }, { supabase, userId }) => {
    const existing = new Map<string, { id: string; section: string | null; location: string | null; dewey_decimal: string | null; author_number: string | null }>();
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from('books')
        .select('id, title, author, edition, copyright_text, published_year, section, location, dewey_decimal, author_number')
        .order('id')
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw new Error('Could not check the titles already in the catalog. Nothing was saved.');
      for (const book of data) existing.set(registerTitleKey(book), book);
      if (data.length < PAGE_SIZE) break;
    }

    const numbers = titles.flatMap(({ copies }) => copies.map((copy) => copy.accession_number));
    const { data: savedCopies, error: savedError } = await createAdminClient()
      .from('book_copies')
      .select('accession_number')
      .in('accession_number', [...new Set(numbers.flatMap((number) => [number, number.toUpperCase(), number.toLowerCase()]))]);
    if (savedError) throw new Error('Could not check which accession numbers are already saved. Nothing was saved.');
    const saved = new Set(savedCopies.map((copy) => String(copy.accession_number).toUpperCase()));

    const { data: categories, error: categoryError } = await supabase.from('categories').select('id, name');
    if (categoryError) throw new Error('Could not read the categories. Nothing was saved.');
    const categoryIds = new Map(categories.map(({ id, name }) => [name.trim().toLowerCase(), id]));

    const newBooks: Record<string, unknown>[] = [];
    const extraCopies: Record<string, unknown>[] = [];
    for (const { book: { category, ...book }, copies } of titles) {
      const remaining = copies.filter((copy) => !saved.has(copy.accession_number.toUpperCase()));
      if (!remaining.length) continue;
      const match = existing.get(registerTitleKey(book));
      const rows = remaining.map((copy) => ({ accession_number: copy.accession_number, ...copyOverrides(match ?? book, copy) }));
      if (match) extraCopies.push(...rows.map((row) => ({ book_id: match.id, ...row })));
      else {
        const categoryId = category ? categoryIds.get(category.toLowerCase()) : undefined;
        newBooks.push({
          book: { ...book, category_id: categoryId ?? null, is_active: true, tags: [] },
          ...(category && !categoryId ? { categoryName: category } : {}),
          copies: rows,
        });
      }
    }

    let applied: { books: { id: string }[]; copyIds: string[] } = { books: [], copyIds: [] };
    if (newBooks.length || extraCopies.length) {
      const sorted = [...numbers].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      const plannedCopies =
        newBooks.reduce((sum, item) => sum + ((item.copies as unknown[] | undefined)?.length ?? 0), 0) + extraCopies.length;
      const { data, error } = await createAdminClient().rpc('apply_catalog_spreadsheet', {
        p_books: newBooks,
        p_copies: extraCopies,
        p_actor_id: userId,
        p_audit_action: 'register_import',
        p_audit_reason: `Register import, batch ${batch} of ${batches}: {{books}} titles, {{copies}} copies.`,
        p_audit_details: {
          fileName,
          batch,
          batches,
          skipped: numbers.length - plannedCopies,
          accessionFrom: sorted[0],
          accessionTo: sorted[sorted.length - 1],
        },
      });
      if (error) {
        logger.error('catalog', 'Register batch failed', { batch, error: error.message });
        throw new Error(error.code === '23505'
          ? `Batch ${batch} has an accession number that another copy already uses. Nothing in this batch was saved.`
          : `Batch ${batch} could not be saved. Nothing in this batch was saved.`);
      }
      applied = data;
      revalidateTag('public-books', 'max');
      revalidateTag('catalog', 'max');
      revalidateTag('books', 'max');
      if (newBooks.some((item) => 'categoryName' in item)) revalidateTag('categories', 'max');
    }

    return { titles: applied.books.length, copies: applied.copyIds.length, skipped: numbers.length - applied.copyIds.length };
  },
  { allowedRoles: ['super_admin', 'librarian'] },
);

/** Queues a single ISBN import; metadata, cover and inventory writes run in the durable worker. */
export async function lookupAndImportISBN(isbn: string) {
  const supabase = await assertStaffCatalogAccess();
  const requested = cleanIsbn(isbn);
  if (!isIsbnShaped(requested)) {
    return { success: false, isbn, error: 'Invalid ISBN number provided' };
  }

  const jobId = crypto.randomUUID();
  try {
    const { data: authData } = await supabase.auth.getUser();
    const { error } = await createAdminClient().rpc('catalog_import_enqueue', {
      p_job: jobId, p_actor: authData?.user?.id || null, p_label: 'ISBN import',
      p_items: [{ mode: 'create', isbn: requested, requested_copies: 1 }],
    });
    if (error) throw new Error(error.message);
    await logAuditActivity(authData?.user?.id, 'system', null, 'isbn_import_started', `Started an ISBN import: ${requested}`, { jobId, isbns: [requested] });
  } catch (error) {
    return { success: false, isbn: requested, error: `Could not queue ISBN import: ${error instanceof Error ? error.message : 'Unknown queue error'}` };
  }
  try { scheduleCatalogImport(); }
  catch (error) { logger.warn('catalog', 'Saved ISBN import could not be started', { error }); }
  return { success: true, status: 'queued', isbn: requested, jobId, message: 'ISBN import queued. Metadata and cover progress can be reviewed in batch tasks.' };
}
