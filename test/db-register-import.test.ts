// @vitest-environment node
import * as XLSX from 'xlsx';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockRegisterSheets } from '@/lib/demo/register';
import { compareWithSaved, parseRegisterJson, parseRegisterWorkbook, planRegisterBatches, type RegisterParse, type RegisterTitle } from '@/lib/register-import';
import { bootCleanInstall, pgliteClient } from './helpers/pglite-client';

const state = vi.hoisted(() => ({ client: null as unknown, role: 'librarian' }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => state.client }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => state.client }));
vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn }));

import { getSavedRegisterCopies, importRegisterBatch } from '@/lib/actions/catalog/import-export';

function readMock(titles = 30): RegisterParse {
  const book = XLSX.utils.book_new();
  for (const { name, rows } of mockRegisterSheets(titles)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return parseRegisterWorkbook(XLSX, XLSX.read(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), { type: 'array' }))!;
}

const send = (titles: RegisterTitle[], batch = 1, batches = 1) => importRegisterBatch({ fileName: 'mock.xlsx', batch, batches, titles });

describe('register import on real Postgres', () => {
  let db: PGlite;
  let librarian: string;
  const count = async (table: string) => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM public.${table}`)).rows[0].n);
  const account = async (email: string, role: string) => {
    const { rows } = await db.query<{ id: string }>(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1, '{"full_name":"T"}') RETURNING id`, [email]);
    await db.query(`UPDATE public.profiles SET role = $2::public.user_role, status = 'ACTIVE' WHERE id = $1`, [rows[0].id, role]);
    return rows[0].id;
  };
  const importAll = async (parse: RegisterParse) => {
    const { titles } = compareWithSaved(parse, await getSavedRegisterCopies());
    const batches = planRegisterBatches(titles, 20);
    for (const [index, batch] of batches.entries()) {
      expect(await send(batch, index + 1, batches.length)).toMatchObject({ success: true });
    }
    return batches.length;
  };

  beforeAll(async () => {
    db = await bootCleanInstall();
    librarian = await account('lib.123456@alabang.sti.edu.ph', 'librarian');
  });
  beforeEach(async () => {
    await db.exec('DELETE FROM public.audit_logs; DELETE FROM public.book_copies; DELETE FROM public.books; DELETE FROM public.categories;');
    state.client = pgliteClient(db, librarian);
  });
  afterAll(() => db.close());

  it('imports a 9,000-copy JSON register with CSV-equivalent rows and resumes after an interruption', async () => {
    const records = Array.from({ length: 9_000 }, (_, index) => ({
      title: index < 1_001 ? 'Large collection' : `Volume ${Math.floor(index / 30) + 1}`,
      author: 'A. Reyes',
      accession_number: String(index + 1).padStart(6, '0'),
    }));
    const register = parseRegisterJson(records)!;
    const csv = ['title,author,accession_number', ...records.map((row) => Object.values(row).join(','))].join('\n');
    const csvRegister = parseRegisterWorkbook(XLSX, XLSX.read(csv, { type: 'string', raw: true }))!;
    const accessions = (parsed: RegisterParse) => parsed.titles.flatMap(({ copies }) => copies.map((copy) => copy.accession_number));
    expect(register.totalRows).toBe(9_000);
    expect(register.blocked).toEqual([]);
    expect(register.titles[0].copies).toHaveLength(1_001);
    expect(accessions(register)).toEqual(accessions(csvRegister));
    const planned = planRegisterBatches(register.titles);
    expect(planned.length).toBeGreaterThan(1);
    const save = async (batches: RegisterTitle[][]) => {
      for (const [index, titles] of batches.entries()) {
        const copies = titles.reduce((total, title) => total + title.copies.length, 0);
        expect(await importRegisterBatch({ fileName: 'register.json', batch: index + 1, batches: batches.length, titles }))
          .toMatchObject({ success: true, data: { copies } });
      }
    };
    await save(planned.slice(0, 1));
    const progress = compareWithSaved(register, await getSavedRegisterCopies());
    expect(progress.alreadySaved).toBeGreaterThan(0);
    expect(progress.alreadySaved).toBeLessThan(9_000);
    await save(planRegisterBatches(progress.titles));
    const saved = await getSavedRegisterCopies();
    expect(new Set(saved.map((copy) => copy.accession_number))).toEqual(new Set(accessions(register)));
    expect(compareWithSaved(register, saved)).toMatchObject({ titles: [], blocked: [], alreadySaved: 9_000 });
  }, 60_000);

  it('saves every importable copy exactly, then changes nothing the second time', async () => {
    const parse = readMock();
    const expected = parse.titles.flatMap(({ copies }) => copies);
    expect(await importAll(parse)).toBeGreaterThan(2);
    const before = [await count('books'), await count('book_copies')];
    expect(before).toEqual([parse.titles.length, expected.length]);

    // Each copy reads back as its own row of the register, through its own value or its title's.
    const { rows } = await db.query<Record<string, string | null>>(`SELECT c.accession_number, coalesce(c.section, b.section) AS section,
      coalesce(c.location, b.location) AS location, coalesce(c.call_number, b.dewey_decimal) AS call_number, b.total_copies, c.accession_sort
      FROM public.book_copies c JOIN public.books b ON b.id = c.book_id`);
    const byNumber = new Map(rows.map((row) => [row.accession_number, row]));
    for (const copy of expected) {
      const row = byNumber.get(copy.accession_number)!;
      for (const field of ['section', 'location', 'call_number'] as const) if (copy[field]) expect(row[field]).toBe(copy[field]);
    }
    expect(byNumber.get('90002a')!.accession_sort).toBe(90002);
    expect((await db.query(`SELECT section, location FROM public.book_copies WHERE accession_number = '90001'`)).rows).toEqual([{ section: null, location: null }]);
    expect((await db.query(`SELECT name FROM public.categories WHERE name = 'General Works'`)).rows).toHaveLength(1);

    expect(await importAll(readMock())).toBe(0);
    // Even without the preview check, sending the same batch again saves nothing.
    expect(await send(planRegisterBatches(parse.titles)[0])).toMatchObject({ success: true, data: { titles: 0, copies: 0 } });
    expect([await count('books'), await count('book_copies')]).toEqual(before);
    expect(compareWithSaved(readMock(), await getSavedRegisterCopies())).toMatchObject({ titles: [], alreadySaved: expected.length });
  });

  it('keeps earlier batches after a failure, saves none of the failed one, and resumes', async () => {
    const parse = readMock();
    const batches = planRegisterBatches(parse.titles, 20);
    expect(await send(batches[0], 1, batches.length)).toMatchObject({ success: true });
    const afterFirst = [await count('books'), await count('book_copies')];

    const broken = [batches[1][0], { ...batches[1][1], copies: [{ ...batches[1][1].copies[0], accession_number: batches[1][0].copies[0].accession_number }] }];
    expect(await send(broken, 2, batches.length)).toMatchObject({ success: false, error: expect.stringContaining('Nothing in this batch was saved') });
    expect([await count('books'), await count('book_copies')]).toEqual(afterFirst);

    await importAll(parse);
    expect([await count('books'), await count('book_copies')]).toEqual([parse.titles.length, parse.titles.flatMap(({ copies }) => copies).length]);
  });

  it('adds later copies to the saved title, storing only what differs', async () => {
    const parse = readMock();
    const sea = parse.titles.find(({ book }) => book.title === 'Sea Charts' && book.edition === 'Vol. 1')!;
    await send([{ ...sea, copies: sea.copies.slice(0, 1) }]);
    await send([{ ...sea, book: { ...sea.book, title: 'SEA CHARTS' }, copies: sea.copies.slice(1) }]);
    expect(await count('books')).toBe(1);
    expect((await db.query(`SELECT accession_number, section, location, call_number FROM public.book_copies ORDER BY accession_sort, accession_number`)).rows).toEqual([
      { accession_number: '90001', section: null, location: null, call_number: null },
      { accession_number: '90002', section: null, location: null, call_number: null },
      { accession_number: '90002a', section: 'Filipiniana', location: 'V-A', call_number: null },
    ]);
  });

  it('finds saved numbers past the first 1,000 copies and leaves automatic numbers out', async () => {
    const parse = readMock(600);
    for (const batch of planRegisterBatches(parse.titles)) expect(await send(batch)).toMatchObject({ success: true });
    await db.exec(`INSERT INTO public.book_copies (book_id) SELECT id FROM public.books LIMIT 1`);
    const saved = await getSavedRegisterCopies();
    expect(saved).toHaveLength(parse.titles.flatMap(({ copies }) => copies).length);
    expect(saved.length).toBeGreaterThan(1200);
    expect(saved.some(({ accession_number }) => accession_number.startsWith('ACC-'))).toBe(false);
  });

  it('writes one audit entry per batch and refuses other roles and bad input', async () => {
    const { titles } = readMock();
    await send(titles.slice(0, 3), 1, 1);
    const registerLogs = async () => (await db.query<{ admin_id: string; entity_type: string; entity_id: string | null; action: string; reason: string; details: Record<string, unknown> }>(
      `SELECT admin_id, entity_type, entity_id, action, reason, details FROM public.audit_logs WHERE action = 'register_import' ORDER BY created_at, id`
    )).rows;
    const firstLogs = await registerLogs();
    expect(firstLogs).toHaveLength(1);
    expect(firstLogs[0]).toMatchObject({
      admin_id: librarian,
      entity_type: 'book',
      entity_id: null,
      action: 'register_import',
      reason: 'Register import, batch 1 of 1: 3 titles, 6 copies.',
      details: expect.objectContaining({
        fileName: 'mock.xlsx', batch: 1, batches: 1, titles: 3, copies: 6, accessionFrom: '1', accessionTo: '6',
      }),
    });

    expect(await importRegisterBatch({ fileName: 'x', batch: 1, batches: 1, titles: [{ book: titles[0].book, copies: [{ ...titles[0].copies[0], accession_number: 'ACC-9' }] }] }))
      .toMatchObject({ success: false, error: 'Validation failed' });
    const staff = await account('staff.123457@alabang.sti.edu.ph', 'library_staff');
    state.client = pgliteClient(db, staff);
    expect(await send(titles.slice(3, 5))).toMatchObject({ success: false, error: 'Unauthorized access' });
    await expect(getSavedRegisterCopies()).rejects.toThrow();
    expect(await count('books')).toBe(3);
    expect(await registerLogs()).toHaveLength(1);
  });
});
