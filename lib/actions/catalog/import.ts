'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { createSafeAction } from '@/lib/actions/action-utils';
import { logAuditActivity } from '@/lib/audit';
import { assertRole } from '@/lib/auth-helpers';
import { refreshCatalog } from '@/lib/catalog-cache';
import { MAX_IMPORT_ROWS, MAX_LABELS } from '@/lib/catalog-import';
import { planCatalogImport, readAcquisition, type ImportBookRow, type ImportRowOutcome } from '@/lib/catalog-import-plan';
import { scheduleCatalogImport } from '@/lib/catalog-import-scheduler';
import { enqueueCatalogEnrichment, type EnrichmentBook } from '@/lib/catalog-import-worker';
import { publicErrorMessage } from '@/lib/error-utils';
import { fetchAll } from '@/lib/fetch-all';
import { logger } from '@/lib/logger';
import { copyOverrides, registerBatchSchema, registerTitleKey, type SavedCopy } from '@/lib/register-import';
import { createAdminClient } from '@/lib/supabase/admin';

/** Category ids by lowercase name. */
async function readCategoryIds(supabase: SupabaseClient) {
  const { data, error } = await supabase.from('categories').select('id, name');
  if (error) throw new Error('Could not read the categories. Nothing was saved.');
  return new Map<string, string>((data ?? []).map(({ id, name }) => [name.trim().toLowerCase(), id]));
}

/** Compares the rows with every title already in the catalog. */
async function planImport(supabase: SupabaseClient, books: ImportBookRow[], addCopiesToDuplicates?: boolean) {
  if (books.length > MAX_IMPORT_ROWS) throw new Error(`Maximum batch size is ${MAX_IMPORT_ROWS} rows per import.`);
  books.forEach(readAcquisition); // A mistake in the file is reported before the catalog is read.
  const [saved, categoryIds] = await Promise.all([
    fetchAll((from, to) => supabase.from('books').select('id, isbn, title, author, edition, cover_url').order('id').range(from, to),
      'Could not check the titles already in the catalog. Nothing was saved.'),
    readCategoryIds(supabase),
  ]);
  return planCatalogImport(books, saved, categoryIds, addCopiesToDuplicates);
}

/** What an import would do, row by row. Saves nothing. */
export async function previewBatchImport(books: ImportBookRow[], options: { addCopiesToDuplicates?: boolean } = {}) {
  const { supabase } = await assertRole(['librarian', 'super_admin']);
  const { rows } = await planImport(supabase, books, options.addCopiesToDuplicates);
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
): Promise<{
  success: boolean; error?: string; imported: number; copiesAdded: number; duplicates: number;
  enrichmentJobId?: string; accessions?: { first: string; last: string; copyIds: string[] };
  rows: ImportRowOutcome[]; logs: string[];
}> {
  const { supabase, user } = await assertRole(['librarian', 'super_admin']);
  const { rows, logs, newBooks, copyRows, enrichmentBooks, duplicateCount } =
    await planImport(supabase, books, options.addCopiesToDuplicates);

  let applied: { books: (EnrichmentBook & { author: string; copyIds: string[] })[]; copyIds: string[] } = { books: [], copyIds: [] };
  if (newBooks.length > 0 || copyRows.length > 0) {
    const { data, error } = await createAdminClient().rpc('apply_catalog_spreadsheet', {
      p_books: newBooks.map(({ row: _row, ...book }) => book),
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
    if (error || !data) {
      logger.error('catalog', 'Batch import failed', { error: error?.message });
      return {
        success: false, imported: 0, copiesAdded: 0, duplicates: 0, rows, logs,
        error: error ? `No books or copies were saved. ${publicErrorMessage(error)}` : 'The result could not be verified. Check the catalog before importing again.',
      };
    }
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

  const { copyIds } = applied;
  for (const [index, { id, title, author, isbn, cover_url, copyIds: bookCopyIds }] of applied.books.entries()) {
    enrichmentBooks.set(id, { id, isbn, title, cover_url });
    logs.push(`[Row ${newBooks[index].row}] Imported "${title}" by ${author} (${bookCopyIds.length} copies).`);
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

  refreshCatalog({ categories: newBooks.some((book) => book.categoryName) });

  return {
    success: true,
    imported: applied.books.length,
    copiesAdded: copyIds.length,
    duplicates: duplicateCount,
    ...(enrichmentJobId ? { enrichmentJobId } : {}),
    ...(accessions ? { accessions } : {}),
    rows,
    logs
  };
}

/** Register accession numbers already in the catalog, so an import can skip them. */
export async function getSavedRegisterCopies(): Promise<SavedCopy[]> {
  await assertRole(['librarian', 'super_admin']);
  const supabase = createAdminClient();
  const copies = await fetchAll((from, to) => supabase
    .from('book_copies')
    .select('accession_number, books(title, author, edition, copyright_text, published_year)')
    .not('accession_number', 'ilike', 'ACC-%')
    .order('id')
    .range(from, to), 'Could not check which accession numbers are already saved.');
  return (copies as unknown as { accession_number: string; books: Parameters<typeof registerTitleKey>[0] }[])
    .map(({ accession_number, books }) => ({ accession_number, title: books.title, titleKey: registerTitleKey(books) }));
}

/** Saves one batch of the accession register in a single transaction: all of it, or none of it. */
export const importRegisterBatch = createSafeAction(
  registerBatchSchema,
  async ({ fileName, batch, batches, titles }, { supabase, userId }) => {
    const books = await fetchAll((from, to) => supabase
      .from('books')
      .select('id, title, author, edition, copyright_text, published_year, section, location, dewey_decimal, author_number')
      .order('id')
      .range(from, to), 'Could not check the titles already in the catalog. Nothing was saved.');
    const existing = new Map(books.map((book) => [registerTitleKey(book), book]));

    const numbers = titles.flatMap(({ copies }) => copies.map((copy) => copy.accession_number));
    const { data: savedCopies, error: savedError } = await createAdminClient()
      .from('book_copies')
      .select('accession_number')
      .in('accession_number', [...new Set(numbers.flatMap((number) => [number, number.toUpperCase(), number.toLowerCase()]))]);
    if (savedError) throw new Error('Could not check which accession numbers are already saved. Nothing was saved.');
    const saved = new Set(savedCopies.map((copy) => String(copy.accession_number).toUpperCase()));

    const categoryIds = await readCategoryIds(supabase);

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
      refreshCatalog({ categories: newBooks.some((item) => 'categoryName' in item) });
    }

    return { titles: applied.books.length, copies: applied.copyIds.length, skipped: numbers.length - applied.copyIds.length };
  },
  { allowedRoles: ['super_admin', 'librarian'] },
);
