import { createSafeClient } from '@/lib/supabase/server';
import { Book } from '@/lib/types';

interface BookSearchParams {
  query?: string;
  categoryId?: string;
  section?: string;
  location?: string;
  availableOnly?: boolean;
  page?: number;
  pageSize?: number;
  /** 'relevance' ranks title matches first (needs a search query). */
  sortBy?: 'relevance' | 'title' | 'author' | 'availability' | 'created_at';
  sortOrder?: 'asc' | 'desc';
  status?: 'ACTIVE' | 'ARCHIVED' | 'ALL';
  /** Staff only: signed-out visitors cannot read copies. */
  searchAccessions?: boolean;
}

/**
 * Common book search query builder logic used by both staff and students.
 */
export async function fetchBooksCore(
  params: BookSearchParams,
  columns: string = '*',
  supabase: ReturnType<typeof createSafeClient> = createSafeClient()
) {
  const {
    query = '',
    categoryId,
    section,
    location,
    searchAccessions = false,
    availableOnly = false,
    page = 1,
    pageSize = 20,
    sortBy = 'title',
    sortOrder = 'asc',
    status = 'ACTIVE'
  } = params;

  // The ranked search has no shelf filter, so a shelf search uses the plain one below.
  if (sortBy === 'relevance' && query.trim() && !location) {
    const ranked = await fetchBooksRanked(params, columns, supabase);
    if (ranked) return ranked;
    // Ranking function unavailable: fall back to the regular search below.
  }

  let dbQuery = supabase
    .from('books')
    .select(columns, { count: 'exact' });

  if (status !== 'ALL') dbQuery = dbQuery.eq('is_active', status === 'ACTIVE');
  
  if (query) {
    const cleanQuery = query.trim();
    if (cleanQuery) {
      dbQuery = dbQuery.or(await bookSearchFilter(cleanQuery, searchAccessions ? supabase : null));
    }
  }
  
  if (categoryId && categoryId !== 'all') {
    const categoryIds = categoryId.split(',').filter(Boolean);
    if (categoryIds.length > 0) {
      dbQuery = dbQuery.in('category_id', categoryIds);
    }
  }

  if (section) {
    dbQuery = dbQuery.eq('section', section);
  }

  if (location) {
    dbQuery = dbQuery.ilike('location', location.replace(/[\\%_]/g, '\\$&'));
  }

  if (availableOnly) {
    dbQuery = dbQuery.gt('available_copies', 0);
  }
  
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const sortColumn = sortBy === 'availability' ? 'available_copies' : sortBy === 'relevance' ? 'title' : sortBy;
  const ascending = sortOrder === 'asc';
  const { data, count, error } = await dbQuery
    .order(sortColumn, { ascending })
    .order('id', { ascending })
    .range(from, to);
    
  if (error) throw new Error(error.message);
  
  return { 
    books: (data || []) as unknown as Book[], 
    total: count || 0,
    hasMore: count ? from + (data?.length || 0) < count : false
  };
}

/** PostgREST filter for a typed search: title, author, ISBN, publisher, call number, and for staff an exact accession number. */
export async function bookSearchFilter(cleanQuery: string, supabase: ReturnType<typeof createSafeClient> | null): Promise<string> {
  // Plain case-insensitive substring match. LIKE wildcards and characters
  // that would break a PostgREST filter become "_" (any single character),
  // so "Dr. Seuss" still finds "Dr. Seuss" and nothing can inject a filter.
  const safe = cleanQuery.replace(/[%_(),.:*\\"]/g, '_');
  const filters = [`title.ilike.%${safe}%`];
  // 1-2 characters: match titles only, so results aren't flooded by
  // authors/ISBNs that happen to contain those letters.
  if (cleanQuery.length >= 3) {
    filters.push(`author.ilike.%${safe}%`, `isbn.ilike.%${safe}%`, `publisher.ilike.%${safe}%`, `dewey_decimal.ilike.${safe}%`);
  }
  if (supabase && /^[A-Za-z0-9-]{1,20}$/.test(cleanQuery)) {
    const { data } = await supabase.from('book_copies').select('book_id').ilike('accession_number', cleanQuery);
    for (const { book_id } of data ?? []) filters.push(`id.eq.${book_id}`);
  }
  return filters.join(',');
}

/**
 * "Best match" search. The `search_book_ids` SQL function ranks matches
 * (exact ISBN, exact title, title prefix, title words, author, other) and
 * pages them; we then load those books with the caller's usual columns and
 * keep the ranked order. Returns null if the function fails (e.g. not deployed).
 */
async function fetchBooksRanked(
  params: BookSearchParams,
  columns: string,
  supabase: ReturnType<typeof createSafeClient>
) {
  const {
    query = '',
    categoryId,
    section,
    availableOnly = false,
    page = 1,
    pageSize = 20,
    status = 'ACTIVE',
  } = params;

  const categoryIds = categoryId && categoryId !== 'all' ? categoryId.split(',').filter(Boolean) : null;
  const from = (page - 1) * pageSize;

  const { data: ranked, error: rankError } = await supabase.rpc('search_book_ids', {
    p_query: query.trim(),
    p_status: status,
    p_category_ids: categoryIds && categoryIds.length > 0 ? categoryIds : null,
    p_section: section || null,
    p_available_only: availableOnly,
    p_offset: from,
    p_limit: pageSize,
  });

  if (rankError) {
    console.warn('[books] search_book_ids failed, using plain search:', rankError.message);
    return null;
  }

  const rows = (ranked ?? []) as { id: string; total_count: number | string }[];
  // total_count is the same on every row; an empty page past the end has no rows.
  let total = rows.length > 0 ? Number(rows[0].total_count) : 0;
  if (rows.length === 0 && page > 1) {
    const { data: first } = await supabase.rpc('search_book_ids', {
      p_query: query.trim(),
      p_status: status,
      p_category_ids: categoryIds && categoryIds.length > 0 ? categoryIds : null,
      p_section: section || null,
      p_available_only: availableOnly,
      p_offset: 0,
      p_limit: 1,
    });
    const firstRows = (first ?? []) as { total_count: number | string }[];
    total = firstRows.length > 0 ? Number(firstRows[0].total_count) : 0;
  }

  if (rows.length === 0) {
    return { books: [] as Book[], total, hasMore: false };
  }

  const ids = rows.map((r) => r.id);
  const { data, error } = await supabase.from('books').select(columns).in('id', ids);
  if (error) throw new Error(error.message);

  const byId = new Map(((data ?? []) as unknown as Book[]).map((b) => [b.id, b]));
  const books = ids.map((id) => byId.get(id)).filter((b): b is Book => Boolean(b));

  return {
    books,
    total,
    hasMore: from + rows.length < total,
  };
}

/** Sections in use, for the filters. Empty when the list cannot be read, so the catalog still opens. */
export async function fetchSectionsCore(): Promise<string[]> {
  const { data, error } = await createSafeClient().rpc('book_sections');
  if (error) {
    console.warn('[books] book_sections failed:', error.message);
    return [];
  }
  return ((data ?? []) as { section: string }[]).map(({ section }) => section);
}

/**
 * Common category fetcher.
 */
export async function fetchCategoriesCore() {
  const supabase = createSafeClient();
  const { data, error } = await supabase
    .from('categories')
    .select('id, name, description, created_at')
    .order('name');
    
  if (error) throw new Error(error.message);
  return data || [];
}
