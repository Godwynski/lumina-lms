// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bootCleanInstall } from './helpers/pglite-client';

type Message = { topic: string; event: string; payload: { op: string; rows: Record<string, unknown>[] }; private: boolean };

describe('realtime broadcast triggers on real Postgres', () => {
  let db: PGlite;
  let superAdmin: string;
  let librarian: string;
  let patronA: string;
  let patronB: string;

  const account = async (email: string, role: string) => {
    const { rows } = await db.query<{ id: string }>(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1, '{"full_name":"T"}') RETURNING id`, [email]);
    await db.query(`UPDATE public.profiles SET role = $2::public.user_role, status = 'ACTIVE' WHERE id = $1`, [rows[0].id, role]);
    return rows[0].id;
  };
  const messages = async () => (await db.query<Message>('SELECT topic, event, payload, private FROM realtime.messages ORDER BY id')).rows;
  const topicsFor = async (event: string) => (await messages()).filter((m) => m.event === event).map((m) => m.topic).sort();
  const newBook = async (title = 'Noli Me Tangere') =>
    (await db.query<{ id: string }>(`INSERT INTO public.books (title, author) VALUES ($1, 'Rizal') RETURNING id`, [title])).rows[0].id;
  const newCopy = async (bookId: string, accession: string) =>
    (await db.query<{ id: string }>(`INSERT INTO public.book_copies (book_id, accession_number) VALUES ($1, $2) RETURNING id`, [bookId, accession])).rows[0].id;

  /** Rows of realtime.messages a signed-in user may read while joined to `topic` (Realtime Authorization). */
  const visibleAs = async (userId: string, topic: string) => db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true), set_config('realtime.topic', $2, true)`, [userId, topic]);
    await tx.query('SET LOCAL ROLE authenticated');
    const { rows } = await tx.query<{ n: string }>('SELECT count(*) AS n FROM realtime.messages WHERE topic = $1', [topic]);
    return Number(rows[0].n);
  });

  const auditActionsVisibleAs = async (userId: string) => db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    await tx.query('SET LOCAL ROLE authenticated');
    const { rows } = await tx.query<{ action: string }>('SELECT action FROM public.audit_logs ORDER BY action');
    return rows.map((r) => r.action);
  });

  beforeAll(async () => {
    db = await bootCleanInstall();
    superAdmin = await account('sa.100000@alabang.sti.edu.ph', 'super_admin');
    librarian = await account('lib.100001@alabang.sti.edu.ph', 'librarian');
    patronA = await account('a.100002@alabang.sti.edu.ph', 'patron');
    patronB = await account('b.100003@alabang.sti.edu.ph', 'patron');
  });
  beforeEach(async () => { await db.exec('DELETE FROM realtime.messages'); });
  afterAll(() => db.close());

  it('sends a new title to the shared catalog topic with its title and no user ids', async () => {
    const id = await newBook('El Filibusterismo');
    const [message] = (await messages()).filter((m) => m.event === 'books');
    expect(message).toMatchObject({ topic: 'lumina:catalog', private: true, payload: { op: 'INSERT', rows: [{ id, title: 'El Filibusterismo' }] } });
    expect(message.payload.rows[0]).not.toHaveProperty('user_id');
  });

  it('sends one message per statement, not one per row, for bulk writes', async () => {
    await db.exec(`INSERT INTO public.books (title, author) SELECT 'Bulk ' || g, 'A' FROM generate_series(1, 120) g`);
    const books = (await messages()).filter((m) => m.event === 'books');
    expect(books).toHaveLength(1);
    expect(books[0].payload.rows).toHaveLength(50);
  });

  it('sends nothing when a statement changes no rows', async () => {
    await db.exec(`UPDATE public.books SET title = 'x' WHERE false; DELETE FROM public.categories WHERE false`);
    expect(await messages()).toEqual([]);
  });

  it('routes a borrowing record to staff (with user id) and to its borrower only, never to the catalog', async () => {
    const copy = await newCopy(await newBook(), 'ACC-1');
    await db.exec('DELETE FROM realtime.messages');
    await db.query(`INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date) VALUES ($1, $2, now() + interval '3 days')`, [patronA, copy]);
    expect(await topicsFor('borrowing_records')).toEqual(['lumina:staff', `lumina:user:${patronA}`]);
    const staff = (await messages()).find((m) => m.topic === 'lumina:staff')!;
    expect(staff.payload.rows[0]).toMatchObject({ user_id: patronA, book_copy_id: copy });
    const own = (await messages()).find((m) => m.topic === `lumina:user:${patronA}`)!;
    expect(own.payload.rows[0]).toHaveProperty('due_date');
  });

  it('sends a bulk notification once per recipient with their own full rows only', async () => {
    await db.query(`INSERT INTO public.notifications (user_id, title, content) VALUES ($1, 'Due', 'a'), ($1, 'Due', 'b'), ($2, 'Hold', 'c')`, [patronA, patronB]);
    const sent = (await messages()).filter((m) => m.event === 'notifications');
    expect(sent.map((m) => m.topic).sort()).toEqual([`lumina:user:${patronA}`, `lumina:user:${patronB}`].sort());
    const forB = sent.find((m) => m.topic === `lumina:user:${patronB}`)!;
    expect(forB.payload.rows).toEqual([expect.objectContaining({ user_id: patronB, title: 'Hold', content: 'c' })]);
  });

  it('a copy status change also announces the recounted title (count trigger) on the catalog topic', async () => {
    const book = await newBook();
    const copy = await newCopy(book, 'ACC-2');
    await db.exec('DELETE FROM realtime.messages');
    await db.query(`UPDATE public.book_copies SET status = 'MAINTENANCE' WHERE id = $1`, [copy]);
    expect(await topicsFor('book_copies')).toEqual(['lumina:catalog']);
    expect((await messages()).find((m) => m.event === 'books')?.payload.rows[0]).toMatchObject({ id: book });
  });

  it('lets each signed-in user read only the topics they are allowed to join', async () => {
    await newBook();
    await db.query(`INSERT INTO public.notifications (user_id, title, content) VALUES ($1, 'Mine', 'x')`, [patronA]);
    await db.query(`UPDATE public.profiles SET phone = '09171234567' WHERE id = $1`, [patronB]);

    expect(await visibleAs(patronA, 'lumina:catalog')).toBeGreaterThan(0);
    expect(await visibleAs(patronA, `lumina:user:${patronA}`)).toBe(1);
    expect(await visibleAs(patronA, `lumina:user:${patronB}`)).toBe(0);
    expect(await visibleAs(patronA, 'lumina:staff')).toBe(0);
    expect(await visibleAs(librarian, 'lumina:staff')).toBeGreaterThan(0);
  });

  it('stops staff-topic access as soon as a staff account is no longer active', async () => {
    await db.query(`UPDATE public.profiles SET phone = '09170000000' WHERE id = $1`, [patronA]);
    await db.query(`UPDATE public.profiles SET status = 'INACTIVE' WHERE id = $1`, [librarian]);
    try {
      expect(await visibleAs(librarian, 'lumina:staff')).toBe(0);
    } finally {
      await db.query(`UPDATE public.profiles SET status = 'ACTIVE' WHERE id = $1`, [librarian]);
    }
  });

  it('evaluates the staff and manager checks once per query in every policy (initPlan form)', async () => {
    const { rows } = await db.query<{ expr: string }>(`
      SELECT coalesce(qual, '') || ' ' || coalesce(with_check, '') AS expr FROM pg_policies
      WHERE (coalesce(qual, '') || coalesce(with_check, '')) ~ 'is_(staff|manager)\\(\\)'`);
    expect(rows.length).toBeGreaterThan(10);
    for (const { expr } of rows) {
      expect(expr.replace(/\(\s*SELECT\s+(public\.)?is_(staff|manager)\(\)( AS is_(staff|manager))?\s*\)/g, '')).not.toMatch(/is_(staff|manager)\(\)/);
    }
  });

  it('enforces audit_logs RLS: librarian sees own and NULL-actor rows only; super_admin sees all; inactive users and students see none', async () => {
    await db.exec('DELETE FROM public.audit_logs');
    await db.query(
      `INSERT INTO public.audit_logs (admin_id, entity_type, action) VALUES
         ($1, 'system', 'SUPER_ADMIN_ACTION'),
         ($2, 'book', 'LIBRARIAN_ACTION'),
         (NULL, 'system', 'SYSTEM_ACTION')`,
      [superAdmin, librarian],
    );

    expect(await auditActionsVisibleAs(superAdmin)).toEqual(['LIBRARIAN_ACTION', 'SUPER_ADMIN_ACTION', 'SYSTEM_ACTION']);
    expect(await auditActionsVisibleAs(librarian)).toEqual(['LIBRARIAN_ACTION', 'SYSTEM_ACTION']);
    expect(await auditActionsVisibleAs(patronA)).toEqual([]);

    await db.query(`UPDATE public.profiles SET status = 'INACTIVE' WHERE id IN ($1, $2)`, [librarian, superAdmin]);
    try {
      expect(await auditActionsVisibleAs(librarian)).toEqual([]);
      expect(await auditActionsVisibleAs(superAdmin)).toEqual([]);
    } finally {
      await db.query(`UPDATE public.profiles SET status = 'ACTIVE' WHERE id IN ($1, $2)`, [librarian, superAdmin]);
    }
  });

  it('applies the live migration twice without nesting, keeps the audit policy identical, then rolls back to postgres_changes', async () => {
    const sql = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
    const auditPolicyQual = async () => {
      const { rows } = await db.query<{ qual: string }>(
        `SELECT qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'audit_logs' AND policyname = 'Managers can view permitted audit logs'`,
      );
      return rows[0]?.qual;
    };
    const cleanAuditQual = await auditPolicyQual();
    expect(cleanAuditQual).toBeTruthy();

    const migration = sql('supabase/migrations/20261210180000_realtime_broadcast.sql');
    await db.exec(migration);
    await db.exec(migration);
    expect(await auditPolicyQual()).toBe(cleanAuditQual);
    expect(await auditActionsVisibleAs(librarian)).toEqual(['LIBRARIAN_ACTION', 'SYSTEM_ACTION']);
    expect(await auditActionsVisibleAs(patronA)).toEqual([]);
    const { rows } = await db.query<{ expr: string }>(`SELECT coalesce(qual, '') || coalesce(with_check, '') AS expr FROM pg_policies WHERE (coalesce(qual, '') || coalesce(with_check, '')) ~ 'is_staff'`);
    expect(rows.some((r) => /SELECT\s*\(\s*SELECT/i.test(r.expr))).toBe(false);
    await newBook('After migration');
    expect(await topicsFor('books')).toEqual(['lumina:catalog']);

    await db.exec(sql('supabase/rollback/20261210_undo_realtime_broadcast.sql'));
    await db.exec('DELETE FROM realtime.messages');
    await newBook('After rollback');
    expect(await messages()).toEqual([]);
    const published = await db.query<{ tablename: string }>(`SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime'`);
    expect(published.rows.map((r) => r.tablename)).toEqual(expect.arrayContaining(['books', 'notifications', 'borrowing_records']));
  });
});
