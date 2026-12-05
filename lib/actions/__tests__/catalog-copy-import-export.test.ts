import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockQueryBuilder, createMockSupabaseClient } from '@/test/mocks/supabase';
import { batchImportBooks, previewBatchImport, getBooksForExport, getCopyRecordsForExport, getLabelsByAccession, getLabelsForSelection } from '@/lib/actions/catalog/import-export';

let server: ReturnType<typeof createMockSupabaseClient>;
let admin: ReturnType<typeof createMockSupabaseClient>;
const afterCallbacks: Array<() => Promise<void>> = [];
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => server.client }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin.client }));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));
vi.mock('next/server', () => ({ after: (callback: () => Promise<void>) => afterCallbacks.push(callback) }));
vi.mock('@/lib/catalog-import-scheduler', () => ({ scheduleCatalogImport: vi.fn() }));

const purchase = { method: 'PURCHASED', acquiredOn: '2025-06-17', purchasePrice: '350.50' } as const;
const donation = { method: 'DONATED', acquiredOn: '2025-06-18', purchasePrice: null } as const;

function signIn(role: string, status = 'ACTIVE') {
  server.auth.getUser.mockResolvedValue({ data: { user: { id: 'actor' } }, error: null });
  server.setTableResponse('profiles', { id: 'actor', role, status, permissions: { manage_inventory: true } });
}

describe('Copy records import and export', () => {
  beforeEach(() => {
    server = createMockSupabaseClient();
    admin = createMockSupabaseClient();
    afterCallbacks.length = 0;
    signIn('librarian');
  });

  it('does not guess which edition a plain title list means', async () => {
    const edition = { title: 'Algebra', author: 'Author', isbn: null };
    server.setTableResponse('books', [{ ...edition, id: 'first' }, { ...edition, id: 'second', isbn: '9780132350884' }]);
    admin.setRpcResponse({ books: [], copyIds: ['new'] }, null, 'apply_catalog_spreadsheet');
    const result = await batchImportBooks([
      { title: 'Algebra', author: 'Author', stock: 1 },
      { title: 'Algebra', author: 'Author', isbn: '9780132350884', stock: 1 },
    ], { addCopiesToDuplicates: true });
    expect(result.logs[0]).toContain('several editions');
    expect(admin.rpc).toHaveBeenCalledWith('apply_catalog_spreadsheet', expect.objectContaining({
      p_books: [],
      p_copies: [{ book_id: 'second' }],
      p_actor_id: 'actor',
      p_audit_action: 'batch_import',
    }));
  });

  it('previews each row without saving anything, then saves exactly that', async () => {
    server.setTableResponse('books', [
      { id: 'old', title: 'Existing', author: 'Author', isbn: '9780132350884', edition: '1st' },
      { id: 'a', title: 'Algebra', author: 'Author', isbn: null, edition: '1st' },
      { id: 'b', title: 'Algebra', author: 'Author', isbn: null, edition: '2nd' },
    ]);
    const rows = [
      { title: 'Fresh', author: 'Author', stock: 2, rowNumber: 2 },
      { title: 'fresh ', author: 'AUTHOR', stock: 1, rowNumber: 3 },
      { title: 'Other words', author: 'Author', isbn: '0132350882', stock: 1, rowNumber: 4 },
      { title: 'Algebra', author: 'Author', stock: 1, rowNumber: 5 },
      { title: 'Algebra', author: 'Author', edition: '2nd', stock: 1, rowNumber: 6 },
      { title: 'Algebra', author: 'Author', edition: '3rd', stock: 1, rowNumber: 7 },
    ];
    expect((await previewBatchImport(rows)).map(({ row, outcome, copies }) => [row, outcome, copies])).toEqual([
      [2, 'new', 2], [3, 'skipped', 0], [4, 'skipped', 0], [5, 'skipped', 0], [6, 'skipped', 0], [7, 'new', 1],
    ]);
    const withCopies = await previewBatchImport(rows, { addCopiesToDuplicates: true });
    expect(withCopies.map(({ outcome }) => outcome)).toEqual(['new', 'copies', 'copies', 'skipped', 'copies', 'new']);
    expect(withCopies[3].reason).toContain('Several editions');
    expect(admin.rpc).not.toHaveBeenCalled();

    admin.setRpcResponse({ books: [{ id: 'n1', title: 'Fresh', author: 'Author', isbn: null, cover_url: null, copyIds: ['c1'] }], copyIds: ['c1', 'c2'] }, null, 'apply_catalog_spreadsheet');
    admin.setTableResponse('book_copies', [{ accession_number: 'ACC-00001' }, { accession_number: 'ACC-00002' }]);
    const saved = await batchImportBooks(rows, { addCopiesToDuplicates: true });
    expect(saved.rows).toEqual(withCopies);
    expect(saved.accessions).toEqual({ first: 'ACC-00001', last: 'ACC-00002', copyIds: ['c1', 'c2'] });
    expect(admin.rpc).toHaveBeenCalledWith('apply_catalog_spreadsheet', expect.objectContaining({
      p_books: [expect.objectContaining({ book: expect.objectContaining({ title: 'Fresh' }) }), expect.objectContaining({ book: expect.objectContaining({ title: 'Algebra', edition: '3rd' }) })],
      p_copies: [{ book_id: 'old' }, { book_id: 'b' }],
    }));
  });

  it('previews for librarians only, up to 500 rows, and fails when the catalog cannot be read', async () => {
    await expect(previewBatchImport(Array(501).fill({ title: 'T', author: 'A' }))).rejects.toThrow('500');
    server.setTableResponse('books', null, { message: 'down' });
    await expect(previewBatchImport([{ title: 'T', author: 'A' }])).rejects.toThrow();
    for (const role of ['patron', 'library_staff']) {
      signIn(role);
      await expect(previewBatchImport([{ title: 'T', author: 'A' }])).rejects.toThrow();
    }
  });

  it('keeps dates and prices scoped to the copies requested by each row, with audit and enrichment references', async () => {
    const existing = { id: 'old', title: 'Existing', author: 'Author', isbn: '978-0132350884' };
    const newCopyIds = ['copy-new-1', 'copy-new-2', 'copy-new-3'];
    server.setTableResponse('books', [existing]);
    admin.setRpcResponse({
      books: [{ id: 'new', title: 'Fresh', author: 'Author', isbn: null, cover_url: null, copyIds: newCopyIds }],
      copyIds: ['copy-old', ...newCopyIds],
    }, null, 'apply_catalog_spreadsheet');

    const result = await batchImportBooks([
      { title: 'Existing', author: 'Author', isbn: '9780132350884', stock: 1, acquisition: donation },
      { title: 'Fresh', author: 'Author', stock: 2, acquisition: purchase },
      { title: 'Fresh', author: 'Author', stock: 1 },
    ], { addCopiesToDuplicates: true });

    expect(result).toMatchObject({ imported: 1, copiesAdded: 4, duplicates: 2 });
    expect(admin.rpc).toHaveBeenCalledWith('apply_catalog_spreadsheet', {
      p_books: [{
        book: expect.objectContaining({ title: 'Fresh', author: 'Author' }),
        acquisitions: [purchase, purchase, null],
      }],
      p_copies: [{ book_id: 'old', acquisition: donation }],
      p_actor_id: 'actor',
      p_audit_action: 'batch_import',
      p_audit_reason: 'Batch import: {{books}} books created, {{copies}} copies added, 2 duplicates.',
      p_audit_details: {
        rows: 3,
        duplicates: 2,
        addCopiesToDuplicates: true,
      },
    });
    expect(server.getTableBuilder('books').insert).not.toHaveBeenCalled();
    expect(server.from).not.toHaveBeenCalledWith('book_copies');
    expect(server.from).not.toHaveBeenCalledWith('book_copy_lifecycle');
    expect(admin.rpc).toHaveBeenCalledWith('catalog_import_enqueue', expect.objectContaining({
      p_items: [
        expect.objectContaining({ mode: 'enrich', book_id: 'old', requested_copies: 0 }),
        expect.objectContaining({ mode: 'enrich', book_id: 'new', requested_copies: 0 }),
      ],
    }));
    await Promise.all(afterCallbacks.map(callback => callback()));
    expect(admin.getTableBuilder('audit_logs').insert).not.toHaveBeenCalled();
  });

  it('skips copy writes on a re-import by default and still queues enrichment for the existing title', async () => {
    server.setTableResponse('books', [{ id: 'old', title: 'Existing', author: 'Author', isbn: '9780132350884' }]);

    expect(await batchImportBooks([
      { title: 'Existing', author: 'Author', isbn: '978-0132350884', acquisition: purchase, stock: 2 },
    ])).toMatchObject({ imported: 0, copiesAdded: 0, duplicates: 1 });
    expect(server.from).not.toHaveBeenCalledWith('book_copies');
    expect(admin.rpc).not.toHaveBeenCalledWith('apply_catalog_spreadsheet', expect.anything());
    expect(admin.rpc).toHaveBeenCalledWith('catalog_import_enqueue', expect.objectContaining({
      p_items: [expect.objectContaining({ mode: 'enrich', book_id: 'old', requested_copies: 0 })],
    }));
  });

  it('captures copy references for a legacy import without acquisition columns', async () => {
    server.setTableResponse('books', [{ id: 'old', title: 'Existing', author: 'Author' }]);
    admin.setRpcResponse({ books: [], copyIds: ['copy-legacy'] }, null, 'apply_catalog_spreadsheet');

    expect(await batchImportBooks([
      { title: 'Existing', author: 'Author', stock: 1 },
    ], { addCopiesToDuplicates: true })).toMatchObject({ copiesAdded: 1 });
    expect(admin.rpc).toHaveBeenCalledWith('apply_catalog_spreadsheet', expect.objectContaining({
      p_books: [],
      p_copies: [{ book_id: 'old' }],
      p_actor_id: 'actor',
      p_audit_action: 'batch_import',
    }));
    await Promise.all(afterCallbacks.map(callback => callback()));
    expect(admin.getTableBuilder('audit_logs').insert).not.toHaveBeenCalled();
  });

  it('rejects a failed batch without reporting success, doing independent writes, or queuing enrichment', async () => {
    server.setTableResponse('books', [{ id: 'old', title: 'Existing', author: 'Author' }]);
    admin.setRpcResponse(null, { message: 'Write failed' }, 'apply_catalog_spreadsheet');

    await expect(batchImportBooks([
      { title: 'Existing', author: 'Author', acquisition: purchase },
      { title: 'Fresh', author: 'Author', category: 'New category' },
    ], { addCopiesToDuplicates: true })).rejects.toThrow(/no books or copies were saved/i);

    expect(admin.rpc).toHaveBeenCalledExactlyOnceWith('apply_catalog_spreadsheet', expect.objectContaining({
      p_books: [{
        book: expect.objectContaining({ title: 'Fresh', author: 'Author', category_id: null }),
        acquisitions: [null],
        categoryName: 'New category',
      }],
      p_copies: [{ book_id: 'old', acquisition: purchase }],
      p_actor_id: 'actor',
      p_audit_action: 'batch_import',
    }));
    expect(server.getTableBuilder('books').insert).not.toHaveBeenCalled();
    expect(server.getTableBuilder('categories').insert).not.toHaveBeenCalled();
    expect(server.from).not.toHaveBeenCalledWith('book_copies');
    expect(afterCallbacks).toHaveLength(0);
  });

  it('rejects invalid acquisition at its original spreadsheet row before any catalog writes', async () => {
    await expect(batchImportBooks([
      { title: 'Fine', author: 'Author' },
      { title: 'Invalid', author: 'Author', rowNumber: 8, acquisition: { ...donation, purchasePrice: '25' } },
    ])).rejects.toThrow(/Row 8/);
    expect(server.from).not.toHaveBeenCalledWith('books');
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['patron', 'ACTIVE'], ['library_staff', 'ACTIVE'], ['librarian', 'INACTIVE'], ['super_admin', 'INACTIVE'],
  ])('rejects %s with %s status for financial import and export', async (role, status) => {
    signIn(role, status);
    await expect(getCopyRecordsForExport()).rejects.toThrow();
    await expect(batchImportBooks([{ title: 'Title', author: 'Author', acquisition: purchase }])).rejects.toThrow();
    await expect(batchImportBooks([{ title: 'Title', author: 'Author' }])).rejects.toThrow();
    expect(admin.from).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it('returns each accession with optional fields, escaped titles and zero proceeds', async () => {
    signIn('super_admin');
    admin.setTableResponse('book_copies', [
      {
        id: 'copy-1', accession_number: 'ACC-00001', status: 'SOLD',
        section: 'Reference', location: null, call_number: null, author_number: null,
        books: { title: '=HYPERLINK("web")', author: 'Doe, Jane', isbn: '123', edition: '2nd', publisher: 'Rex', section: 'Filipiniana',
          dewey_decimal: '004.22', author_number: 'H1', copyright_text: '1998-99', published_year: 1998, location: 'R2' },
        book_copy_lifecycle: {
          acquisition_method: 'PURCHASED', acquired_on: '2025-06-17', purchase_price: 350.5,
          disposition_on: '2025-08-01', sale_amount: 0, last_lost_on: '2025-07-01',
        },
      },
      {
        id: 'copy-2', accession_number: 'ACC-00002', status: 'AVAILABLE',
        books: { title: 'Older Title', author: null, isbn: null }, book_copy_lifecycle: null,
      },
    ]);

    expect((await getCopyRecordsForExport()).split('\n')).toEqual([
      'Accession number,Title,Author,ISBN,Status,Acquisition method,Acquisition date,Price per copy,Disposition date,Proceeds,Last loss date,Edition,Publisher,Section,Call number,Author number,Copyright,Shelf location',
      'ACC-00001,"\'=HYPERLINK(""web"")","Doe, Jane",123,SOLD,PURCHASED,2025-06-17,350.5,2025-08-01,0,2025-07-01,2nd,Rex,Reference,004.22,H1,1998-99,R2',
      'ACC-00002,Older Title,,,AVAILABLE,,,,,,,,,,,,,',
    ]);
  });

  it('exports every title past 1,000, with the same search and shelf filters on each page', async () => {
    signIn('librarian');
    const rows = Array.from({ length: 1200 }, (_, i) => ({ id: `b-${i}`, title: `T${i}` }));
    const query = server.getTableBuilder('books');
    query.range.mockImplementation((from: number, to: number) => createMockQueryBuilder(rows.slice(from, to + 1)));
    server.setTableResponse('book_copies', [{ book_id: 'b-7' }]);
    expect(await getBooksForExport({ query: '4622', section: 'Reference', location: '12-C' })).toHaveLength(1200);
    expect(query.range.mock.calls).toEqual([[0, 999], [1000, 1999]]);
    expect(query.or).toHaveBeenCalledTimes(2);
    expect(query.or).toHaveBeenLastCalledWith(expect.stringContaining('id.eq.b-7'));
    expect(query.eq).toHaveBeenCalledWith('section', 'Reference');
    expect(query.ilike).toHaveBeenCalledWith('location', '12-C');

    query.range.mockImplementation((from: number) => from ? createMockQueryBuilder(null, { message: 'boom' }) : createMockQueryBuilder(rows.slice(0, 1000)));
    await expect(getBooksForExport()).rejects.toThrow('boom');
  });

  it('finds labels by accession range, at most 200, without mixing automatic and register numbers', async () => {
    signIn('librarian');
    const copies = (count: number) => Array.from({ length: count }, (_, i) => ({ qr_string: `QR-${i}`, accession_number: String(4622 + i), books: { title: 'T' } }));
    server.setTableResponse('book_copies', copies(2));
    expect(await getLabelsByAccession(' 4622 ', '4623')).toEqual({ success: true, labels: [
      { qrString: 'QR-0', accessionNumber: '4622', title: 'T' }, { qrString: 'QR-1', accessionNumber: '4623', title: 'T' }] });
    const query = server.getTableBuilder('book_copies');
    expect(query.gte).toHaveBeenCalledWith('accession_sort', 4622);
    expect(query.lte).toHaveBeenCalledWith('accession_sort', 4623);
    expect(query.not).toHaveBeenCalledWith('accession_number', 'ilike', 'ACC-%');
    expect(query.not).toHaveBeenCalledWith('status', 'in', '(SOLD,DONATED_OUT,LOST)');
    await getLabelsByAccession('acc-000001', 'ACC-000009');
    expect(query.ilike).toHaveBeenCalledWith('accession_number', 'ACC-%');
    const ids = ['11111111-1111-4111-8111-111111111111'];
    expect(await getLabelsByAccession('1', '9', ids)).toMatchObject({ success: true });
    expect(query.in).toHaveBeenCalledWith('id', ids);
    for (const invalid of [[], ['not-an-id'], Array(201).fill(ids[0])]) {
      expect(await getLabelsByAccession('1', '9', invalid)).toMatchObject({ success: false });
    }

    for (const [from, to] of [['5', '4'], ['x', '4'], ['', ''], ['ACC-1', '4'], ['1%', '4']]) {
      expect(await getLabelsByAccession(from, to)).toMatchObject({ success: false, error: expect.stringContaining('first and last') });
    }
    server.setTableResponse('book_copies', copies(200));
    expect(await getLabelsByAccession('1', '9999')).toMatchObject({ success: true });
    server.setTableResponse('book_copies', copies(201));
    expect(await getLabelsByAccession('1', '9999')).toMatchObject({ success: false, error: expect.stringContaining('more than 200') });
    server.setTableResponse('book_copies', null, { message: 'down' });
    expect(await getLabelsByAccession('1', '2')).toEqual({ success: false, error: 'Could not load the labels.' });
    signIn('library_staff');
    await expect(getLabelsByAccession('1', '2')).rejects.toThrow('Access denied');
  });

  it('combines singles and overlapping ranges, reports missing copies, and keeps accession series distinct', async () => {
    const row = (number: string) => ({ qr_string: `QR-${number}`, accession_number: number, books: { title: `Book ${number}` } });
    server.setTableResponse('book_copies', ['0003', '4', '250', '252', 'ACC-00250'].map(row));
    const result = await getLabelsForSelection('3, 250-252, 4, 250, 79, ACC-00250');
    expect(result).toMatchObject({
      success: true,
      labels: ['0003', '4', '250', '252', 'ACC-00250'].map((accessionNumber) => ({ accessionNumber })),
      missing: { count: 2, examples: ['79', '251'] },
    });
    const query = server.getTableBuilder('book_copies');
    expect(query.or).toHaveBeenCalledOnce();
    const filter = String(query.or?.mock.calls[0]?.[0]);
    expect(filter.match(/accession_sort\.gte\.250,accession_sort\.lte\.252/g)).toHaveLength(1);
    expect(filter).toContain('accession_sort.gte.3,accession_sort.lte.4');
    expect(filter).toContain('accession_sort.gte.79,accession_sort.lte.79');
    expect(query.not).toHaveBeenCalledWith('status', 'in', '(SOLD,DONATED_OUT,LOST)');
  });

  it('includes copies with a letter after the number in a typed range, but keeps a typed single exact', async () => {
    const row = (number: string) => ({ qr_string: `QR-${number}`, accession_number: number, books: { title: `Book ${number}` } });
    server.setTableResponse('book_copies', ['6367', '6368', '6368a', '6368b', '6369', '6370', '6368a'].map(row));
    const result = await getLabelsForSelection('6367-6370, 9000, 6368a');
    expect(result).toMatchObject({
      success: true,
      labels: ['6367', '6368', '6368a', '6368b', '6369', '6370'].map((accessionNumber) => ({ accessionNumber })),
      missing: { count: 1, examples: ['9000'] },
    });
    const filter = String(server.getTableBuilder('book_copies').or?.mock.calls[0]?.[0]);
    expect(filter).toContain('and(accession_sort.gte.6367,accession_sort.lte.6370,accession_number.match.^[0-9]+[A-Za-z]*$)');
    expect(filter).toContain('and(accession_sort.gte.9000,accession_sort.lte.9000,accession_number.match.^[0-9]+$)');
    expect(filter).toContain('accession_number.ilike.6368a');
  });

  it('counts a single inside a range once when reporting missing copies, and keeps ACC- ranges exact', async () => {
    server.setTableResponse('book_copies', []);
    expect(await getLabelsForSelection('5, 1-10, 4-6')).toMatchObject({ success: true, missing: { count: 10, examples: ['1', '2', '3', '4', '5', '6', '7', '8'] } });
    const filter = String(server.getTableBuilder('book_copies').or?.mock.calls[0]?.[0]);
    expect(filter).toContain('and(accession_sort.gte.5,accession_sort.lte.5,accession_number.match.^[0-9]+$)');
    expect(filter).toContain('and(accession_sort.gte.1,accession_sort.lte.10,accession_number.match.^[0-9]+[A-Za-z]*$)');
    expect(filter.match(/accession_sort/g)).toHaveLength(4);
    await getLabelsForSelection('ACC-00001-ACC-00009');
    expect(String(server.getTableBuilder('book_copies').or?.mock.calls.at(-1)?.[0])).toBe('and(accession_sort.gte.1,accession_sort.lte.9,accession_number.imatch.^ACC-[0-9]+$)');
  });

  it('prints labels for register numbers with letters, typed one at a time in any letter case', async () => {
    server.setTableResponse('book_copies', [
      { qr_string: 'QR-1', accession_number: '4', books: { title: 'A' } },
      { qr_string: 'QR-2', accession_number: 'F-1203', books: { title: 'B' } },
    ]);
    const result = await getLabelsForSelection('4, f-1203, 7504A');
    expect(result).toMatchObject({
      success: true,
      labels: [{ accessionNumber: '4' }, { accessionNumber: 'F-1203' }],
      missing: { count: 1, examples: ['7504A'] },
    });
    const filter = String(server.getTableBuilder('book_copies').or?.mock.calls[0]?.[0]);
    expect(filter).toContain('accession_number.ilike.f-1203');
    expect(filter).toContain('accession_number.ilike.7504A');
    expect(filter).toContain('accession_sort.gte.4,accession_sort.lte.4');

    // Spaces and symbols are refused, and ACC- stays reserved for the system's numbers.
    for (const selection of ['3-ACC-4', 'F 1203', 'F-1203%', 'F-1203(x)']) {
      expect(await getLabelsForSelection(selection)).toMatchObject({ success: false });
    }
  });

  it('keeps a 200-label limit and rejects invalid selections without querying the copies', async () => {
    for (const selection of ['', '3,', '260-250', '3-ACC-4', '3,accession_sort.gte.1', Array.from({ length: 201 }, (_, index) => index * 2).join(',')]) {
      expect(await getLabelsForSelection(selection)).toMatchObject({ success: false });
    }
    const query = server.getTableBuilder('book_copies');
    expect(query.select).not.toHaveBeenCalled();
    const rows = Array.from({ length: 201 }, (_, index) => ({ qr_string: `QR-${index + 1}`, accession_number: String(index + 1), books: { title: 'T' } }));
    server.setTableResponse('book_copies', rows.slice(0, 200));
    expect(await getLabelsForSelection('1-200')).toMatchObject({ success: true, missing: { count: 0, examples: [] } });
    server.setTableResponse('book_copies', rows);
    expect(await getLabelsForSelection('1-201')).toMatchObject({ success: false, error: expect.stringContaining('200 labels') });
    server.setTableResponse('book_copies', []);
    expect(await getLabelsForSelection(Array(201).fill('3').join(','))).toMatchObject({ success: true, missing: { count: 1, examples: ['3'] } });
    expect(await getLabelsForSelection('1-999999999999')).toMatchObject({
      success: true, missing: { count: 999999999999, examples: ['1', '2', '3', '4', '5', '6', '7', '8'] },
    });
    server.setTableResponse('book_copies', null, { message: 'down' });
    expect(await getLabelsForSelection('1-201')).toMatchObject({ success: false, error: 'Could not load the labels.' });
    signIn('library_staff');
    await expect(getLabelsForSelection('1-10')).rejects.toThrow('Access denied');
  });

  it('paginates beyond the service row cap and rejects a failed subsequent page', async () => {
    const first = Array.from({ length: 1000 }, (_, i) => ({
      id: `copy-${i}`, accession_number: `ACC-${String(i).padStart(5, '0')}`, status: 'AVAILABLE',
    }));
    const second = [{ id: 'copy-final', accession_number: 'ACC-01000', status: 'LOST' }];
    const query = admin.getTableBuilder('book_copies');
    query.range.mockImplementation((from: number) => createMockQueryBuilder(from ? second : first));
    expect(await getCopyRecordsForExport()).toContain('ACC-01000,,,,LOST');
    expect(query.range.mock.calls).toEqual([[0, 999], [1000, 1999]]);

    query.range.mockImplementation((from: number) => from
      ? createMockQueryBuilder(null, { message: 'Query failed' })
      : createMockQueryBuilder(first));
    await expect(getCopyRecordsForExport()).rejects.toThrow('Failed to export copy records');
  });
});
