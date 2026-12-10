'use server'

import { createSafeClient } from '@/lib/supabase/server';
import { unstable_cache } from 'next/cache';
import { fetchBooksCore, fetchCategoriesCore, fetchSectionsCore } from './books-core';
import { getBookOrdering, normalizeBookSort, type BookSort, type BookSortParam } from '@/lib/catalog-sort';

// Data fetching function for search, intended to be wrapped by cache
async function fetchPublicBooks(
  query: string,
  categoryId?: string,
  section?: string,
  availableOnly: boolean = false,
  page: number = 1,
  limit: number = 20,
  sort: BookSort = 'title_asc'
) {
  return fetchBooksCore({
    query,
    categoryId,
    section,
    availableOnly,
    page,
    pageSize: limit,
    ...getBookOrdering(sort, Boolean(query.trim())),
  }, 'id, title, author, isbn, category_id, tags, section, cover_url, total_copies, available_copies, categories(name)');
}

// Cached version: each unique set of filters gets its own cache entry
export async function getPublicBooksCached(
  query: string,
  categoryId?: string,
  section?: string,
  availableOnly: boolean = false,
  page: number = 1,
  limit: number = 20,
  sortBy: BookSortParam = 'title'
) {
  const sort = normalizeBookSort(sortBy);
  return unstable_cache(
    () => fetchPublicBooks(query, categoryId, section, availableOnly, page, limit, sort),
    // Dynamic cache key — each unique combination of params is cached separately
    ['public-books', query, categoryId ?? '', section ?? '', String(availableOnly), String(page), String(limit), sort],
    { revalidate: 60, tags: ['public-books'] }
  )();
}



async function getCategories() {
  return fetchCategoriesCore();
}

const BOOK_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Returns null for a malformed id (e.g. a mistyped URL) instead of a Postgres uuid error. */
export async function getPublicBookById(id: string) {
  if (!BOOK_ID_RE.test(id)) return null;
  const supabase = createSafeClient();
  const { data, error } = await supabase
    .from('books')
    .select('id, title, author, isbn, description, dewey_decimal, edition, publisher, author_number, copyright_text, published_year, is_fiction, category_id, tags, section, location, cover_url, total_copies, available_copies, categories(name)')
    .eq('id', id)
    .eq('is_active', true)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data;
}

const cachedSections = unstable_cache(
  async () => fetchSectionsCore(),
  ['book-sections'],
  { revalidate: 3600, tags: ['public-books'] }
);

/** A failed read is not cached, so the filter comes back on the next visit. */
export async function getSectionsCached(): Promise<string[]> {
  try {
    return await cachedSections();
  } catch (error) {
    console.warn('[books] book_sections failed:', error instanceof Error ? error.message : error);
    return [];
  }
}

export const getCategoriesCached = unstable_cache(
  getCategories,
  ['public-categories'],
  { revalidate: 3600, tags: ['public-books', 'categories'] }
);

