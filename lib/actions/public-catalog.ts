'use server'

import { createSafeClient } from '@/lib/supabase/server';
import { unstable_cache } from 'next/cache';
import { fetchBooksCore, fetchCategoriesCore, fetchSectionsCore } from './books-core';
import { isUuid } from '@/lib/identifiers';
import { getBookOrdering, normalizeBookSort, type BookSortParam } from '@/lib/catalog-sort';

/** One page of the public catalog. Each combination of filters has its own cache entry, so sizes are capped. */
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
  const params = {
    query: query.trim().slice(0, 200),
    categoryId,
    section,
    availableOnly,
    page,
    pageSize: Math.min(Math.max(limit, 1), 100),
  };
  return unstable_cache(
    () => fetchBooksCore(
      { ...params, ...getBookOrdering(sort, Boolean(params.query)) },
      'id, title, author, isbn, category_id, tags, section, cover_url, total_copies, available_copies, categories(name)',
    ),
    ['public-books', sort, JSON.stringify(params)],
    { revalidate: 60, tags: ['public-books'] }
  )();
}

/** Returns null for a malformed id (e.g. a mistyped URL) instead of a Postgres uuid error. */
export async function getPublicBookById(id: string) {
  if (!isUuid(id)) return null;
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
  fetchSectionsCore,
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
  fetchCategoriesCore,
  ['public-categories'],
  { revalidate: 3600, tags: ['public-books', 'categories'] }
);

