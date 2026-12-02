'use server';

import { z } from 'zod';
import { revalidateTag } from 'next/cache';
import { createSafeAction } from '@/lib/actions/action-utils';
import { assertRole } from '@/lib/auth-helpers';
import { enqueueCatalogEnrichment } from '@/lib/catalog-import-worker';
import { scheduleCatalogImport } from '@/lib/catalog-import-scheduler';
import { isIsbnShaped, toIsbn13 } from '@/lib/isbn';
import { logger } from '@/lib/logger';
import { toCsv } from '@/lib/csv';
import { coverFileKey, MAX_COVER_FILES, type CoverMatch } from '@/lib/cover-files';

const PAGE_SIZE = 1000; // PostgREST returns at most 1,000 rows per request
const LOOKUP_BATCH = 500;
const CATALOG_ROLES = ['librarian', 'super_admin'] as const;

const coverFolder = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/book-covers/`;

/** How many visible titles have no cover, and how many of those can be looked up by ISBN. */
export const getCoverSummary = createSafeAction(
  null,
  async (_input, { supabase }) => {
    const titles = () => supabase.from('books').select('id', { count: 'exact', head: true }).eq('is_active', true);
    const [all, missing, withIsbn] = await Promise.all([
      titles(),
      titles().is('cover_url', null),
      titles().is('cover_url', null).not('isbn', 'is', null),
    ]);
    if (all.error || missing.error || withIsbn.error) throw new Error('Could not count the covers.');
    return { titles: all.count ?? 0, missing: missing.count ?? 0, missingWithIsbn: withIsbn.count ?? 0 };
  },
  { allowedRoles: [...CATALOG_ROLES] },
);

/** Finds the title each image belongs to, from its file name: an accession number or an ISBN. */
export const matchCoverFiles = createSafeAction(
  z.object({ names: z.array(z.string().trim().min(1).max(255)).min(1).max(MAX_COVER_FILES) }),
  async ({ names }, { supabase }): Promise<{ matches: (CoverMatch | null)[] }> => {
    const keys = names.map(coverFileKey);
    const { data: copies, error } = await supabase
      .from('book_copies')
      .select('accession_number, books(id, title, author, cover_url)')
      .in('accession_number', [...new Set(keys.flatMap((key) => [key, key.toUpperCase(), key.toLowerCase()]))]);
    if (error) throw new Error('Could not match the file names.');

    type Title = { id: string; title: string; author: string; cover_url: string | null };
    const byAccession = new Map<string, Title>();
    for (const copy of (copies ?? []) as unknown as { accession_number: string; books: Title | null }[]) {
      if (copy.books) byAccession.set(copy.accession_number.toUpperCase(), copy.books);
    }

    const byIsbn = new Map<string, Title | null>();
    if (keys.some((key) => isIsbnShaped(key) && !byAccession.has(key.toUpperCase()))) {
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error: isbnError } = await supabase
          .from('books').select('id, title, author, cover_url, isbn').not('isbn', 'is', null).order('id').range(from, from + PAGE_SIZE - 1);
        if (isbnError) throw new Error('Could not match the file names.');
        // Two titles with one ISBN: the file name alone cannot tell which.
        for (const book of data ?? []) byIsbn.set(toIsbn13(book.isbn), byIsbn.has(toIsbn13(book.isbn)) ? null : book);
        if ((data ?? []).length < PAGE_SIZE) break;
      }
    }

    const matches = keys.map((key) => {
      const book = byAccession.get(key.toUpperCase()) ?? (isIsbnShaped(key) ? byIsbn.get(toIsbn13(key)) : undefined);
      return book ? { bookId: book.id, title: book.title, author: book.author, hasCover: Boolean(book.cover_url) } : null;
    });
    return { matches };
  },
  { allowedRoles: [...CATALOG_ROLES] },
);

/** Points a title at an uploaded cover. The audit_books_update trigger records the old and new cover. */
export const setBookCover = createSafeAction(
  z.object({ bookId: z.uuid(), coverUrl: z.string().max(500), replace: z.boolean() }),
  async ({ bookId, coverUrl, replace }, { supabase }) => {
    const folder = coverFolder();
    const path = coverUrl.startsWith(folder) ? coverUrl.slice(folder.length) : '';
    if (!/^[A-Za-z0-9-]+\.webp$/.test(path)) throw new Error('Upload the cover first.');

    let update = supabase.from('books').update({ cover_url: coverUrl }).eq('id', bookId);
    if (!replace) update = update.is('cover_url', null);
    const { data, error } = await update.select('id');
    if (error || !data?.length) {
      // Nothing points at the file just uploaded, so it is not left behind in storage.
      const { error: removeError } = await supabase.storage.from('book-covers').remove([path]);
      if (removeError) logger.warn('catalog', 'An unused cover file could not be removed', { path, error: removeError.message });
      throw new Error(error ? 'Could not save the cover.' : 'This title already has a cover, or no longer exists.');
    }
    for (const tag of ['catalog', 'books', 'public-books', `book-${bookId}`]) revalidateTag(tag, 'max');
    return { bookId, coverUrl };
  },
  { allowedRoles: [...CATALOG_ROLES] },
);

/** Queues an online search for titles that have an ISBN and no cover. */
export const queueCoverLookup = createSafeAction(
  null,
  async (_input, { supabase, userId }) => {
    const { data, error } = await supabase
      .from('books').select('id, isbn, title, cover_url').eq('is_active', true)
      .is('cover_url', null).not('isbn', 'is', null).order('updated_at').order('id').limit(LOOKUP_BATCH);
    if (error) throw new Error('Could not find the titles without a cover.');
    if (!data?.length) throw new Error('No title without a cover has an ISBN to look up.');
    const jobId = await enqueueCatalogEnrichment(data, userId, `Cover lookup (${data.length} titles)`);
    try { scheduleCatalogImport(); }
    catch (wakeError) { logger.warn('catalog', 'Saved cover lookup could not be started', { error: wakeError }); }
    return [{ jobId, queued: data.length }, {
      reason: `Started a cover lookup for ${data.length} titles`,
      details: { jobId, bookIds: data.map(({ id }) => id) },
    }];
  },
  { allowedRoles: [...CATALOG_ROLES], auditAction: 'cover_lookup_started', auditEntity: 'system' },
);

/** Photo list: every visible title without a cover, with the file name that will match it. */
export async function getTitlesWithoutCover() {
  const { supabase } = await assertRole([...CATALOG_ROLES]);
  const rows: unknown[][] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('books').select('title, author, edition, isbn, section, location, book_copies(accession_number)')
      .eq('is_active', true).is('cover_url', null).order('title').order('id').range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error('Could not list the titles without a cover.');
    const page = data as unknown as { title: string; author: string; edition: string | null; isbn: string | null; section: string | null; location: string | null; book_copies: { accession_number: string }[] }[];
    for (const book of page) {
      const first = book.book_copies.map(({ accession_number }) => accession_number)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
      const name = first ?? book.isbn;
      rows.push([name ? `${name}.jpg` : '', book.title, book.author, book.edition, book.section, book.location, book.isbn]);
    }
    if (page.length < PAGE_SIZE) break;
  }
  return toCsv(['Photo file name', 'Title', 'Author', 'Edition', 'Section', 'Shelf location', 'ISBN'], rows);
}
