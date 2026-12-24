'use server';

import { bookSearchFilter } from '@/lib/actions/books-core';
import { logAuditActivity } from '@/lib/audit';
import { assertRole } from '@/lib/auth-helpers';
import { getBookOrdering } from '@/lib/catalog-sort';
import type { CopyLifecycle } from '@/lib/copy-acquisition';
import { toCsv } from '@/lib/csv';
import { fetchAll } from '@/lib/fetch-all';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCatalogStaff } from './auth';

interface ExportBooksFilters {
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

  const books = await fetchAll((from, to) => buildQuery().range(from, to), 'Failed to fetch books for export.');
  await logAuditActivity(user.id, 'system', null, 'export_catalog', `Exported ${books.length} titles`, { rows: books.length, filters: filters ?? null });
  return books;
}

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
  const rows = await fetchAll((from, to) => supabase
    .from('book_copies')
    .select(`
      accession_number, status, section, location, call_number, author_number,
      books(title, author, isbn, edition, publisher, copyright_text, published_year, section, location, dewey_decimal, author_number),
      book_copy_lifecycle(acquisition_method, acquired_on, purchase_price, disposition_on, sale_amount, last_lost_on)
    `)
    .order('accession_sort')
    .order('accession_number')
    .order('id')
    .range(from, to), 'Failed to export copy records.');
  // Each of these to-one relationships arrives as an object.
  const copies = rows as unknown as CopyRecordExportRow[];

  await logAuditActivity(user.id, 'system', null, 'export_copies', `Exported ${copies.length} copy records`, { rows: copies.length });
  return toCsv([
    'Accession number', 'Title', 'Author', 'ISBN', 'Status', 'Acquisition method',
    'Acquisition date', 'Price per copy', 'Disposition date', 'Proceeds', 'Last loss date',
    'Edition', 'Publisher', 'Section', 'Call number', 'Author number', 'Copyright', 'Shelf location',
  ], copies.map(({ books: book, book_copy_lifecycle: lifecycle, ...copy }) => [
    copy.accession_number, book?.title, book?.author, book?.isbn, copy.status,
    lifecycle?.acquisition_method, lifecycle?.acquired_on, lifecycle?.purchase_price,
    lifecycle?.disposition_on, lifecycle?.sale_amount, lifecycle?.last_lost_on,
    book?.edition, book?.publisher, copy.section ?? book?.section, copy.call_number ?? book?.dewey_decimal,
    copy.author_number ?? book?.author_number, book?.copyright_text ?? book?.published_year, copy.location ?? book?.location,
  ]));
}
