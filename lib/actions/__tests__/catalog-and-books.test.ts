import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createMockSupabaseClient, createMockQueryBuilder, type MockSupabaseClientHelper, type MockSupabaseQueryBuilder } from '@/test/mocks/supabase';

const mockRevalidateTag = vi.fn();
const mockRevalidatePath = vi.fn();
const mockLogAuditActivity = vi.fn().mockResolvedValue(undefined);
const mockFetchImage = vi.fn();
const mockScheduleCatalogImport = vi.fn();
const mockSharpToBuffer = vi.fn().mockResolvedValue(Buffer.from('webp-data'));
const mockSharp = vi.fn((..._args: unknown[]) => ({ webp: vi.fn(() => ({ toBuffer: mockSharpToBuffer })) }));

let serverClientHelper: MockSupabaseClientHelper;
let safeClientHelper: MockSupabaseClientHelper;
let adminClientHelper: MockSupabaseClientHelper;

vi.mock('next/cache', () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => serverClientHelper.client),
  createSafeClient: vi.fn(() => safeClientHelper.client),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => adminClientHelper.client),
}));

vi.mock('@/lib/audit', () => ({
  logAuditActivity: (...args: unknown[]) => mockLogAuditActivity(...args),
}));

vi.mock('@/lib/fetch-image', () => ({
  fetchImage: (...args: unknown[]) => mockFetchImage(...args),
}));

vi.mock('@/lib/catalog-import-scheduler', () => ({
  scheduleCatalogImport: (...args: unknown[]) => mockScheduleCatalogImport(...args),
}));

vi.mock('sharp', () => ({
  default: (...args: unknown[]) => mockSharp(...args),
}));

import { fetchBooksCore, fetchCategoriesCore } from '@/lib/actions/books-core';
import { assertStaffCatalogAccess } from '@/lib/actions/catalog/auth';
import { getCategories, getOrCreateCategoryByName } from '@/lib/actions/catalog/categories';
import { getBooks, createBook, updateBook, softDeleteBook, restoreBook } from '@/lib/actions/catalog/books';
import { addBookCopies, updateBookCopyStatus, getBookPublicDetails, getBookAdminDetails, recordCopyDisposition, updateCopyAcquisition, updateCopyDetails } from '@/lib/actions/catalog/copies';
import { libraryDate } from '@/lib/copy-acquisition';
import { getBooksForExport, batchImportBooks, lookupAndImportISBN } from '@/lib/actions/catalog/import-export';
import { fetchISBNDetails } from '@/lib/actions/isbn-lookup';
import { getPublicBooksCached, getPublicBookById, getCategoriesCached } from '@/lib/actions/public-catalog';
import * as catalogFacade from '@/lib/actions/catalog';

function setAuthUser(
  helper: MockSupabaseClientHelper,
  user: { id: string; email?: string; app_metadata?: Record<string, unknown> } | null,
  profile: { id: string; role: string; status: string; permissions?: Record<string, boolean> | null } | null
) {
  helper.auth.getUser.mockResolvedValue({
    data: { user },
    error: null,
  });
  if (profile) {
    helper.setTableResponse('profiles', profile, null);
  } else {
    helper.setTableResponse('profiles', null, { message: 'Profile not found' });
  }
}

function queueTableBuilders(
  helper: MockSupabaseClientHelper,
  table: string,
  builders: MockSupabaseQueryBuilder[]
) {
  const queue = [...builders];
  const fallback = helper.getTableBuilder(table);
  const prevImpl = helper.from.getMockImplementation();
  helper.from.mockImplementation((requestedTable: string) => {
    if (requestedTable === table) {
      return queue.shift() ?? fallback;
    }
    if (prevImpl) {
      return prevImpl(requestedTable);
    }
    return helper.getTableBuilder(requestedTable);
  });
}

describe('Catalog & Books Server Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    serverClientHelper = createMockSupabaseClient();
    safeClientHelper = createMockSupabaseClient();
    adminClientHelper = createMockSupabaseClient();
    vi.stubGlobal('fetch', vi.fn());
  });

  describe('Catalog Facade (lib/actions/catalog.ts)', () => {
    it('re-exports all modular catalog server actions', () => {
      expect(catalogFacade.getCategories).toBe(getCategories);
      expect(catalogFacade.getOrCreateCategoryByName).toBe(getOrCreateCategoryByName);
      expect(catalogFacade.getBooks).toBe(getBooks);
      expect(catalogFacade.createBook).toBe(createBook);
      expect(catalogFacade.updateBook).toBe(updateBook);
      expect(catalogFacade.softDeleteBook).toBe(softDeleteBook);
      expect(catalogFacade.restoreBook).toBe(restoreBook);
      expect(catalogFacade.updateBookCopyStatus).toBe(updateBookCopyStatus);
      expect(catalogFacade.addBookCopies).toBe(addBookCopies);
      expect(catalogFacade.getBookPublicDetails).toBe(getBookPublicDetails);
      expect(catalogFacade.getBookAdminDetails).toBe(getBookAdminDetails);
      expect(catalogFacade.getBooksForExport).toBe(getBooksForExport);
      expect(catalogFacade.batchImportBooks).toBe(batchImportBooks);
      expect(catalogFacade.lookupAndImportISBN).toBe(lookupAndImportISBN);
    });
  });

  describe('assertStaffCatalogAccess (lib/actions/catalog/auth.ts)', () => {
    it('throws Unauthorized when unauthenticated or when user is a student', async () => {
      setAuthUser(serverClientHelper, null, null);
      await expect(assertStaffCatalogAccess()).rejects.toThrow('Unauthorized');

      setAuthUser(
        serverClientHelper,
        { id: 'stu-1' },
        { id: 'stu-1', role: 'patron', status: 'ACTIVE' }
      );
      await expect(assertStaffCatalogAccess(true)).rejects.toThrow('Unauthorized');
    });

    it('denies library_staff without manage_inventory, allows when manage_inventory === true and allowAssistants is true', async () => {
      setAuthUser(
        serverClientHelper,
        { id: 'sa-1' },
        { id: 'sa-1', role: 'library_staff', status: 'ACTIVE', permissions: { manage_circulation: true } }
      );

      await expect(assertStaffCatalogAccess(false)).rejects.toThrow(
        'Access denied: Inventory management is restricted to authorized staff roles.'
      );
      await expect(assertStaffCatalogAccess(true)).rejects.toThrow(
        'Access denied: Inventory management is restricted to authorized staff roles.'
      );

      setAuthUser(
        serverClientHelper,
        { id: 'sa-1' },
        { id: 'sa-1', role: 'library_staff', status: 'ACTIVE', permissions: { manage_inventory: true } }
      );
      serverClientHelper.setTableResponse('books', { id: 'book-1', title: 'Admin Book' }, null);
      await expect(assertStaffCatalogAccess(false)).rejects.toThrow(
        'Access denied: Inventory management is restricted to authorized staff roles.'
      );
      const client = await assertStaffCatalogAccess(true);
      expect(client).toBe(serverClientHelper.client);
    });

    it('allows librarian and super_admin without allowAssistants', async () => {
      setAuthUser(
        serverClientHelper,
        { id: 'lib-1' },
        { id: 'lib-1', role: 'librarian', status: 'ACTIVE' }
      );
      expect(await assertStaffCatalogAccess()).toBe(serverClientHelper.client);

      setAuthUser(
        serverClientHelper,
        { id: 'sa-admin' },
        { id: 'sa-admin', role: 'super_admin', status: 'ACTIVE' }
      );
      expect(await assertStaffCatalogAccess()).toBe(serverClientHelper.client);
    });
  });

  describe('books-core (fetchBooksCore & fetchCategoriesCore)', () => {
    it('applies default filters, pagination, and computes hasMore', async () => {
      const books = [{ id: 'b1', title: 'Alpha' }, { id: 'b2', title: 'Beta' }];
      safeClientHelper.setTableResponse('books', books, null, 5);

      const res = await fetchBooksCore(
        { page: 1, pageSize: 2 },
        'id, title',
        safeClientHelper.client as never
      );

      const builder = safeClientHelper.getTableBuilder('books');
      expect(builder.select).toHaveBeenCalledWith('id, title', { count: 'exact' });
      expect(builder.eq).toHaveBeenCalledWith('is_active', true);
      expect(builder.order).toHaveBeenCalledWith('title', { ascending: true });
      expect(builder.range).toHaveBeenCalledWith(0, 1);
      expect(res).toEqual({ books, total: 5, hasMore: true });
    });

    it('uses title-only ilike for short (<3 char) queries and sanitized OR filter for longer queries', async () => {
      safeClientHelper.setTableResponse('books', [], null, 0);
      await fetchBooksCore({ query: 'ab' }, '*', safeClientHelper.client as never);
      const builder = safeClientHelper.getTableBuilder('books');
      expect(builder.or).toHaveBeenCalledWith('title.ilike.%ab%');
      expect(safeClientHelper.from).not.toHaveBeenCalledWith('book_copies');

      vi.clearAllMocks();
      safeClientHelper = createMockSupabaseClient();
      safeClientHelper.setTableResponse('books', [], null, 0);
      await fetchBooksCore(
        {
          query: 'Dr. Seuss (100%)',
          categoryId: 'cat-1,cat-2',
          section: 'Fiction',
          availableOnly: true,
          sortBy: 'author',
          sortOrder: 'desc',
          status: 'ARCHIVED',
        },
        '*',
        safeClientHelper.client as never
      );

      const b2 = safeClientHelper.getTableBuilder('books');
      expect(b2.eq).toHaveBeenCalledWith('is_active', false);
      expect(b2.or).toHaveBeenCalledWith(
        'title.ilike.%Dr_ Seuss _100__%,author.ilike.%Dr_ Seuss _100__%,isbn.ilike.%Dr_ Seuss _100__%,publisher.ilike.%Dr_ Seuss _100__%,dewey_decimal.ilike.Dr_ Seuss _100__%'
      );
      expect(b2.in).toHaveBeenCalledWith('category_id', ['cat-1', 'cat-2']);
      expect(b2.eq).toHaveBeenCalledWith('section', 'Fiction');
      expect(b2.gt).toHaveBeenCalledWith('available_copies', 0);
      expect(b2.order).toHaveBeenCalledWith('author', { ascending: false });
    });

    it('skips status filter when status is ALL and supports availability and created_at sorting', async () => {
      safeClientHelper.setTableResponse('books', [], null, 0);
      await fetchBooksCore(
        { status: 'ALL', categoryId: 'all', sortBy: 'availability', sortOrder: 'desc' },
        '*',
        safeClientHelper.client as never
      );
      const b1 = safeClientHelper.getTableBuilder('books');
      expect(b1.eq).not.toHaveBeenCalledWith('is_active', expect.anything());
      expect(b1.in).not.toHaveBeenCalled();
      expect(b1.order).toHaveBeenCalledWith('available_copies', { ascending: false });

      safeClientHelper = createMockSupabaseClient();
      safeClientHelper.setTableResponse('books', [], null, 0);
      await fetchBooksCore({ sortBy: 'created_at', sortOrder: 'desc' }, '*', safeClientHelper.client as never);
      expect(safeClientHelper.getTableBuilder('books').order).toHaveBeenCalledWith('created_at', { ascending: false });
    });

    it('uses search_book_ids RPC for relevance sort and preserves rank order', async () => {
      safeClientHelper.setRpcResponse(
        [
          { id: 'b2', total_count: 3 },
          { id: 'b1', total_count: 3 },
        ],
        null,
        'search_book_ids'
      );
      safeClientHelper.setTableResponse('books', [
        { id: 'b1', title: 'First Alpha' },
        { id: 'b2', title: 'Exact Match' },
      ]);

      const res = await fetchBooksCore(
        { query: 'Match', sortBy: 'relevance', page: 1, pageSize: 2, categoryId: 'c1', section: 'Ref', availableOnly: true },
        'id, title',
        safeClientHelper.client as never
      );

      expect(safeClientHelper.rpc).toHaveBeenCalledWith('search_book_ids', {
        p_query: 'Match',
        p_status: 'ACTIVE',
        p_category_ids: ['c1'],
        p_section: 'Ref',
        p_available_only: true,
        p_offset: 0,
        p_limit: 2,
      });
      expect(res.books.map((b) => b.id)).toEqual(['b2', 'b1']);
      expect(res.total).toBe(3);
      expect(res.hasMore).toBe(true);
    });

    it('handles empty page > 1 in relevance search by querying page 1 total_count', async () => {
      safeClientHelper.rpc
        .mockResolvedValueOnce({ data: [], error: null })
        .mockResolvedValueOnce({ data: [{ total_count: '4' }], error: null });

      const res = await fetchBooksCore(
        { query: 'Match', sortBy: 'relevance', page: 3, pageSize: 2 },
        '*',
        safeClientHelper.client as never
      );

      expect(safeClientHelper.rpc).toHaveBeenCalledTimes(2);
      expect(res).toEqual({ books: [], total: 4, hasMore: false });
    });

    it('falls back to plain search when search_book_ids RPC fails and throws on books query error', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      safeClientHelper.setRpcResponse(null, { message: 'function not found' }, 'search_book_ids');
      safeClientHelper.setTableResponse('books', [{ id: 'b1', title: 'Fallback' }], null, 1);

      const res = await fetchBooksCore(
        { query: 'Fallback', sortBy: 'relevance' },
        '*',
        safeClientHelper.client as never
      );

      expect(res.books).toHaveLength(1);
      expect(safeClientHelper.getTableBuilder('books').or).toHaveBeenCalled();
      warnSpy.mockRestore();

      safeClientHelper.setTableResponse('books', null, { message: 'DB failure' });
      await expect(
        fetchBooksCore({ query: 'abc' }, '*', safeClientHelper.client as never)
      ).rejects.toThrow('DB failure');
    });

    it('fetchCategoriesCore returns sorted categories and throws on error', async () => {
      const categories = [{ id: 'c1', name: 'Art' }];
      safeClientHelper.setTableResponse('categories', categories, null);

      expect(await fetchCategoriesCore()).toEqual(categories);
      expect(safeClientHelper.getTableBuilder('categories').order).toHaveBeenCalledWith('name');

      safeClientHelper.setTableResponse('categories', null, { message: 'Cat DB error' });
      await expect(fetchCategoriesCore()).rejects.toThrow('Cat DB error');
    });
  });

  describe('Categories Actions (lib/actions/catalog/categories.ts)', () => {
    it('getCategories fetches ordered categories and throws on error', async () => {
      const cats = [{ id: 'c1', name: 'Science', slug: 'science', is_active: true }];
      safeClientHelper.setTableResponse('categories', cats, null);

      expect(await getCategories()).toEqual(cats);

      safeClientHelper.setTableResponse('categories', null, { message: 'Category error' });
      await expect(getCategories()).rejects.toThrow('Category error');
    });

    it('getOrCreateCategoryByName returns null for blank names and returns existing ID if found', async () => {
      const mockClient = createMockSupabaseClient();
      expect(await getOrCreateCategoryByName(mockClient.client as never, '   ')).toBeNull();

      mockClient.setTableResponse('categories', { id: 'cat-existing' }, null);
      const id = await getOrCreateCategoryByName(mockClient.client as never, '  Computer Science ');
      expect(id).toBe('cat-existing');
      expect(mockClient.getTableBuilder('categories').insert).not.toHaveBeenCalled();
    });

    it('getOrCreateCategoryByName inserts new category with slug and revalidates tag', async () => {
      const mockClient = createMockSupabaseClient();
      const lookupBuilder = createMockQueryBuilder(null, null);
      const insertBuilder = createMockQueryBuilder({ id: 'cat-new' }, null);
      queueTableBuilders(mockClient, 'categories', [lookupBuilder, insertBuilder]);

      const id = await getOrCreateCategoryByName(mockClient.client as never, 'Sci-Fi & Fantasy');
      expect(id).toBe('cat-new');
      expect(insertBuilder.insert).toHaveBeenCalledWith([
        expect.objectContaining({
          name: 'Sci-Fi & Fantasy',
          slug: 'sci-fi-fantasy',
          is_active: true,
        }),
      ]);
      expect(mockRevalidateTag).toHaveBeenCalledWith('categories', 'max');
    });

    it('getOrCreateCategoryByName handles concurrent insert conflict via retry lookup and throws if retry misses', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const mockClient = createMockSupabaseClient();
      const b1 = createMockQueryBuilder(null, null);
      const b2 = createMockQueryBuilder(null, { message: 'duplicate key' });
      const b3 = createMockQueryBuilder({ id: 'cat-race' }, null);
      queueTableBuilders(mockClient, 'categories', [b1, b2, b3]);

      expect(await getOrCreateCategoryByName(mockClient.client as never, 'History')).toBe('cat-race');

      const mockClientFail = createMockSupabaseClient();
      queueTableBuilders(mockClientFail, 'categories', [
        createMockQueryBuilder(null, null),
        createMockQueryBuilder(null, { message: 'insert denied' }),
        createMockQueryBuilder(null, null),
      ]);
      await expect(
        getOrCreateCategoryByName(mockClientFail.client as never, 'History')
      ).rejects.toThrow('Failed to create category "History": insert denied');
      errSpy.mockRestore();
    });
  });

  describe('Books Actions (lib/actions/catalog/books.ts)', () => {
    const validBookData = {
      title: 'Clean Architecture',
      author: 'Robert C. Martin',
      isbn: '978-0134494166',
      is_active: true,
    };

    it('getBooks enforces staff access (including active library_staff) and maps sort modes', async () => {
      setAuthUser(serverClientHelper, { id: 'stu-1' }, { id: 'stu-1', role: 'patron', status: 'ACTIVE' });
      await expect(getBooks()).rejects.toThrow('Unauthorized');

      setAuthUser(
        serverClientHelper,
        { id: 'sa-1' },
        { id: 'sa-1', role: 'library_staff', status: 'ACTIVE', permissions: { manage_inventory: false } }
      );
      await expect(getBooks()).rejects.toThrow('Access denied');

      setAuthUser(
        serverClientHelper,
        { id: 'sa-1' },
        { id: 'sa-1', role: 'library_staff', status: 'ACTIVE', permissions: { manage_inventory: true } }
      );
      serverClientHelper.setTableResponse('books', { id: 'book-1', title: 'Admin Book' }, null);
      serverClientHelper.setTableResponse('books', [{ id: 'b1', title: 'Clean' }], null, 1);

      const res = await getBooks('', undefined, 2, 5, 'availability_desc', 'ARCHIVED');
      expect(res).toEqual({ data: [{ id: 'b1', title: 'Clean' }], count: 1 });
      const b = serverClientHelper.getTableBuilder('books');
      expect(b.eq).toHaveBeenCalledWith('is_active', false);
      expect(b.order).toHaveBeenCalledWith('available_copies', { ascending: false });
      expect(b.range).toHaveBeenCalledWith(5, 9);
    });

    it('orders filtered inventory by author and a unique tiebreaker before requesting the page', async () => {
      setAuthUser(
        serverClientHelper,
        { id: 'staff-1' },
        { id: 'staff-1', role: 'library_staff', status: 'ACTIVE', permissions: { manage_inventory: true } }
      );
      serverClientHelper.setTableResponse('books', [{ id: 'b2', title: 'Clean', author: 'Adams' }], null, 3);

      expect(await getBooks('Clean', 'category-1', 2, 1, 'author_desc', 'ARCHIVED')).toEqual({
        data: [{ id: 'b2', title: 'Clean', author: 'Adams' }],
        count: 3,
      });
      const books = serverClientHelper.getTableBuilder('books');
      expect(books.eq).toHaveBeenCalledWith('is_active', false);
      expect(books.in).toHaveBeenCalledWith('category_id', ['category-1']);
      expect(books.or).toHaveBeenCalledWith('title.ilike.%Clean%,author.ilike.%Clean%,isbn.ilike.%Clean%,publisher.ilike.%Clean%,dewey_decimal.ilike.Clean%');
      expect(books.order.mock.calls).toEqual([
        ['author', { ascending: false }],
        ['id', { ascending: false }],
      ]);
      expect(books.range).toHaveBeenCalledExactlyOnceWith(1, 1);
      expect(books.order.mock.invocationCallOrder.at(-1)).toBeLessThan(books.range.mock.invocationCallOrder[0]);
      expect(serverClientHelper.rpc).not.toHaveBeenCalled();
    });

    it('staff search also finds an exact accession number, and filters by section and shelf', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      serverClientHelper.setTableResponse('books', [], null, 0);
      serverClientHelper.setTableResponse('book_copies', [{ book_id: 'book-9' }]);
      await getBooks('6367A', undefined, 1, 12, 'title_asc', 'ACTIVE', { section: 'Reference', location: '12_c' });
      expect(serverClientHelper.getTableBuilder('book_copies').ilike).toHaveBeenCalledWith('accession_number', '6367A');
      const books = serverClientHelper.getTableBuilder('books');
      expect(books.or).toHaveBeenCalledWith(expect.stringMatching(/,id\.eq\.book-9$/));
      expect(books.eq).toHaveBeenCalledWith('section', 'Reference');
      expect(books.ilike).toHaveBeenCalledWith('location', '12\\_c');

      // Ranked search has no shelf filter, so it is not used with one.
      await getBooks('6367A', undefined, 1, 12, 'relevance', 'ACTIVE', { location: '12-C' });
      expect(serverClientHelper.rpc).not.toHaveBeenCalled();
    });

    it('createBook validates inputs and enforces RBAC', async () => {
      setAuthUser(serverClientHelper, null, null);
      expect(await createBook({ bookData: validBookData, copiesCount: 1 })).toEqual({
        success: false,
        error: 'Authentication required',
      });

      setAuthUser(serverClientHelper, { id: 'sa-1' }, { id: 'sa-1', role: 'library_staff', status: 'ACTIVE' });
      expect(await createBook({ bookData: validBookData, copiesCount: 1 })).toEqual({
        success: false,
        error: 'Unauthorized access',
      });

      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const badValidation = await createBook({
        bookData: { title: '', author: '', isbn: 'INVALID@ISBN', is_active: true },
        copiesCount: -1,
      });
      expect(badValidation.success).toBe(false);
      if (!badValidation.success) {
        expect(badValidation.error).toBe('Validation failed');
        expect(badValidation.validationErrors).toBeDefined();
      }
    });

    it('createBook creates book and physical copies, refreshes record, logs audit, and revalidates', async () => {
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      const insertBookBuilder = createMockQueryBuilder({ id: 'book-1', title: 'Clean Architecture' }, null);
      const refreshBookBuilder = createMockQueryBuilder(
        { id: 'book-1', title: 'Clean Architecture', categories: { name: 'CS' } },
        null
      );
      queueTableBuilders(serverClientHelper, 'books', [insertBookBuilder, refreshBookBuilder]);
      serverClientHelper.setTableResponse('book_copies', null, null);

      const res = await createBook({ bookData: validBookData, copiesCount: 3 });

      expect(res.success).toBe(true);
      expect(res.data).toEqual({ id: 'book-1', title: 'Clean Architecture', categories: { name: 'CS' } });
      expect(serverClientHelper.getTableBuilder('book_copies').insert).toHaveBeenCalledWith([
        { book_id: 'book-1', status: 'AVAILABLE' },
        { book_id: 'book-1', status: 'AVAILABLE' },
        { book_id: 'book-1', status: 'AVAILABLE' },
      ]);
      expect(mockRevalidateTag).toHaveBeenCalledWith('catalog', 'max');
      expect(mockRevalidateTag).toHaveBeenCalledWith('books', 'max');
      expect(mockRevalidateTag).toHaveBeenCalledWith('public-books', 'max');
      // The database trigger records these inserts (test/db-audit-coverage.test.ts); a second entry would repeat them.
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      infoSpy.mockRestore();
    });

    it('createBook rolls back book record if copy creation fails', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      const insertBookBuilder = createMockQueryBuilder({ id: 'book-rollback' }, null);
      const deleteBookBuilder = createMockQueryBuilder(null, null);
      queueTableBuilders(serverClientHelper, 'books', [insertBookBuilder, deleteBookBuilder]);
      serverClientHelper.setTableResponse('book_copies', null, { message: 'Copy insert error' });

      const res = await createBook({ bookData: validBookData, copiesCount: 2 });

      expect(res).toEqual({
        success: false,
        error: 'Failed to initialize book copies. Transaction rolled back.',
      });
      expect(deleteBookBuilder.delete).toHaveBeenCalled();
      expect(deleteBookBuilder.eq).toHaveBeenCalledWith('id', 'book-rollback');
      errSpy.mockRestore();
    });

    it('updateBook updates fields, revalidates tags, and handles DB error', async () => {
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setAuthUser(serverClientHelper, { id: 'sa-admin' }, { id: 'sa-admin', role: 'super_admin', status: 'ACTIVE' });

      const updateBookBuilder = createMockQueryBuilder({ id: 'book-1', title: 'New Title' }, null);
      queueTableBuilders(serverClientHelper, 'books', [updateBookBuilder]);

      const res = await updateBook({ id: 'book-1', bookData: { title: 'New Title' } });
      expect(res.success).toBe(true);
      expect(res.data).toEqual({ id: 'book-1', title: 'New Title' });
      expect(mockRevalidateTag).toHaveBeenCalledWith('catalog', 'max');
      expect(mockRevalidateTag).toHaveBeenCalledWith('public-books', 'max');
      expect(mockRevalidateTag).toHaveBeenCalledWith('book-book-1', 'max');

      queueTableBuilders(serverClientHelper, 'books', [
        createMockQueryBuilder(null, { message: 'Update failed' }),
      ]);
      const failRes = await updateBook({ id: 'book-1', bookData: { title: 'Fail' } });
      expect(failRes).toEqual({ success: false, error: 'Update failed' });
      infoSpy.mockRestore();
      errSpy.mockRestore();
    });

    it('updateBook never fills in is_active, so editing an archived title keeps it archived', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const updateBookBuilder = createMockQueryBuilder({ id: 'book-1', title: 'Edited', is_active: false }, null);
      queueTableBuilders(serverClientHelper, 'books', [updateBookBuilder]);

      const res = await updateBook({ id: 'book-1', bookData: { title: 'Edited', author: 'A. Author', isbn: null } });
      expect(res.success).toBe(true);
      const sent = updateBookBuilder.update.mock.calls[0][0];
      expect(sent).toEqual({ title: 'Edited', author: 'A. Author', isbn: null });
      expect(sent).not.toHaveProperty('is_active');

      // Archive and restore can still set it on purpose.
      const archiveBuilder = createMockQueryBuilder({ id: 'book-1', is_active: false }, null);
      queueTableBuilders(serverClientHelper, 'books', [archiveBuilder]);
      expect((await updateBook({ id: 'book-1', bookData: { is_active: false } })).success).toBe(true);
      expect(archiveBuilder.update).toHaveBeenCalledWith({ is_active: false });
    });

    it('updateBook saves the fiction mark only when given, so other edits keep the borrowing period', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const markBuilder = createMockQueryBuilder({ id: 'book-1', is_fiction: true }, null);
      queueTableBuilders(serverClientHelper, 'books', [markBuilder]);
      expect((await updateBook({ id: 'book-1', bookData: { is_fiction: true } })).success).toBe(true);
      expect(markBuilder.update).toHaveBeenCalledWith({ is_fiction: true });

      const titleBuilder = createMockQueryBuilder({ id: 'book-1', title: 'Renamed' }, null);
      queueTableBuilders(serverClientHelper, 'books', [titleBuilder]);
      expect((await updateBook({ id: 'book-1', bookData: { title: 'Renamed' } })).success).toBe(true);
      expect(titleBuilder.update.mock.calls[0][0]).not.toHaveProperty('is_fiction');

      const bad = await updateBook({ id: 'book-1', bookData: { is_fiction: 'yes' as unknown as boolean } });
      expect(bad.success).toBe(false);
    });

    it('updateBook refuses a fiction change from a patron', async () => {
      setAuthUser(serverClientHelper, { id: 'stu-1' }, { id: 'stu-1', role: 'patron', status: 'ACTIVE' });
      const res = await updateBook({ id: 'book-1', bookData: { is_fiction: true } });
      expect(res.success).toBe(false);
    });

    it('updateBook accepts titles up to 500 characters, like the register import', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      queueTableBuilders(serverClientHelper, 'books', [createMockQueryBuilder({ id: 'book-1' }, null)]);
      expect((await updateBook({ id: 'book-1', bookData: { title: 'T'.repeat(500) } })).success).toBe(true);

      const tooLong = await updateBook({ id: 'book-1', bookData: { title: 'T'.repeat(501) } });
      expect(tooLong.success).toBe(false);
      if (!tooLong.success) expect(tooLong.validationErrors?.['bookData.title']?.[0]).toBe('Title must be 500 characters or fewer');
    });

    it('createBook requires a complete ISBN; a wrong check digit is still allowed', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      for (const isbn of ['1', '12-3', '978013449416']) {
        const res = await createBook({ bookData: { title: 'T', author: 'A', isbn, is_active: true }, copiesCount: 0 });
        expect(res.success).toBe(false);
        if (!res.success) expect(res.validationErrors?.['bookData.isbn']?.[0]).toBe('ISBN must have 10 or 13 digits (the last may be X).');
      }

      for (const isbn of ['978-0-13-449416-6', '9780134494160', '0-306-40615-X', null, '']) {
        queueTableBuilders(serverClientHelper, 'books', [
          createMockQueryBuilder({ id: 'book-ok', title: 'T' }, null),
          createMockQueryBuilder({ id: 'book-ok', title: 'T' }, null),
        ]);
        const res = await createBook({ bookData: { title: 'T', author: 'A', isbn, is_active: true }, copiesCount: 0 });
        expect(res.success).toBe(true);
      }
    });

    it('updateBook checks only a changed ISBN, so a title with an older short ISBN can still be saved', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      // Unchanged short ISBN: read, compared, saved.
      const readOld = createMockQueryBuilder({ isbn: '12345' }, null);
      const save = createMockQueryBuilder({ id: 'book-1', isbn: '12345' }, null);
      queueTableBuilders(serverClientHelper, 'books', [readOld, save]);
      expect((await updateBook({ id: 'book-1', bookData: { title: 'Kept', isbn: '12345' } })).success).toBe(true);
      expect(save.update).toHaveBeenCalledWith({ title: 'Kept', isbn: '12345' });

      // Changed to an incomplete ISBN: refused before saving.
      const readOther = createMockQueryBuilder({ isbn: '9780134494166' }, null);
      const notSaved = createMockQueryBuilder(null, null);
      queueTableBuilders(serverClientHelper, 'books', [readOther, notSaved]);
      expect(await updateBook({ id: 'book-1', bookData: { isbn: '12345' } })).toEqual({
        success: false,
        error: 'ISBN must have 10 or 13 digits (the last may be X).',
      });
      expect(notSaved.update).not.toHaveBeenCalled();
    });

    it('softDeleteBook blocks deletion when copies are BORROWED or reservations are ACTIVE/READY', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      serverClientHelper.setTableResponse('book_copies', null, null, 2);
      const borrowedRes = await softDeleteBook('book-1');
      expect(borrowedRes).toEqual({
        success: false,
        error: 'Cannot archive this title: some of its copies are still borrowed.',
      });

      serverClientHelper.setTableResponse('book_copies', null, null, 0);
      serverClientHelper.setTableResponse('reservations', null, null, 1);
      const reservedRes = await softDeleteBook('book-1');
      expect(reservedRes).toEqual({
        success: false,
        error: 'Cannot archive this title: it has active or ready holds.',
      });
      errSpy.mockRestore();
    });

    it('softDeleteBook archives book when clear, and restoreBook reactivates it', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      serverClientHelper.setTableResponse('book_copies', null, null, 0);
      serverClientHelper.setTableResponse('reservations', null, null, 0);
      serverClientHelper.setTableResponse('books', { id: 'book-1', title: 'Archived Book', is_active: false }, null);

      const delRes = await softDeleteBook('book-1');
      expect(delRes.success).toBe(true);
      expect(serverClientHelper.getTableBuilder('books').update).toHaveBeenCalledWith({ is_active: false });

      serverClientHelper.setTableResponse('books', { id: 'book-1', title: 'Archived Book', is_active: true }, null);
      const restoreRes = await restoreBook('book-1');
      expect(restoreRes.success).toBe(true);
      expect(serverClientHelper.getTableBuilder('books').update).toHaveBeenCalledWith({ is_active: true });
      warnSpy.mockRestore();
      infoSpy.mockRestore();
    });
  });

  describe('Copies Actions (lib/actions/catalog/copies.ts)', () => {
    it('addBookCopies enforces role, copy count bounds (1-50), and inserts AVAILABLE copies', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      const invalidCount = await addBookCopies({ bookId: 'book-1', copiesCount: 51 });
      expect(invalidCount.success).toBe(false);
      expect(invalidCount.error).toBe('Validation failed');

      serverClientHelper.setTableResponse('book_copies', null, null);
      const ok = await addBookCopies({ bookId: 'book-1', copiesCount: 2 });
      expect(ok).toEqual({ success: true, data: null });
      expect(serverClientHelper.getTableBuilder('book_copies').insert).toHaveBeenCalledWith([
        { book_id: 'book-1', status: 'AVAILABLE' },
        { book_id: 'book-1', status: 'AVAILABLE' },
      ]);
      expect(mockRevalidatePath).toHaveBeenCalledWith('/inventory');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/student-catalog/book-1');
      expect(mockLogAuditActivity).not.toHaveBeenCalled(); // recorded by the database trigger

      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      serverClientHelper.setTableResponse('book_copies', null, { message: 'DB err' });
      const errRes = await addBookCopies({ bookId: 'book-1', copiesCount: 1 });
      expect(errRes).toEqual({ success: false, error: 'Failed to add book copies.' });
      errSpy.mockRestore();
    });

    it('updateBookCopyStatus prevents modifying RESERVED copies and prevents non-LOST updates on BORROWED copies', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      // Invalid status enum (BORROWED is not directly settable)
      const enumErr = await updateBookCopyStatus({ id: 'copy-1', status: 'BORROWED' });
      expect(enumErr.success).toBe(false);
      expect(enumErr.error).toBe('Validation failed');

      // RESERVED copy cannot be changed here
      serverClientHelper.setTableResponse('book_copies', { status: 'RESERVED' }, null);
      expect(await updateBookCopyStatus({ id: 'copy-1', status: 'MAINTENANCE' })).toEqual({
        success: false,
        error: 'This copy is on hold for a student. Cancel the hold or check it out first.',
      });

      // BORROWED copy cannot be set to MAINTENANCE or AVAILABLE
      serverClientHelper.setTableResponse('book_copies', { status: 'BORROWED' }, null);
      expect(await updateBookCopyStatus({ id: 'copy-1', status: 'MAINTENANCE' })).toEqual({
        success: false,
        error: 'This copy is borrowed. Use Return first.',
      });

      serverClientHelper.setTableResponse('book_copies', { status: 'BORROWED' }, null);
      expect(await updateBookCopyStatus({ id: 'copy-1', status: 'AVAILABLE' })).toEqual({
        success: false,
        error: 'This copy is borrowed. Use Return first.',
      });
      errSpy.mockRestore();
    });

    it('updateBookCopyStatus allows marking BORROWED copy as LOST and transitions active/overdue borrows to LOST', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      adminClientHelper.setRpcResponse({ id: 'copy-1', bookId: 'book-1', status: 'LOST', queueWaiting: false }, null, 'change_book_copy_lifecycle');
      serverClientHelper.setTableResponse('book_copies', { id: 'copy-1', book_id: 'book-1', status: 'LOST' }, null);

      const res = await updateBookCopyStatus({ id: 'copy-1', status: 'LOST' });

      expect(res).toEqual({
        success: true,
        data: { id: 'copy-1', book_id: 'book-1', status: 'LOST' },
      });
      expect(adminClientHelper.rpc).toHaveBeenCalledWith('change_book_copy_lifecycle', {
        p_actor: 'lib-1', p_copy_id: 'copy-1', p_change: { status: 'LOST', occurredOn: libraryDate() },
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
    });

    it('saves acquisition and disposition only for authorized active staff and validates the change', async () => {
      const disposition = { id: 'copy-1', status: 'SOLD', occurredOn: '2024-02-29', saleAmount: '0.50' };
      const acquisition = { method: 'DONATED', acquiredOn: '2024-02-01', purchasePrice: null };
      setAuthUser(serverClientHelper, { id: 'staff-1' }, { id: 'staff-1', role: 'library_staff', status: 'ACTIVE', permissions: { manage_inventory: true } });
      expect(await recordCopyDisposition(disposition)).toEqual({ success: false, error: 'Unauthorized access' });
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'PENDING' });
      expect(await updateCopyAcquisition({ id: 'copy-1', acquisition })).toMatchObject({ success: false });
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      expect(await recordCopyDisposition({ ...disposition, saleAmount: '-1' })).toMatchObject({ success: false, validationErrors: { saleAmount: expect.any(Array) } });
      expect(adminClientHelper.rpc).not.toHaveBeenCalled();
      adminClientHelper.setRpcResponse({ id: 'copy-1', bookId: 'book-1', status: 'AVAILABLE', queueWaiting: false }, null, 'change_book_copy_lifecycle');
      expect(await updateCopyAcquisition({ id: 'copy-1', acquisition })).toMatchObject({ success: true });
      expect(adminClientHelper.rpc).toHaveBeenCalledWith('change_book_copy_lifecycle', {
        p_actor: 'lib-1', p_copy_id: 'copy-1', p_change: { acquisition },
      });
      adminClientHelper.setRpcResponse({ id: 'copy-1', bookId: 'book-1', status: 'SOLD', queueWaiting: false }, null, 'change_book_copy_lifecycle');
      expect(await recordCopyDisposition(disposition)).toMatchObject({ success: true, data: { status: 'SOLD' } });
      expect(mockRevalidatePath).toHaveBeenCalledWith('/student-catalog/book-1');
    });

    it('adds a received batch with its per-copy acquisition and a discoverable audit summary', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const acquisition = { method: 'PURCHASED', acquiredOn: '2024-02-29', purchasePrice: '15.25' };
      adminClientHelper.setRpcResponse([{ id: 'copy-1' }, { id: 'copy-2' }], null, 'create_book_copy_batch');
      expect(await addBookCopies({ bookId: 'book-1', copiesCount: 2, acquisition })).toEqual({ success: true, data: null });
      expect(adminClientHelper.rpc).toHaveBeenCalledWith('create_book_copy_batch', {
        p_copies: [{ book_id: 'book-1', acquisition }, { book_id: 'book-1', acquisition }],
      });
      expect(mockLogAuditActivity).toHaveBeenCalledWith('lib-1', 'book_copy', null, 'create',
        expect.any(String), { book_id: 'book-1', copiesCount: 2, copyIds: ['copy-1', 'copy-2'], acquisition }, null, null);
    });

    it('numbers a batch from the first accession number, keeps leading zeros and refuses bad or used numbers', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      adminClientHelper.setRpcResponse([{ id: 'copy-1' }, { id: 'copy-2' }, { id: 'copy-3' }], null, 'create_book_copy_batch');
      expect(await addBookCopies({ bookId: 'book-1', copiesCount: 3, firstAccession: ' 0098 ' })).toEqual({ success: true, data: null });
      expect(adminClientHelper.rpc).toHaveBeenCalledWith('create_book_copy_batch', {
        p_copies: ['0098', '0099', '0100'].map((accession_number) => ({ book_id: 'book-1', accession_number })),
      });
      expect(mockLogAuditActivity).toHaveBeenCalledWith('lib-1', 'book_copy', null, 'create',
        expect.any(String), expect.objectContaining({ accessions: ['0098', '0099', '0100'] }), null, null);

      adminClientHelper.rpc.mockClear();
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await addBookCopies({ bookId: 'book-1', copiesCount: 1, firstAccession: 'ACC-900001' })).toMatchObject({ success: false, error: 'Validation failed' });
      expect(await addBookCopies({ bookId: 'book-1', copiesCount: 1, firstAccession: '12 34' })).toMatchObject({ success: false, error: 'Validation failed' });
      expect(await addBookCopies({ bookId: 'book-1', copiesCount: 2, firstAccession: '6367a' })).toMatchObject({ success: false, error: expect.stringContaining('digits only') });
      expect(adminClientHelper.rpc).not.toHaveBeenCalled();

      adminClientHelper.setRpcResponse(null, { code: '23505', message: 'duplicate key' }, 'create_book_copy_batch');
      expect(await addBookCopies({ bookId: 'book-1', copiesCount: 1, firstAccession: '6367a' })).toMatchObject({
        success: false, error: 'That accession number is already used by another copy. Nothing was saved.',
      });
      errSpy.mockRestore();
    });

    it('corrects one copy, for managers only, leaving the audit entry to the database trigger', async () => {
      const details = { id: 'copy-1', accession_number: '4622', section: 'Reference', location: ' ', call_number: null, author_number: null };
      const before = { book_id: 'book-1', accession_number: '4621', section: null, location: 'A1', call_number: null, author_number: null };
      const after = { ...before, accession_number: '4622', section: 'Reference', location: null };
      setAuthUser(serverClientHelper, { id: 'staff-1' }, { id: 'staff-1', role: 'library_staff', status: 'ACTIVE', permissions: { manage_inventory: true } });
      expect(await updateCopyDetails(details)).toEqual({ success: false, error: 'Unauthorized access' });

      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const update = createMockQueryBuilder(after, null);
      queueTableBuilders(serverClientHelper, 'book_copies', [createMockQueryBuilder(before, null), update]);
      expect(await updateCopyDetails(details)).toMatchObject({ success: true });
      expect(update.update).toHaveBeenCalledWith({ accession_number: '4622', section: 'Reference', location: null, call_number: null, author_number: null });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockRevalidatePath).toHaveBeenCalledWith('/student-catalog/book-1');

      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const taken = createMockQueryBuilder(null, { code: '23505', message: 'duplicate key' });
      queueTableBuilders(serverClientHelper, 'book_copies', [createMockQueryBuilder(before, null), taken]);
      expect(await updateCopyDetails(details)).toMatchObject({ success: false, error: expect.stringContaining('already used') });
      queueTableBuilders(serverClientHelper, 'book_copies', [createMockQueryBuilder(null, { message: 'no rows' })]);
      expect(await updateCopyDetails(details)).toMatchObject({ success: false, error: 'Copy not found.' });

      const untouched = createMockQueryBuilder(null, null);
      queueTableBuilders(serverClientHelper, 'book_copies', [createMockQueryBuilder(before, null), untouched]);
      expect(await updateCopyDetails({ ...details, accession_number: 'acc-5' })).toMatchObject({ success: false, error: expect.stringContaining('ACC-') });
      expect(untouched.update).not.toHaveBeenCalled();
      const demo = { ...before, accession_number: 'ACC-000001' };
      queueTableBuilders(serverClientHelper, 'book_copies', [createMockQueryBuilder(demo, null), createMockQueryBuilder(demo, null)]);
      expect(await updateCopyDetails({ ...details, accession_number: 'ACC-000001' })).toMatchObject({ success: true });
      errSpy.mockRestore();
    });

    it('updateBookCopyStatus refuses LOST -> AVAILABLE while a lost borrow is open, and allows it once none is', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      queueTableBuilders(serverClientHelper, 'book_copies', [createMockQueryBuilder({ status: 'LOST' }, null)]);
      serverClientHelper.setTableResponse('borrowing_records', [{ id: 'borrow-1' }], null);
      expect(await updateBookCopyStatus({ id: 'copy-1', status: 'AVAILABLE' })).toEqual({
        success: false,
        error: 'This copy is still marked lost on an open borrowing record. Scan it at the return desk to close the record.',
      });
      expect(adminClientHelper.rpc).not.toHaveBeenCalledWith('recover_book_copy', expect.anything());
      const borrowBuilder = serverClientHelper.getTableBuilder('borrowing_records');
      expect(borrowBuilder.eq).toHaveBeenCalledWith('status', 'LOST');
      expect(borrowBuilder.is).toHaveBeenCalledWith('returned_at', null);

      // No open borrow (e.g. marked lost from the shelf): allowed
      queueTableBuilders(serverClientHelper, 'book_copies', [
        createMockQueryBuilder({ status: 'LOST' }, null),
        createMockQueryBuilder({ id: 'copy-1', book_id: 'book-1', status: 'AVAILABLE' }, null),
      ]);
      serverClientHelper.setTableResponse('borrowing_records', [], null);
      adminClientHelper.setRpcResponse(null, null, 'recover_book_copy');
      expect((await updateBookCopyStatus({ id: 'copy-1', status: 'AVAILABLE' })).success).toBe(true);
      expect(adminClientHelper.rpc).toHaveBeenCalledWith('recover_book_copy', { p_copy_id: 'copy-1', p_expected_status: 'LOST' });
      errSpy.mockRestore();
    });

    it('updateBookCopyStatus requests a locked recovery for maintenance and handles an optimistic lock failure', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      const fetchCurrent = createMockQueryBuilder({ status: 'MAINTENANCE' }, null);
      const fetchUpdated = createMockQueryBuilder({ id: 'copy-1', book_id: 'book-1', status: 'AVAILABLE' }, null);
      queueTableBuilders(serverClientHelper, 'book_copies', [fetchCurrent, fetchUpdated]);
      adminClientHelper.setRpcResponse(null, null, 'recover_book_copy');

      const res = await updateBookCopyStatus({ id: 'copy-1', status: 'AVAILABLE' });
      expect(res.success).toBe(true);
      expect(adminClientHelper.rpc).toHaveBeenCalledWith('recover_book_copy', { p_copy_id: 'copy-1', p_expected_status: 'MAINTENANCE' });
      expect(mockLogAuditActivity).toHaveBeenCalledWith('lib-1', 'book_copy', 'copy-1', 'update_status', expect.any(String),
        { book_id: 'book-1', book_copy_id: 'copy-1' }, { status: 'MAINTENANCE' }, { status: 'AVAILABLE' });

      // Optimistic lock mismatch when setting MAINTENANCE
      queueTableBuilders(serverClientHelper, 'book_copies', [
        createMockQueryBuilder({ status: 'AVAILABLE' }, null),
        createMockQueryBuilder([], null),
      ]);
      const raceRes = await updateBookCopyStatus({ id: 'copy-1', status: 'MAINTENANCE' });
      expect(raceRes).toEqual({
        success: false,
        error: 'The copy changed while you were editing. Refresh and try again.',
      });
      errSpy.mockRestore();
    });

    it('getBookPublicDetails merges public book info and user availability status', async () => {
      const book = { id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', title: 'Public Book' };
      safeClientHelper.setTableResponse('books', book, null);
      serverClientHelper.auth.getUser.mockResolvedValue({ data: { user: { id: 'stu-1' } }, error: null });
      serverClientHelper.setRpcResponse('2026-12-01T00:00:00Z', null, 'get_next_due_date');
      serverClientHelper.setTableResponse(
        'reservations',
        { id: 'res-1', status: 'READY', hold_expires_at: '2026-12-02T00:00:00Z', queue_position: 1 },
        null
      );

      serverClientHelper.setTableResponse('book_copies', null, null, 2);

      const res = await getBookPublicDetails('7c9e6679-7425-40de-944b-e07fc1f90ae7');
      expect(res.book).toEqual(book);
      expect(res.availability).toEqual({
        nextAvailableDate: '2026-12-02T00:00:00Z',
        hasReservation: true,
        isReady: true,
        queuePosition: null,
        holdExpiresAt: '2026-12-02T00:00:00Z',
        reservationId: 'res-1',
        outOfServiceCount: 2,
      });
      // The modal needs description and DDC (P3-CAT-017); maintenance/lost copies are counted (P3-CAT-019)
      expect(safeClientHelper.getTableBuilder('books').select).toHaveBeenCalledWith(expect.stringContaining('description, dewey_decimal'));
      const copyCount = serverClientHelper.getTableBuilder('book_copies');
      expect(copyCount.eq).toHaveBeenCalledWith('book_id', '7c9e6679-7425-40de-944b-e07fc1f90ae7');
      expect(copyCount.in).toHaveBeenCalledWith('status', ['MAINTENANCE', 'LOST']);

      // Archived book is hidden for students, visible to staff via fallback query, and propagates DB error
      safeClientHelper.setTableResponse('books', null, null);
      setAuthUser(serverClientHelper, { id: 'stu-1' }, { id: 'stu-1', role: 'patron', status: 'ACTIVE' });
      const studentArchived = await getBookPublicDetails('book-archived');
      expect(studentArchived.book).toBeNull();

      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const archivedBook = { id: 'book-archived', title: 'Archived Title' };
      serverClientHelper.setTableResponse('books', archivedBook, null);
      const staffArchived = await getBookPublicDetails('book-archived');
      expect(staffArchived.book).toEqual(archivedBook);

      serverClientHelper.setTableResponse('books', null, { message: 'Archived lookup error' });
      await expect(getBookPublicDetails('book-archived')).rejects.toThrow('Archived lookup error');
    });

    it('getBookAdminDetails enforces staff access and normalizes active reservations onto copies', async () => {
      setAuthUser(serverClientHelper, { id: 'stu-1' }, { id: 'stu-1', role: 'patron', status: 'ACTIVE' });
      await expect(getBookAdminDetails('book-1')).rejects.toThrow('Unauthorized');

      setAuthUser(
        serverClientHelper,
        { id: 'sa-1' },
        { id: 'sa-1', role: 'library_staff', status: 'ACTIVE', permissions: { manage_inventory: true } }
      );
      serverClientHelper.setTableResponse('books', { id: 'book-1', title: 'Admin Book' }, null);
      serverClientHelper.setTableResponse('book_copies', [
        {
          id: 'copy-1',
          book_id: 'book-1',
          status: 'RESERVED',
          condition: 'GOOD',
          qr_string: 'QR-1',
          created_at: '2026-01-01',
          reservations: [
            { id: 'r-old', status: 'CANCELLED', queue_position: 1, hold_expires_at: '', profiles: null },
            { id: 'r-ready', status: 'READY', queue_position: 1, hold_expires_at: '2026-12-02', profiles: { full_name: 'Alice' } },
          ],
        },
        {
          id: 'copy-2',
          book_id: 'book-1',
          status: 'AVAILABLE',
          condition: 'GOOD',
          qr_string: 'QR-2',
          created_at: '2026-01-01',
          reservations: [],
        },
      ]);
      serverClientHelper.setTableResponse('reservations', [{ id: 'r-ready', status: 'READY' }]);

      const details = await getBookAdminDetails('book-1');
      expect(details.book?.id).toBe('book-1');
      expect(serverClientHelper.getTableBuilder('book_copies').select).toHaveBeenCalledWith(expect.stringContaining('accession_number'));
      expect(details.copies[0].reservation).toEqual({
        id: 'r-ready',
        status: 'READY',
        queue_position: 1,
        hold_expires_at: '2026-12-02',
        profiles: { full_name: 'Alice' },
      });
      expect(details.copies[1].reservation).toBeNull();
      expect(details.queue).toEqual([{ id: 'r-ready', status: 'READY' }]);
      expect(details.copies[0]).not.toHaveProperty('lifecycle');
      expect(adminClientHelper.from).not.toHaveBeenCalledWith('book_copy_lifecycle');

      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      adminClientHelper.setTableResponse('book_copy_lifecycle', [{
        copy_id: 'copy-1', acquisition_method: 'PURCHASED', acquired_on: '2024-02-29',
        purchase_price: 125, disposition_on: null, sale_amount: null, last_lost_on: null,
      }]);
      const managerDetails = await getBookAdminDetails('book-1');
      expect(managerDetails.copies[0].lifecycle).toMatchObject({ acquisition_method: 'PURCHASED', purchase_price: 125 });
      expect(managerDetails.copies[1].lifecycle).toBeNull();

      serverClientHelper.setTableResponse('books', null, { message: 'Not found' });
      await expect(getBookAdminDetails('book-missing')).rejects.toThrow('Not found');

      serverClientHelper.setTableResponse('books', null, null);
      await expect(getBookAdminDetails('book-missing')).resolves.toEqual({ book: null, copies: [], queue: [] });
    });
  });

  describe('Import / Export Actions (lib/actions/catalog/import-export.ts)', () => {
    it('getBooksForExport enforces librarian/super_admin access and returns books', async () => {
      setAuthUser(serverClientHelper, { id: 'sa-1' }, { id: 'sa-1', role: 'library_staff', status: 'ACTIVE' });
      await expect(getBooksForExport()).rejects.toThrow('Access denied');

      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const exported = [{ id: 'b1', title: 'Book 1' }];
      serverClientHelper.setTableResponse('books', exported, null);
      expect(await getBooksForExport()).toEqual(exported);

      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      serverClientHelper.setTableResponse('books', null, { message: 'Export failed' });
      await expect(getBooksForExport()).rejects.toThrow('Failed to fetch books for export: Export failed');
      errSpy.mockRestore();
    });

    it.each([['title_desc', 'title'], ['author_desc', 'author']])('getBooksForExport applies filters and the %s sort', async (sort, column) => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const filtered = [{ id: 'b2', title: 'Clean Architecture' }];
      serverClientHelper.setTableResponse('books', filtered, null);

      const res = await getBooksForExport({
        query: 'Clean',
        categoryId: 'cat-1,cat-2',
        status: 'ARCHIVED',
        sort,
      });

      expect(res).toEqual(filtered);
      const booksBuilder = serverClientHelper.getTableBuilder('books');
      expect(booksBuilder.eq).toHaveBeenCalledWith('is_active', false);
      expect(booksBuilder.or).toHaveBeenCalledWith(expect.stringContaining('title.ilike.%Clean%'));
      expect(booksBuilder.in).toHaveBeenCalledWith('category_id', ['cat-1', 'cat-2']);
      expect(booksBuilder.order.mock.calls).toEqual([
        [column, { ascending: false }],
        ['id', { ascending: false }],
      ]);
    });

    it('batchImportBooks rejects > 500 rows and propagates initial duplicate-check DB errors', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const oversized = Array.from({ length: 501 }, (_, i) => ({ title: `Book ${i}`, author: 'Author' }));
      await expect(batchImportBooks(oversized)).rejects.toThrow('Maximum batch size is 500 rows per import.');

      serverClientHelper.setTableResponse('books', null, { message: 'Prep failed' });
      await expect(batchImportBooks([{ title: 'A', author: 'B' }])).rejects.toThrow(
        'Failed to perform duplicate check database prep: Prep failed'
      );
    });

    it('batchImportBooks skips invalid rows, handles duplicates (skip vs addCopiesToDuplicates), caps stock at 50, creates categories, and logs audit', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      serverClientHelper.setTableResponse('books', [{ id: 'existing-1', isbn: '978-1111111111', title: 'Existing Book', author: 'Known Author' }]);
      serverClientHelper.setTableResponse('categories', [{ id: 'cat-1', name: 'Fiction' }]);
      const newCopyIds = Array.from({ length: 50 }, (_, index) => `new-copy-${index}`);
      const copyIds = [...newCopyIds, 'existing-copy-1', 'existing-copy-2'];
      adminClientHelper.setRpcResponse({
        books: [{ id: 'new-1', title: 'New Book', author: 'New Author', isbn: '978-2222222222', cover_url: null, copyIds: newCopyIds }],
        copyIds,
      }, null, 'apply_catalog_spreadsheet');

      const res = await batchImportBooks(
        [
          { title: '', author: 'Missing Title' }, // skipped
          { title: 'Existing Book', author: 'Known Author', isbn: '9781111111111', stock: 2 }, // duplicate existing
          { title: 'New Book', author: 'New Author', isbn: '978-2222222222', category: 'Philosophy', stock: 99, tags: 'tag1, tag2', published_year: '2020' }, // capped at 50
          { title: 'New Book', author: 'New Author', stock: 3 }, // in-batch duplicate
        ],
        { addCopiesToDuplicates: true }
      );

      expect(res.success).toBe(true);
      expect(res.imported).toBe(1);
      expect(res.duplicates).toBe(2);
      expect(res.copiesAdded).toBe(52); // 2 for existing + 50 capped for new
      expect(res.logs.some((l) => l.includes('Missing title or author'))).toBe(true);
      expect(res.logs.some((l) => l.includes('Stock capped at 50 copies'))).toBe(true);
      expect(adminClientHelper.rpc).toHaveBeenCalledWith('apply_catalog_spreadsheet', {
        p_books: [{
          book: expect.objectContaining({ title: 'New Book', tags: ['tag1', 'tag2'], published_year: 2020 }),
          acquisitions: Array.from({ length: 50 }, () => null),
          categoryName: 'Philosophy',
        }],
        p_copies: [{ book_id: 'existing-1' }, { book_id: 'existing-1' }],
        p_actor_id: 'lib-1',
        p_audit_action: 'batch_import',
        p_audit_reason: 'Batch import: {{books}} books created, {{copies}} copies added, 2 duplicates.',
        p_audit_details: {
          rows: 4,
          duplicates: 2,
          addCopiesToDuplicates: true,
        },
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockRevalidateTag).toHaveBeenCalledWith('catalog', 'max');
      expect(mockRevalidateTag).toHaveBeenCalledWith('categories', 'max');
    });

    it('batchImportBooks skips duplicate copies when addCopiesToDuplicates is false and rejects a failed atomic import', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      serverClientHelper.setTableResponse('books', [{ id: 'ex-1', isbn: null, title: 'Dup', author: 'Auth' }]);
      serverClientHelper.setTableResponse('categories', [], null);
      adminClientHelper.setRpcResponse(null, { message: 'Copy DB error' }, 'apply_catalog_spreadsheet');

      await expect(batchImportBooks(
        [
          { title: 'dup', author: 'auth', stock: 3 },
          { title: 'Fresh', author: 'Auth', stock: 2 },
        ],
        { addCopiesToDuplicates: false }
      )).rejects.toThrow('No books or copies were saved. Copy DB error');
      expect(adminClientHelper.rpc).toHaveBeenCalledExactlyOnceWith('apply_catalog_spreadsheet', expect.objectContaining({
        p_books: [{ book: expect.objectContaining({ title: 'Fresh' }), acquisitions: [null, null] }],
        p_copies: [],
        p_actor_id: 'lib-1',
        p_audit_action: 'batch_import',
      }));
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockRevalidateTag).not.toHaveBeenCalled();
    });

    it('lookupAndImportISBN enforces staff access, validates ISBN format, and queues catalog_import_jobs', async () => {
      // RBAC: students and library_staffs are rejected
      setAuthUser(serverClientHelper, { id: 'stu-1' }, { id: 'stu-1', role: 'patron', status: 'ACTIVE' });
      await expect(lookupAndImportISBN('9780131103627')).rejects.toThrow('Unauthorized');

      setAuthUser(serverClientHelper, { id: 'sa-1' }, { id: 'sa-1', role: 'library_staff', status: 'ACTIVE' });
      await expect(lookupAndImportISBN('9780131103627')).rejects.toThrow(
        'Access denied: Inventory management is restricted to authorized staff roles.'
      );

      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      expect(await lookupAndImportISBN('   ')).toEqual({
        success: false,
        isbn: '   ',
        error: 'Invalid ISBN number provided',
      });
      expect(await lookupAndImportISBN('978-123')).toEqual({
        success: false,
        isbn: '978-123',
        error: 'Invalid ISBN number provided',
      });
      expect(adminClientHelper.rpc).not.toHaveBeenCalled();
      expect(mockScheduleCatalogImport).not.toHaveBeenCalled();

      // Valid ISBN-13 queues catalog_import_enqueue and schedules background worker
      adminClientHelper.setRpcResponse(null, null, 'catalog_import_enqueue');
      const queued13 = await lookupAndImportISBN('978-0-13-110362-7');
      expect(queued13).toEqual({
        success: true,
        status: 'queued',
        isbn: '9780131103627',
        jobId: expect.any(String),
        message: 'ISBN import queued. Metadata and cover progress can be reviewed in batch tasks.',
      });
      expect(adminClientHelper.rpc).toHaveBeenCalledWith('catalog_import_enqueue', {
        p_job: queued13.jobId,
        p_actor: 'lib-1',
        p_label: 'ISBN import',
        p_items: [{ mode: 'create', isbn: '9780131103627', requested_copies: 1 }],
      });
      expect(mockScheduleCatalogImport).toHaveBeenCalledTimes(1);

      // Valid ISBN-10 with lowercase check digit 'x' normalizes to uppercase 'X'
      const queued10 = await lookupAndImportISBN('0-8044-2957-x');
      expect(queued10).toMatchObject({
        success: true,
        status: 'queued',
        isbn: '080442957X',
      });
      expect(adminClientHelper.rpc).toHaveBeenLastCalledWith('catalog_import_enqueue', {
        p_job: queued10.jobId,
        p_actor: 'lib-1',
        p_label: 'ISBN import',
        p_items: [{ mode: 'create', isbn: '080442957X', requested_copies: 1 }],
      });
      expect(mockScheduleCatalogImport).toHaveBeenCalledTimes(2);
    });

    it('lookupAndImportISBN returns error when enqueue fails and remains resilient if scheduler throws', async () => {
      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });

      adminClientHelper.setRpcResponse(null, { message: 'Queue RPC failed' }, 'catalog_import_enqueue');
      const failRes = await lookupAndImportISBN('0000000000');
      expect(failRes).toEqual({
        success: false,
        isbn: '0000000000',
        error: 'Could not queue ISBN import: Queue RPC failed',
      });
      expect(mockScheduleCatalogImport).not.toHaveBeenCalled();

      // If scheduler fails after enqueue succeeded, job remains queued without failing the action
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      adminClientHelper.setRpcResponse(null, null, 'catalog_import_enqueue');
      mockScheduleCatalogImport.mockImplementationOnce(() => {
        throw new Error('after() unavailable');
      });

      const resilientRes = await lookupAndImportISBN('1234567890');
      expect(resilientRes).toEqual({
        success: true,
        status: 'queued',
        isbn: '1234567890',
        jobId: expect.any(String),
        message: 'ISBN import queued. Metadata and cover progress can be reviewed in batch tasks.',
      });
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('fetchISBNDetails enforces staff access and delegates to lookupISBN', async () => {
      setAuthUser(serverClientHelper, { id: 'stu-1' }, { id: 'stu-1', role: 'patron', status: 'ACTIVE' });
      await expect(fetchISBNDetails('9780131103627')).rejects.toThrow('Unauthorized');

      setAuthUser(serverClientHelper, { id: 'sa-1' }, { id: 'sa-1', role: 'library_staff', status: 'ACTIVE' });
      await expect(fetchISBNDetails('9780131103627')).rejects.toThrow(
        'Access denied: Inventory management is restricted to authorized staff roles.'
      );

      setAuthUser(serverClientHelper, { id: 'lib-1' }, { id: 'lib-1', role: 'librarian', status: 'ACTIVE' });
      const fetchMock = vi.mocked(fetch);
      fetchMock
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                {
                  volumeInfo: {
                    title: 'The C Programming Language',
                    authors: ['Brian W. Kernighan', 'Dennis M. Ritchie'],
                    publishedDate: '1988',
                    categories: ['Computers'],
                    industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780131103627' }],
                  },
                },
              ],
            }),
            { status: 200 }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              'ISBN:9780131103627': {
                description: 'Classic systems programming reference.',
                classifications: { dewey_decimal: ['005.13/3'] },
              },
            }),
            { status: 200 }
          )
        );

      const details = await fetchISBNDetails('978-0-13-110362-7');
      expect(details).toMatchObject({
        success: true,
        book: {
          isbn: '9780131103627',
          title: 'The C Programming Language',
          author: 'Brian W. Kernighan, Dennis M. Ritchie',
          published_year: 1988,
          dewey_decimal: '005.13/3',
        },
      });
    });
  });

  describe('Public Catalog (lib/actions/public-catalog.ts)', () => {
    it('getPublicBooksCached delegates to fetchBooksCore with newest/availability sort mapping', async () => {
      safeClientHelper.setTableResponse('books', [{ id: 'pub-1', title: 'Public' }], null, 1);

      const res = await getPublicBooksCached('Pub', 'cat-1', 'General', true, 1, 12, 'newest');
      expect(res).toEqual({
        books: [{ id: 'pub-1', title: 'Public' }],
        total: 1,
        hasMore: false,
      });
      const b = safeClientHelper.getTableBuilder('books');
      expect(b.order).toHaveBeenCalledWith('created_at', { ascending: false });
      expect(b.gt).toHaveBeenCalledWith('available_copies', 0);
    });

    it.each([
      ['title', 'title', true],
      ['title_desc', 'title', false],
      ['author_asc', 'author', true],
      ['author_desc', 'author', false],
      ['availability_desc', 'available_copies', false],
      ['availability_asc', 'available_copies', true],
    ] as const)('orders the filtered public result for %s with a stable page boundary', async (sort, column, ascending) => {
      safeClientHelper.setTableResponse('books', [{ id: 'public-2', title: 'Public' }], null, 3);

      expect(await getPublicBooksCached('Pub', 'cat-1', 'General', true, 2, 1, sort)).toEqual({
        books: [{ id: 'public-2', title: 'Public' }],
        total: 3,
        hasMore: true,
      });
      const books = safeClientHelper.getTableBuilder('books');
      expect(books.eq).toHaveBeenCalledWith('is_active', true);
      expect(books.in).toHaveBeenCalledWith('category_id', ['cat-1']);
      expect(books.eq).toHaveBeenCalledWith('section', 'General');
      expect(books.gt).toHaveBeenCalledWith('available_copies', 0);
      expect(books.order.mock.calls).toEqual([[column, { ascending }], ['id', { ascending }]]);
      expect(books.range).toHaveBeenCalledExactlyOnceWith(1, 1);
      expect(safeClientHelper.from).toHaveBeenCalledExactlyOnceWith('books');
      expect(safeClientHelper.rpc).not.toHaveBeenCalled();
    });

    it('getPublicBookById fetches active book by ID and throws on error', async () => {
      const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
      const book = { id, title: 'Dune' };
      safeClientHelper.setTableResponse('books', book, null);

      expect(await getPublicBookById(id)).toEqual(book);
      const b = safeClientHelper.getTableBuilder('books');
      expect(b.eq).toHaveBeenCalledWith('id', id);
      expect(b.eq).toHaveBeenCalledWith('is_active', true);

      safeClientHelper.setTableResponse('books', null, { message: 'Public lookup failed' });
      await expect(getPublicBookById(id.toUpperCase())).rejects.toThrow('Public lookup failed');
    });

    it.each(['not-a-real-id', '', '123', "0f8fad5b-d9cb-469f-a165-70867728950e' OR 1=1", '0f8fad5b-d9cb-469f-a165-70867728950'])(
      'getPublicBookById returns null without querying for malformed id %j',
      async (badId) => {
        safeClientHelper.from.mockClear();
        expect(await getPublicBookById(badId)).toBeNull();
        expect(safeClientHelper.from).not.toHaveBeenCalled();
      },
    );

    it('getCategoriesCached returns categories from fetchCategoriesCore', async () => {
      const cats = [{ id: 'c1', name: 'Literature' }];
      safeClientHelper.setTableResponse('categories', cats, null);
      expect(await getCategoriesCached()).toEqual(cats);
    });
  });

  describe('WP10 Part B: Inventory permission & role enforcement', () => {
    it('rejects suspended library_staff with manage_inventory and active library_staff with only circulation/attendance across catalog read, write, export, and import actions', async () => {
      const deniedProfiles = [
        { id: 'patron-1', role: 'patron', status: 'ACTIVE', permissions: { manage_inventory: true } },
        {
          id: 'staff-circ-att',
          role: 'library_staff',
          status: 'ACTIVE',
          permissions: { manage_circulation: true, manage_attendance: true, manage_inventory: false },
        },
        {
          id: 'staff-suspended',
          role: 'library_staff',
          status: 'SUSPENDED',
          permissions: { manage_inventory: true },
        },
      ] as const;

      for (const profile of deniedProfiles) {
        setAuthUser(serverClientHelper, { id: profile.id }, { ...profile });

        await expect(assertStaffCatalogAccess(true)).rejects.toThrow();
        await expect(getBooks()).rejects.toThrow();
        await expect(getBookAdminDetails('book-1')).rejects.toThrow();
        await expect(getBooksForExport()).rejects.toThrow();
        await expect(batchImportBooks([{ title: 'T', author: 'A' }])).rejects.toThrow();
        await expect(lookupAndImportISBN('9780131103627')).rejects.toThrow();
        await expect(fetchISBNDetails('9780131103627')).rejects.toThrow();

        const createRes = await createBook({
          bookData: { title: 'T', author: 'A', isbn: '9780131103627', is_active: true },
          copiesCount: 1,
        });
        expect(createRes.success).toBe(false);

        const updateRes = await updateBook({ id: 'book-1', bookData: { title: 'New' } });
        expect(updateRes.success).toBe(false);

        const delRes = await softDeleteBook('book-1');
        expect(delRes.success).toBe(false);

        const restoreRes = await restoreBook('book-1');
        expect(restoreRes.success).toBe(false);

        const addCopyRes = await addBookCopies({ bookId: 'book-1', copiesCount: 1 });
        expect(addCopyRes.success).toBe(false);

        const copyStatusRes = await updateBookCopyStatus({ id: 'copy-1', status: 'MAINTENANCE' });
        expect(copyStatusRes.success).toBe(false);
      }
    });
  });
});
