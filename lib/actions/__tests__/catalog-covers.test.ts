import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockQueryBuilder, createMockSupabaseClient } from '@/test/mocks/supabase';
import { getCoverSummary, getTitlesWithoutCover, matchCoverFiles, queueCoverLookup, setBookCover } from '@/lib/actions/catalog/covers';

let server: ReturnType<typeof createMockSupabaseClient>;
let admin: ReturnType<typeof createMockSupabaseClient>;
const schedule = vi.hoisted(() => vi.fn());
const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => server.client }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin.client }));
vi.mock('next/cache', () => ({ revalidateTag }));
vi.mock('next/server', () => ({ after: (work: () => Promise<void>) => void work() }));
vi.mock('@/lib/catalog-import-scheduler', () => ({ scheduleCatalogImport: schedule }));

const BOOK = '00000000-0000-4000-8000-000000000001';
const FOLDER = 'https://project.supabase.co/storage/v1/object/public/book-covers/';
const bucket = () => server.client.storage.from('book-covers') as unknown as { remove: ReturnType<typeof vi.fn> };

function signIn(role: string, status = 'ACTIVE') {
  server.auth.getUser.mockResolvedValue({ data: { user: { id: 'actor' } }, error: null });
  server.setTableResponse('profiles', { id: 'actor', role, status, permissions: { manage_inventory: true } });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co');
  server = createMockSupabaseClient();
  admin = createMockSupabaseClient();
  signIn('librarian');
});

describe('who may change covers', () => {
  it.each([['patron', 'ACTIVE'], ['library_staff', 'ACTIVE'], ['librarian', 'INACTIVE']])('refuses %s (%s)', async (role, status) => {
    signIn(role, status);
    for (const result of [await getCoverSummary(null), await matchCoverFiles({ names: ['1.jpg'] }), await queueCoverLookup(null),
      await setBookCover({ bookId: BOOK, coverUrl: `${FOLDER}a.webp`, replace: true })]) expect(result.success).toBe(false);
    await expect(getTitlesWithoutCover()).rejects.toThrow();
    expect(server.getTableBuilder('books').update).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalled();
  });
});

describe('getCoverSummary', () => {
  it('counts titles, missing covers and those with an ISBN, and reports a failed count', async () => {
    const counts = [5900, 5898, 3];
    const builder = server.getTableBuilder('books');
    server.from.mockImplementation((table: string) => table === 'books' ? createMockQueryBuilder(null, null, counts.shift()) : server.getTableBuilder(table));
    expect(await getCoverSummary(null)).toEqual({ success: true, data: { titles: 5900, missing: 5898, missingWithIsbn: 3 } });
    server.from.mockImplementation((table: string) => server.getTableBuilder(table));
    builder.setResolveValue(null, { message: 'down' });
    expect((await getCoverSummary(null)).success).toBe(false);
  });
});

describe('matchCoverFiles', () => {
  const noli = { id: 'noli', title: 'Noli', author: 'Rizal', cover_url: null };
  const code = { id: 'code', title: 'Clean Code', author: 'Martin', cover_url: `${FOLDER}old.webp` };
  beforeEach(() => {
    server.setTableResponse('book_copies', [{ accession_number: '4622', books: noli }, { accession_number: '6367A', books: noli }]);
    server.setTableResponse('books', [{ ...code, isbn: '978-0132350884' }, { ...noli, isbn: '9780743273565' }, { ...code, isbn: '0743273567' }]);
  });

  it('matches accession numbers in any case, then either form of the ISBN', async () => {
    const result = await matchCoverFiles({ names: ['4622.jpg', '6367a (2).png', '0132350882.webp', '999.jpg'] });
    expect(result.data?.matches).toEqual([
      { bookId: 'noli', title: 'Noli', author: 'Rizal', hasCover: false },
      { bookId: 'noli', title: 'Noli', author: 'Rizal', hasCover: false },
      { bookId: 'code', title: 'Clean Code', author: 'Martin', hasCover: true },
      null,
    ]);
  });

  it('does not guess between two titles with one ISBN', async () => {
    expect((await matchCoverFiles({ names: ['9780743273565.jpg'] })).data?.matches).toEqual([null]);
  });

  it('reads the ISBNs only when a name needs one, past the first 1,000', async () => {
    await matchCoverFiles({ names: ['4622.jpg'] });
    expect(server.from).not.toHaveBeenCalledWith('books');
    const rows = Array.from({ length: 1001 }, (_, index) => ({ ...code, id: `b${index}`, isbn: index === 1000 ? '9780132350884' : `x${index}` }));
    server.getTableBuilder('books').range.mockImplementation((from: number, to: number) => createMockQueryBuilder(rows.slice(from, to + 1)));
    expect((await matchCoverFiles({ names: ['9780132350884.jpg'] })).data?.matches[0]?.bookId).toBe('b1000');
  });

  it('refuses no names, more than 100, and a failed lookup', async () => {
    expect((await matchCoverFiles({ names: [] })).success).toBe(false);
    expect((await matchCoverFiles({ names: Array(101).fill('1.jpg') })).success).toBe(false);
    server.setTableResponse('book_copies', null, { message: 'down' });
    expect(await matchCoverFiles({ names: ['1.jpg'] })).toMatchObject({ success: false, error: 'Could not match the file names.' });
  });
});

describe('setBookCover', () => {
  const coverUrl = `${FOLDER}3f0c-11.webp`;
  it('fills a blank cover only, unless told to replace', async () => {
    server.setTableResponse('books', [{ id: BOOK }]);
    expect((await setBookCover({ bookId: BOOK, coverUrl, replace: false })).success).toBe(true);
    const books = server.getTableBuilder('books');
    expect(books.update).toHaveBeenCalledWith({ cover_url: coverUrl });
    expect(books.eq).toHaveBeenCalledWith('id', BOOK);
    expect(books.is).toHaveBeenCalledWith('cover_url', null);
    expect(revalidateTag).toHaveBeenCalledWith(`book-${BOOK}`, 'max');

    books.is.mockClear();
    expect((await setBookCover({ bookId: BOOK, coverUrl, replace: true })).success).toBe(true);
    expect(books.is).not.toHaveBeenCalled();
    expect(bucket().remove).not.toHaveBeenCalled();
  });

  it.each([[[], null], [null, { message: 'down' }]])('removes the uploaded file when the title was not changed', async (data, error) => {
    server.setTableResponse('books', data, error);
    expect((await setBookCover({ bookId: BOOK, coverUrl, replace: false })).success).toBe(false);
    expect(bucket().remove).toHaveBeenCalledWith(['3f0c-11.webp']);
  });

  it.each(['https://evil.test/a.webp', `${FOLDER}../avatars/me.webp`, `${FOLDER}a.svg`, 'javascript:alert(1)', ''])('refuses %s', async (url) => {
    expect((await setBookCover({ bookId: BOOK, coverUrl: url, replace: true })).success).toBe(false);
    expect(server.getTableBuilder('books').update).not.toHaveBeenCalled();
    expect(bucket().remove).not.toHaveBeenCalled();
  });
});

describe('queueCoverLookup', () => {
  it('queues titles with an ISBN and no cover, and records it', async () => {
    server.setTableResponse('books', [{ id: BOOK, isbn: '9780132350884', title: 'Clean Code', cover_url: null }]);
    const result = await queueCoverLookup(null);
    expect(result.data).toEqual({ jobId: expect.any(String), queued: 1 });
    expect(admin.rpc).toHaveBeenCalledWith('catalog_import_enqueue', expect.objectContaining({
      p_actor: 'actor', p_items: [expect.objectContaining({ mode: 'enrich', book_id: BOOK, requested_copies: 0 })],
    }));
    expect(schedule).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(admin.getTableBuilder('audit_logs').insert).toHaveBeenCalledWith(expect.objectContaining({ action: 'cover_lookup_started', admin_id: 'actor' })));
  });

  it('says when there is nothing to look up or the queue fails', async () => {
    server.setTableResponse('books', []);
    expect(await queueCoverLookup(null)).toMatchObject({ success: false, error: 'No title without a cover has an ISBN to look up.' });
    expect(admin.rpc).not.toHaveBeenCalled();
    server.setTableResponse('books', null, { message: 'down' });
    expect((await queueCoverLookup(null)).success).toBe(false);
    expect(schedule).not.toHaveBeenCalled();
  });
});

describe('getTitlesWithoutCover', () => {
  it('lists the photo name for each title, using the lowest accession number', async () => {
    server.setTableResponse('books', [
      { title: 'Noli', author: 'Rizal', edition: null, isbn: null, section: 'Filipiniana', location: '2F', book_copies: [{ accession_number: '10000' }, { accession_number: '4622' }] },
      { title: '=cmd()', author: 'X', edition: '2nd', isbn: '9780132350884', section: null, location: null, book_copies: [] },
      { title: 'No copies', author: 'Y', edition: null, isbn: null, section: null, location: null, book_copies: [] },
    ]);
    expect((await getTitlesWithoutCover()).split('\n')).toEqual([
      'Photo file name,Title,Author,Edition,Section,Shelf location,ISBN',
      '4622.jpg,Noli,Rizal,,Filipiniana,2F,',
      "9780132350884.jpg,'=cmd(),X,2nd,,,9780132350884",
      ',No copies,Y,,,,',
    ]);
    server.setTableResponse('books', null, { message: 'down' });
    await expect(getTitlesWithoutCover()).rejects.toThrow('Could not list');
  });
});
