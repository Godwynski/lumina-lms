// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { isValidPolicyValue } from '@/lib/actions/policy-constants';
import { libraryDate } from '@/lib/copy-acquisition';

const SCHEMA_SQL = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/schema_clean_install.sql'),
  'utf8'
);

const SUPABASE_PRELUDE = `
  DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE SCHEMA IF NOT EXISTS storage;

  CREATE TABLE IF NOT EXISTS auth.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE,
    raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
    raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now()
  );

  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;

  CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  $$;

  CREATE TABLE IF NOT EXISTS storage.buckets (
    id text PRIMARY KEY,
    name text,
    public boolean DEFAULT false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );

  CREATE TABLE IF NOT EXISTS storage.objects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket_id text,
    name text,
    owner uuid,
    created_at timestamptz DEFAULT now()
  );

  CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT string_to_array(regexp_replace(name, '/[^/]+$', ''), '/');
  $$;

  CREATE PUBLICATION supabase_realtime;

  GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
  GRANT ALL ON TABLE storage.objects TO anon, authenticated, service_role;
  GRANT ALL ON TABLE storage.buckets TO anon, authenticated, service_role;
`;

type DbRole = 'anon' | 'authenticated' | 'service_role';

const RENAME_LOAN_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261130140000_rename_loan_to_borrow.sql'), 'utf8');

const HOLDINGS_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261202120000_library_holdings.sql'), 'utf8');
const AUDIT_COVERAGE_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261202180000_audit_coverage.sql'), 'utf8');
const BORROW_IDEMPOTENCY_SQL = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/migrations/20261209180000_rename_checkout_idempotency_to_borrow.sql'),
  'utf8'
);
const BORROW_IDEMPOTENCY_ROLLBACK_SQL = fs.readFileSync(
  path.resolve(process.cwd(), 'supabase/rollback/20261209_undo_rename_checkout_idempotency_to_borrow.sql'),
  'utf8'
);
const SEMESTRAL_PENDING_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261210090000_semestral_reset_pending.sql'), 'utf8');
const UNDO_SEMESTRAL_PENDING_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261210_undo_semestral_reset_pending.sql'), 'utf8');
const HISTORY_CONDITION_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261210100000_history_book_condition.sql'), 'utf8');
const UNDO_HISTORY_CONDITION_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261210_undo_history_book_condition.sql'), 'utf8');
const FICTION_PERIODS_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261210120000_fiction_borrow_periods.sql'), 'utf8');
const UNDO_FICTION_PERIODS_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261210_undo_fiction_borrow_periods.sql'), 'utf8');
const SEED_SETTINGS_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261210110000_seed_hold_and_reminder_settings.sql'), 'utf8');
const BOOK_CONDITION_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261209120000_book_condition_check.sql'), 'utf8');
const ATOMIC_AUDIT_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261202200000_atomic_audit_writes.sql'), 'utf8');
const UNDO_ATOMIC_AUDIT_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261202_undo_atomic_audit_writes.sql'), 'utf8');

const NEW_COPY_QUEUE_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261202220000_new_copies_join_hold_queue.sql'), 'utf8');
const UNDO_NEW_COPY_QUEUE_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261202_undo_new_copies_join_hold_queue.sql'), 'utf8');
const ALERTS_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261204090000_consistent_library_alerts.sql'), 'utf8');

async function bootLuminaDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pg_trgm, uuid_ossp } });
  await db.exec(SUPABASE_PRELUDE);
  await db.exec(SCHEMA_SQL);
  // Older migrations below still use the pre-rename table name; the rename migration runs last.
  await db.exec(BORROW_IDEMPOTENCY_ROLLBACK_SQL);
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261116_undo_rename_role_values.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261116200000_rename_role_values.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261117120000_qa_circulation_fixes.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261117130000_rls_tightening.sql'), 'utf8'));
  // The clean install has the newer history return type; drop it so the older migrations replay in order.
  await db.exec('DROP FUNCTION IF EXISTS public.get_borrowing_history_v2(uuid, int, int, text, text, text, text);');
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261117140000_history_sort.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261119050000_stable_borrowing_history_sort.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261119043439_books_sort_indexes.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261119120000_book_copy_lifecycle.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261122120000_profile_status_guard.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261127031000_remove_demo_access.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261130120000_staff_ids_annual_reset_schema_sync.sql'), 'utf8'));
  await db.exec(RENAME_LOAN_SQL);
  await db.exec(HOLDINGS_SQL);
  await db.exec(AUDIT_COVERAGE_SQL);
  await db.exec(ATOMIC_AUDIT_SQL);
  await db.exec(NEW_COPY_QUEUE_SQL);
  await db.exec(ALERTS_SQL);
  await db.exec(BORROW_IDEMPOTENCY_SQL);
  await db.exec(SEMESTRAL_PENDING_SQL);
  await db.exec(HISTORY_CONDITION_SQL);
  await db.exec(SEED_SETTINGS_SQL);
  await db.exec(FICTION_PERIODS_SQL);
  return db;
}

async function withRole<T>(
  db: PGlite,
  role: DbRole,
  userId: string | null,
  fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${role}`);
    if (role === 'authenticated' && userId) {
      await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
      await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ role: 'authenticated', sub: userId }),
      ]);
    } else if (role === 'service_role') {
      await tx.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
      await tx.query(`SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
    } else {
      await tx.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
      await tx.query(`SELECT set_config('request.jwt.claims', '{"role":"anon"}', true)`);
    }
    return fn(tx);
  });
}

async function createUser(
  db: PGlite,
  opts: {
    email: string;
    fullName: string;
    role?: 'super_admin' | 'librarian' | 'library_staff' | 'patron';
    status?: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
    cardStatus?: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
  }
): Promise<{ id: string; cardNumber: string; studentId: string | null }> {
  const userRes = await db.query<{ id: string }>(
    `INSERT INTO auth.users (email, raw_user_meta_data)
     VALUES ($1, $2::jsonb)
     RETURNING id`,
    [opts.email, JSON.stringify({ full_name: opts.fullName })]
  );
  const id = userRes.rows[0].id;

  if (opts.role) {
    await db.query(`UPDATE public.profiles SET role = $1::public.user_role WHERE id = $2`, [opts.role, id]);
  }
  if (opts.status) {
    await db.query(`UPDATE public.profiles SET status = $1 WHERE id = $2`, [opts.status, id]);
  }
  if (opts.cardStatus) {
    await db.query(`UPDATE public.library_cards SET status = $1 WHERE user_id = $2`, [opts.cardStatus, id]);
  }

  const infoRes = await db.query<{ card_number: string; student_id: string | null }>(
    `SELECT lc.card_number, p.student_id
     FROM public.library_cards lc
     JOIN public.profiles p ON p.id = lc.user_id
     WHERE p.id = $1`,
    [id]
  );

  return {
    id,
    cardNumber: infoRes.rows[0].card_number,
    studentId: infoRes.rows[0].student_id,
  };
}

async function createBookWithCopies(
  db: PGlite,
  opts: {
    title: string;
    author?: string;
    isbn?: string;
    categoryId?: string | null;
    section?: string | null;
    isActive?: boolean;
    copyStatuses?: Array<'AVAILABLE' | 'BORROWED' | 'MAINTENANCE' | 'LOST' | 'RESERVED'>;
  }
): Promise<{ bookId: string; copies: Array<{ id: string; qr: string; accession: string }> }> {
  const bookRes = await db.query<{ id: string }>(
    `INSERT INTO public.books (title, author, isbn, category_id, section, is_active)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      opts.title,
      opts.author ?? 'Default Author',
      opts.isbn ?? null,
      opts.categoryId ?? null,
      opts.section ?? null,
      opts.isActive ?? true,
    ]
  );
  const bookId = bookRes.rows[0].id;
  const copies: Array<{ id: string; qr: string; accession: string }> = [];

  for (const st of opts.copyStatuses ?? ['AVAILABLE']) {
    const cRes = await db.query<{ id: string; qr_string: string; accession_number: string }>(
      `INSERT INTO public.book_copies (book_id, status)
       VALUES ($1, $2)
       RETURNING id, qr_string, accession_number`,
      [bookId, st]
    );
    copies.push({
      id: cRes.rows[0].id,
      qr: cRes.rows[0].qr_string,
      accession: cRes.rows[0].accession_number,
    });
  }

  return { bookId, copies };
}

describe('Book copy acquisition and disposition', () => {
  it('creates private per-copy acquisition details and rolls back an invalid batch', async () => {
    const db = await bootLuminaDb();
    try {
      const { bookId } = await createBookWithCopies(db, { title: 'Batch' });
      const create = (rows: object[]) => withRole(db, 'service_role', null, tx =>
        tx.query<{ id: string }>('select id from public.create_book_copy_batch($1::jsonb)', [JSON.stringify(rows)]));
      const acquired = { book_id: bookId, acquisition: { method: 'PURCHASED', acquiredOn: '2024-02-29', purchasePrice: '125.50' } };
      const copies = await create([acquired, acquired]);
      expect(copies.rows).toHaveLength(2);
      const read = await db.query('select acquisition_method, acquired_on::text, purchase_price::text from public.book_copy_lifecycle order by copy_id');
      expect(read.rows).toEqual(Array(2).fill({ acquisition_method: 'PURCHASED', acquired_on: '2024-02-29', purchase_price: '125.50' }));
      await expect(create([acquired, { ...acquired, acquisition: { method: 'DONATED', purchasePrice: '1' } }])).rejects.toThrow();
      expect((await db.query('select total_copies, available_copies from public.books where id = $1', [bookId])).rows).toEqual([{ total_copies: 3, available_copies: 3 }]);
      await expect(withRole(db, 'authenticated', null, tx => tx.query('select * from public.book_copy_lifecycle'))).rejects.toThrow(/permission denied/i);
      await expect(withRole(db, 'authenticated', null, tx => tx.query("select public.create_book_copy_batch('[]')"))).rejects.toThrow(/permission denied/i);
    } finally {
      await db.close();
    }
  });

  it('keeps retired copy identities and history out of stock and release flows', async () => {
    const db = await bootLuminaDb();
    try {
      const librarian = await createUser(db, { email: 'lifecycle-lib@alabang.sti.edu.ph', fullName: 'Librarian', role: 'librarian', status: 'ACTIVE' });
      const patron = await createUser(db, { email: 'lifecycle.111111@alabang.sti.edu.ph', fullName: 'Patron', role: 'patron', status: 'ACTIVE' });
      const { bookId, copies: [sold, donated] } = await createBookWithCopies(db, { title: 'Retired', copyStatuses: ['AVAILABLE', 'AVAILABLE'] });
      await expect(withRole(db, 'authenticated', librarian.id, tx =>
        tx.query("update public.book_copies set status='LOST' where id=$1", [sold.id]))).rejects.toThrow(/through inventory/i);
      const change = (actor: string, id: string, change: object) => withRole(db, 'service_role', null, tx =>
        tx.query('select public.change_book_copy_lifecycle($1, $2, $3::jsonb)', [actor, id, JSON.stringify(change)]));
      await expect(change(patron.id, sold.id, { status: 'SOLD', occurredOn: '2024-05-01', saleAmount: '0' })).rejects.toThrow(/unauthorized/i);
      await change(librarian.id, sold.id, { status: 'SOLD', occurredOn: '2024-05-01', saleAmount: '0' });
      await change(librarian.id, donated.id, { status: 'DONATED_OUT', occurredOn: '2024-05-02' });
      await expect(change(librarian.id, sold.id, { status: 'LOST', occurredOn: '2024-05-03' })).rejects.toThrow(/already.*circulation/i);
      await db.query('select public.release_copy($1)', [sold.id]);
      expect((await db.query('select status, qr_string from public.book_copies where id = $1', [sold.id])).rows).toEqual([{ status: 'SOLD', qr_string: sold.qr }]);
      expect((await db.query('select total_copies, available_copies from public.books where id = $1', [bookId])).rows).toEqual([{ total_copies: 0, available_copies: 0 }]);
      expect((await db.query("select subject_copy_id, new_value->>'sale_amount' as amount from public.audit_log_records where subject_book_id = $1 and action = 'update_copy_sold'", [bookId])).rows)
        .toEqual([{ subject_copy_id: sold.id, amount: '0.00' }]);
      const res = await withRole(db, 'authenticated', patron.id, tx =>
        tx.query<{ result: { code: string } }>('select public.create_reservation_atomic($1,$2) as result', [patron.id, bookId]));
      expect(res.rows[0].result.code).toBe('NO_CIRCULATING_COPIES');
    } finally {
      await db.close();
    }
  });

  it('keeps checkout, the reservation queue, a recorded loss and a later return consistent', async () => {
    const db = await bootLuminaDb();
    try {
      const staff = await createUser(db, { email: 'copy-lib@alabang.sti.edu.ph', fullName: 'Librarian', role: 'librarian', status: 'ACTIVE' });
      const borrower = await createUser(db, { email: 'copy.111111@alabang.sti.edu.ph', fullName: 'Borrower', status: 'ACTIVE', cardStatus: 'ACTIVE' });
      const waiter = await createUser(db, { email: 'copy.222222@alabang.sti.edu.ph', fullName: 'Waiter', status: 'ACTIVE', cardStatus: 'ACTIVE' });
      const { bookId, copies: [borrowed, sellable] } = await createBookWithCopies(db, { title: 'Circulation', copyStatuses: ['AVAILABLE', 'MAINTENANCE'] });
      const change = (copyId: string, status: string, saleAmount?: string) => db.query<{ result: { queueWaiting: boolean } }>(
        'select public.change_book_copy_lifecycle($1, $2, $3::jsonb) as result',
        [staff.id, copyId, JSON.stringify({ status, occurredOn: libraryDate(), saleAmount })]);
      const checkout = (qr: string, key: string) => db.query<{ result: {ok: boolean; code?: string} }>(
        'select public.process_qr_checkout($1,$2,$3,$4,false) as result', [staff.id, borrower.cardNumber, qr, key]);
      expect((await checkout(borrowed.qr, 'lifecycle-first-borrow')).rows[0].result.ok).toBe(true);
      await expect(db.query('select public.change_book_copy_lifecycle($1,$2,$3::jsonb)',
        [staff.id, borrowed.id, JSON.stringify({ status: 'LOST', occurredOn: '2024-01-01' })])).rejects.toThrow(/latest loss or borrowing activity/i);
      await expect(change(borrowed.id, 'SOLD', '15')).rejects.toThrow(/return or recover/i);
      expect((await withRole(db, 'authenticated', waiter.id, tx =>
        tx.query<{ result: { status: string } }>('select public.create_reservation_atomic($1,$2) as result', [waiter.id, bookId]))).rows[0].result.status).toBe('ACTIVE');
      expect((await change(borrowed.id, 'LOST')).rows[0].result.queueWaiting).toBe(true);
      expect((await db.query('select status, returned_at from public.borrowing_records where book_copy_id=$1', [borrowed.id])).rows)
        .toEqual([{ status: 'LOST', returned_at: null }]);
      await expect(change(sellable.id, 'SOLD', '15')).rejects.toThrow(/last copy/i);
      const returned = await db.query<{ result: { ok: boolean } }>(
        'select public.process_qr_return($1,$2,$3,false) as result', [staff.id, borrowed.qr, 'lifecycle-return']);
      expect(returned.rows[0].result.ok).toBe(true);
      expect((await db.query('select status from public.book_copies where id=$1', [borrowed.id])).rows).toEqual([{ status: 'RESERVED' }]);
      expect((await db.query('select last_lost_on::text from public.book_copy_lifecycle where copy_id=$1', [borrowed.id])).rows)
        .toEqual([{ last_lost_on: libraryDate() }]);
      await expect(change(borrowed.id, 'DONATED_OUT')).rejects.toThrow(/on hold/i);
      await change(sellable.id, 'SOLD', '15');
      expect((await checkout(sellable.qr, 'lifecycle-retired-scan')).rows[0].result.ok).toBe(false);
    } finally {
      await db.close();
    }
  });

  it('allocates initial copies and records ISBN retry summaries without duplicating copies', async () => {
    const db = await bootLuminaDb();
    try {
      const acquisition = JSON.stringify({ method: 'DONATED', acquiredOn: '2024-02-29' });
      const created = await db.query<{ result: { id: string; copyIds: string[] } }>(
        'select public.create_book_with_acquisition($1,$2,$3) as result',
        [JSON.stringify({ title: 'Donation', author: 'A' }), 2, acquisition]);
      const { id, copyIds } = created.rows[0].result;
      expect(copyIds).toHaveLength(2);
      expect((await db.query(
        'select acquisition_method, purchase_price from public.book_copy_lifecycle l join public.book_copies c on c.id = l.copy_id where c.book_id=$1', [id])).rows)
        .toEqual(Array(2).fill({ acquisition_method: 'DONATED', purchase_price: null }));

      const job = '00000000-0000-4000-8000-000000000001';
      await db.query('select public.catalog_import_enqueue($1,null,$2,$3)', [
        job, 'Batch', JSON.stringify([{ mode: 'create', isbn: '9781492040347', requested_copies: 2 }, { mode: 'create', isbn: '9780132350884', requested_copies: 1 }]),
      ]);
      const claim = await db.query<{ id: string; lease: string }>('select id, lease from public.catalog_import_claim()');
      const item = claim.rows[0];
      const metadata = JSON.stringify({ title: 'Imported', author: 'A' });
      await db.query('select public.catalog_import_apply_book($1,$2,$3)', [item.id, item.lease, metadata]);
      await db.query('select public.catalog_import_apply_book($1,$2,$3)', [item.id, item.lease, metadata]);
      const second = claim.rows[1];
      await db.query('select public.catalog_import_apply_book($1,$2,$3)', [second.id, second.lease, metadata]);
      const auditRows = await db.query<{ id: string; details: { jobId: string } }>("select id, details from public.audit_logs where action='create_isbn_import'");
      expect(auditRows.rows).toHaveLength(2);
      expect(new Set(auditRows.rows.map(row => row.id)).size).toBe(2);
      expect(auditRows.rows.every(row => row.details.jobId === job)).toBe(true);
      await expect(db.query("update public.audit_logs set reason='changed' where id=$1", [auditRows.rows[0].id])).rejects.toThrow(/append.only/i);
      for (const role of ['anon', 'authenticated', 'service_role']) {
        await expect(db.transaction(async tx => {
          await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role })]);
          await tx.query("update public.audit_logs set reason='changed' where id=$1", [auditRows.rows[0].id]);
        })).rejects.toThrow(/append.only/i);
      }
      for (const role of ['anon', 'authenticated']) {
        await expect(db.transaction(async tx => {
          await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role })]);
          await tx.query('delete from public.audit_logs where id=$1', [auditRows.rows[0].id]);
        })).rejects.toThrow(/append.only/i);
      }
      const audit = await db.query<{ details: { copyIds: string[]; copiesCount: number } }>(
        "select details from public.audit_logs where action='create_isbn_import'");
      expect(audit.rows).toHaveLength(2);
      const twoCopies = audit.rows.find(row => row.details.copiesCount === 2);
      expect(twoCopies).toBeDefined();
      expect(new Set(twoCopies!.details.copyIds).size).toBe(2);
      expect((await db.query('select count(*)::int as count from public.book_copy_lifecycle')).rows[0]).toEqual({ count: 2 });
      await withRole(db, 'service_role', null, tx => tx.query('delete from public.audit_logs where id=$1', [auditRows.rows[0].id]));
      await db.query('delete from public.audit_logs where id=$1', [auditRows.rows[1].id]);
      expect((await db.query("select id from public.audit_logs where action='create_isbn_import'")).rows).toHaveLength(0);
      expect((await db.query("select has_function_privilege('authenticated', 'public.guard_audit_logs_append_only()', 'execute') as allowed")).rows[0]).toEqual({ allowed: false });
    } finally {
      await db.close();
    }
  });

  it('applies spreadsheet titles, categories and copy additions in one transaction', async () => {
    const db = await bootLuminaDb();
    try {
      const { bookId } = await createBookWithCopies(db, { title: 'Existing' });
      const titles = [{ book: { title: 'Imported', author: 'A' }, categoryName: 'Imported category', acquisitions: [null] }];
      const applySheet = (copies: object[]) => withRole(db, 'service_role', null, tx =>
        tx.query<{ result: { books: Array<{ id: string; title: string; copyIds: string[] }>; copyIds: string[] } }>(
          'select public.apply_catalog_spreadsheet($1::jsonb, $2::jsonb) as result', [JSON.stringify(titles), JSON.stringify(copies)],
        ));
      await expect(applySheet([{ book_id: bookId, acquisition: { method: 'DONATED', purchasePrice: '4' } }])).rejects.toThrow();
      expect((await db.query("select id from public.books where title = 'Imported'")).rows).toHaveLength(0);
      expect((await db.query("select id from public.categories where name = 'Imported category'")).rows).toHaveLength(0);
      expect((await db.query('select id from public.book_copies')).rows).toHaveLength(1);

      const { result } = (await applySheet([{ book_id: bookId, acquisition: { method: 'DONATED', acquiredOn: '2024-02-29' } }])).rows[0];
      expect(result.books).toEqual([expect.objectContaining({ title: 'Imported', copyIds: [expect.any(String)] })]);
      expect(result.copyIds).toHaveLength(2);
      expect((await db.query('select total_copies from public.books where id=$1', [bookId])).rows).toEqual([{ total_copies: 2 }]);
      expect((await db.query("select name from public.categories where name = 'Imported category'")).rows).toHaveLength(1);
    } finally {
      await db.close();
    }
  });

  it('releases a recovered copy once and never overwrites a new hold', async () => {
    const db = await bootLuminaDb();
    try {
      const patron = await createUser(db, { email: 'hold.111111@alabang.sti.edu.ph', fullName: 'Patron', status: 'ACTIVE' });
      const { bookId, copies: [copy] } = await createBookWithCopies(db, { title: 'Found', copyStatuses: ['LOST'] });
      await db.query("insert into public.reservations (user_id, book_id, status, queue_position) values ($1,$2,'ACTIVE',1)", [patron.id, bookId]);
      const recover = () => withRole(db, 'service_role', null, tx => tx.query('select public.recover_book_copy($1,$2)', [copy.id, 'LOST']));
      await recover();
      await expect(recover()).rejects.toThrow(/changed/i);
      expect((await db.query('select status, copy_id from public.reservations where book_id=$1', [bookId])).rows)
        .toEqual([{ status: 'READY', copy_id: copy.id }]);
      expect((await db.query('select status from public.book_copies where id=$1', [copy.id])).rows)
        .toEqual([{ status: 'RESERVED' }]);
    } finally {
      await db.close();
    }
  });
});

describe('Circulation RPCs: process_qr_checkout, process_qr_return & release_copy', () => {
  let db: PGlite;
  let admin: { id: string; cardNumber: string };
  let librarian: { id: string; cardNumber: string };
  let student1: { id: string; cardNumber: string };
  let student2: { id: string; cardNumber: string };
  let pendingStudent: { id: string; cardNumber: string };

  beforeEach(async () => {
    db = await bootLuminaDb();
    admin = await createUser(db, { email: 'admin@alabang.sti.edu.ph', fullName: 'Admin User' });
    librarian = await createUser(db, {
      email: 'lib@alabang.sti.edu.ph',
      fullName: 'Librarian User',
      role: 'librarian',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    student1 = await createUser(db, {
      email: 'juan.111111@alabang.sti.edu.ph',
      fullName: 'Juan Dela Cruz',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    student2 = await createUser(db, {
      email: 'maria.222222@alabang.sti.edu.ph',
      fullName: 'Maria Clara',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    pendingStudent = await createUser(db, {
      email: 'pending.333333@alabang.sti.edu.ph',
      fullName: 'Pending Patron',
      status: 'PENDING',
      cardStatus: 'PENDING',
    });
  });

  afterAll(async () => {
    if (db) await db.close();
  });

  it('process_qr_checkout supports previewOnly without mutating state, then commits checkout and updates counts', async () => {
    const { bookId, copies } = await createBookWithCopies(db, {
      title: 'Design Patterns',
      copyStatuses: ['AVAILABLE'],
    });

    const preview = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, $4, true) AS res`,
      [librarian.id, student1.cardNumber, copies[0].qr, 'key-preview']
    );
    expect(preview.rows[0].res).toMatchObject({
      ok: true,
      preview: true,
      student_name: 'Juan Dela Cruz',
      book_title: 'Design Patterns',
    });
    expect(preview.rows[0].res.due_date).toBeTruthy();

    // Verify preview did not mutate copy, book counts, borrowing_records, or idempotency table
    const copyAfterPreview = await db.query<{ status: string }>(`SELECT status FROM public.book_copies WHERE id = $1`, [copies[0].id]);
    expect(copyAfterPreview.rows[0].status).toBe('AVAILABLE');
    expect((await db.query(`SELECT id FROM public.borrowing_records`)).rows).toHaveLength(0);
    expect((await db.query(`SELECT id FROM public.borrow_idempotency`)).rows).toHaveLength(0);

    // Commit checkout
    const commit = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, $4, false) AS res`,
      [librarian.id, student1.cardNumber, copies[0].qr, 'key-commit-1']
    );
    expect(commit.rows[0].res).toMatchObject({
      ok: true,
      student_name: 'Juan Dela Cruz',
      book_title: 'Design Patterns',
    });
    const borrowingId = commit.rows[0].res.borrowing_id as string;
    expect(borrowingId).toBeTruthy();

    const copyAfterCommit = await db.query<{ status: string }>(`SELECT status FROM public.book_copies WHERE id = $1`, [copies[0].id]);
    expect(copyAfterCommit.rows[0].status).toBe('BORROWED');

    const bookAfterCommit = await db.query<{ available_copies: number }>(`SELECT available_copies FROM public.books WHERE id = $1`, [bookId]);
    expect(bookAfterCommit.rows[0].available_copies).toBe(0);

    const recordRes = await db.query<{ status: string; processed_by: string; days_diff: number }>(
      `SELECT status::text, processed_by, ROUND(EXTRACT(EPOCH FROM (due_date - borrowed_at)) / 86400)::int AS days_diff
       FROM public.borrowing_records WHERE id = $1`,
      [borrowingId]
    );
    expect(recordRes.rows[0]).toEqual({
      status: 'ACTIVE',
      processed_by: librarian.id,
      days_diff: 3, // an unmarked title is non-fiction: 3 days
    });

    // Book-condition check: the migration re-applies cleanly on the clean install, and the
    // record accepts the four conditions; "Other" needs remarks, unknown values are refused.
    await db.exec(BOOK_CONDITION_SQL);
    const setCondition = (stage: 'borrow' | 'return', condition: string | null, remarks: string | null) =>
      db.query(
        `UPDATE public.borrowing_records SET ${stage}_condition = $2, ${stage}_condition_remarks = $3 WHERE id = $1`,
        [borrowingId, condition, remarks]
      );
    for (const condition of ['GOOD', 'MISSING_PAGES', 'TORN']) {
      await setCondition('borrow', condition, null);
    }
    await setCondition('borrow', 'OTHER', 'water stain on cover');
    await expect(setCondition('borrow', 'OTHER', '  ')).rejects.toThrow(/borrowing_records_borrow_condition_check/);
    await expect(setCondition('return', 'OTHER', null)).rejects.toThrow(/borrowing_records_return_condition_check/);
    await expect(setCondition('return', 'WET', null)).rejects.toThrow(/borrowing_records_return_condition_check/);
    await setCondition('return', 'TORN', 'spine torn');
    const conditionRow = await db.query<Record<string, string | null>>(
      `SELECT borrow_condition, borrow_condition_remarks, return_condition, return_condition_remarks
       FROM public.borrowing_records WHERE id = $1`,
      [borrowingId]
    );
    expect(conditionRow.rows[0]).toEqual({
      borrow_condition: 'OTHER',
      borrow_condition_remarks: 'water stain on cover',
      return_condition: 'TORN',
      return_condition_remarks: 'spine torn',
    });

    // Idempotency deduplication returns same response + idempotent: true without duplicate borrow
    const replay = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, $4, false) AS res`,
      [librarian.id, student1.cardNumber, copies[0].qr, 'key-commit-1']
    );
    expect(replay.rows[0].res).toMatchObject({
      ok: true,
      borrowing_id: borrowingId,
      idempotent: true,
    });
    expect((await db.query(`SELECT id FROM public.borrowing_records`)).rows).toHaveLength(1);
  });

  it('rename migration moves borrow replays from checkout_idempotency to borrow_idempotency, and rollback restores the old name', async () => {
    const { copies } = await createBookWithCopies(db, {
      title: 'Rename Book',
      copyStatuses: ['AVAILABLE', 'AVAILABLE'],
    });
    const tableExists = async (name: string) =>
      (await db.query<{ t: string | null }>(`SELECT to_regclass($1)::text AS t`, [`public.${name}`])).rows[0].t !== null;
    const borrow = async (qr: string, key: string) =>
      (await db.query<{ res: Record<string, unknown> }>(
        `SELECT public.process_qr_checkout($1, $2, $3, $4, false) AS res`,
        [librarian.id, student1.cardNumber, qr, key]
      )).rows[0].res;

    // Before the migration (rollback state): borrows are recorded under the old table name
    await db.exec(BORROW_IDEMPOTENCY_ROLLBACK_SQL);
    expect(await tableExists('checkout_idempotency')).toBe(true);
    expect(await tableExists('borrow_idempotency')).toBe(false);
    const first = await borrow(copies[0].qr, 'key-before-rename');
    expect(first).toMatchObject({ ok: true });
    expect((await db.query(`SELECT id FROM public.checkout_idempotency WHERE idempotency_key = 'key-before-rename'`)).rows).toHaveLength(1);

    // After the migration: the old table is gone, its rows moved with it, and replays still work
    await db.exec(BORROW_IDEMPOTENCY_SQL);
    expect(await tableExists('checkout_idempotency')).toBe(false);
    expect(await tableExists('borrow_idempotency')).toBe(true);
    const replay = await borrow(copies[0].qr, 'key-before-rename');
    expect(replay).toMatchObject({ ok: true, borrowing_id: first.borrowing_id, idempotent: true });
    const second = await borrow(copies[1].qr, 'key-after-rename');
    expect(second).toMatchObject({ ok: true });
    const keys = await db.query<{ idempotency_key: string }>(
      `SELECT idempotency_key FROM public.borrow_idempotency ORDER BY idempotency_key`
    );
    expect(keys.rows.map((r) => r.idempotency_key)).toEqual(['key-after-rename', 'key-before-rename']);
    expect((await db.query(`SELECT id FROM public.borrowing_records`)).rows).toHaveLength(2);
    const policy = await db.query<{ policyname: string }>(
      `SELECT policyname FROM pg_policies WHERE tablename = 'borrow_idempotency'`
    );
    expect(policy.rows.map((r) => r.policyname)).toEqual(['Staff can manage borrow idempotency']);
  });

  it('process_qr_checkout enforces borrow limit (including OVERDUE borrows), non-ACTIVE card/profile, and non-AVAILABLE copies', async () => {
    await db.query(`UPDATE public.system_settings SET value = '2' WHERE key = 'max_borrow_limit'`);
    const { copies } = await createBookWithCopies(db, {
      title: 'Concurrency Book',
      copyStatuses: ['AVAILABLE', 'AVAILABLE', 'AVAILABLE', 'MAINTENANCE', 'LOST'],
    });

    // 1 active + 1 overdue + 1 returned = 2 active borrows toward limit
    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status)
       VALUES ($1, $2, NOW() + interval '5 days', 'ACTIVE')`,
      [student1.id, copies[0].id]
    );
    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
       VALUES ($1, $2, NOW() - interval '10 days', NOW() - interval '2 days', 'OVERDUE')`,
      [student1.id, copies[1].id]
    );
    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, returned_at, status)
       VALUES ($1, $2, NOW() - interval '20 days', NOW() - interval '10 days', NOW() - interval '12 days', 'RETURNED')`,
      [student1.id, copies[2].id]
    );

    const limitRes = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, student1.cardNumber, copies[2].qr]
    );
    expect(limitRes.rows[0].res).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });

    // Non-AVAILABLE copy checks (for student2 who has 0 borrows)
    const maintRes = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, student2.cardNumber, copies[3].qr]
    );
    expect(maintRes.rows[0].res).toMatchObject({ ok: false, code: 'COPY_UNAVAILABLE' });

    const lostRes = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, student2.cardNumber, copies[4].qr]
    );
    expect(lostRes.rows[0].res).toMatchObject({ ok: false, code: 'COPY_UNAVAILABLE' });

    const missingCopyRes = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, 'QR-DOES-NOT-EXIST', NULL, false) AS res`,
      [librarian.id, student2.cardNumber]
    );
    expect(missingCopyRes.rows[0].res).toMatchObject({ ok: false, code: 'COPY_NOT_FOUND' });

    // Non-ACTIVE card / account / unknown card
    const badCardRes = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, 'LIB-UNKNOWN', $2, NULL, false) AS res`,
      [librarian.id, copies[2].qr]
    );
    expect(badCardRes.rows[0].res).toMatchObject({ ok: false, code: 'CARD_NOT_FOUND' });

    const inactiveCardRes = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, pendingStudent.cardNumber, copies[2].qr]
    );
    expect(inactiveCardRes.rows[0].res).toMatchObject({ ok: false, code: 'CARD_INACTIVE' });

    // Activate card while keeping profile PENDING -> ACCOUNT_INACTIVE
    await db.query(`UPDATE public.library_cards SET status = 'ACTIVE' WHERE user_id = $1`, [pendingStudent.id]);
    const inactiveAccRes = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, pendingStudent.cardNumber, copies[2].qr]
    );
    expect(inactiveAccRes.rows[0].res).toMatchObject({
      ok: false,
      code: 'ACCOUNT_INACTIVE',
      message: 'Patron account is not active.',
    });
  });

  it('process_qr_checkout fulfills caller READY reservation and blocks other patrons from checking out a RESERVED copy', async () => {
    const { bookId, copies } = await createBookWithCopies(db, {
      title: 'Reserved Book',
      copyStatuses: ['AVAILABLE'],
    });

    // Student1 reserves the available copy -> becomes READY & copy becomes RESERVED
    const rsv = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2) AS res`,
        [student1.id, bookId]
      )
    );
    expect(rsv.rows[0].res).toMatchObject({ ok: true, status: 'READY', copy_id: copies[0].id });

    // Student2 cannot check out the reserved copy
    const blocked = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, student2.cardNumber, copies[0].qr]
    );
    expect(blocked.rows[0].res).toMatchObject({
      ok: false,
      code: 'COPY_UNAVAILABLE',
      message: 'This copy is reserved for another patron.',
    });

    // Student1 checks out their READY copy -> reservation becomes FULFILLED
    const fulfilled = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, student1.cardNumber, copies[0].qr]
    );
    expect(fulfilled.rows[0].res).toMatchObject({ ok: true });

    const rsvRow = await db.query<{ status: string }>(`SELECT status::text FROM public.reservations WHERE id = $1`, [
      rsv.rows[0].res.reservation_id,
    ]);
    expect(rsvRow.rows[0].status).toBe('FULFILLED');
  });

  it('the borrow rename keeps the configured value, can run twice, and checkout uses it for the due date', async () => {
    await db.query(`UPDATE public.system_settings SET key = 'loan_period_days', value = '21' WHERE key = 'borrow_period_days'`);
    await db.exec(RENAME_LOAN_SQL);
    await db.exec(RENAME_LOAN_SQL);
    const settings = await db.query(`SELECT key, value FROM public.system_settings WHERE key IN ('borrow_period_days', 'loan_period_days')`);
    expect(settings.rows).toEqual([{ key: 'borrow_period_days', value: '21' }]);

    // If both keys exist, the new one wins and the old one goes away.
    await db.query(`INSERT INTO public.system_settings (key, value, data_type) VALUES ('loan_period_days', '3', 'number')`);
    await db.exec(RENAME_LOAN_SQL);
    await db.exec(ATOMIC_AUDIT_SQL);
    expect((await db.query(`SELECT key, value FROM public.system_settings WHERE key IN ('borrow_period_days', 'loan_period_days')`)).rows)
      .toEqual([{ key: 'borrow_period_days', value: '21' }]);

    const { bookId, copies } = await createBookWithCopies(db, { title: 'Renamed Policy', copyStatuses: ['AVAILABLE'] });
    await db.query(`UPDATE public.books SET is_fiction = true WHERE id = $1`, [bookId]);
    await db.query(`SELECT public.process_qr_checkout($1, $2, $3, NULL, false)`, [librarian.id, student1.cardNumber, copies[0].qr]);
    const due = await db.query<{ days: number }>(
      `SELECT round(extract(epoch FROM due_date - borrowed_at) / 86400)::int AS days FROM public.borrowing_records WHERE book_copy_id = $1`,
      [copies[0].id]
    );
    expect(due.rows).toEqual([{ days: 21 }]);
  });

  it('no database object uses the word loan', async () => {
    const found = await db.query(`
      SELECT proname AS name FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prokind = 'f' AND prosrc ILIKE '%loan%'
      UNION ALL SELECT viewname FROM pg_views WHERE schemaname = 'public' AND definition ILIKE '%loan%'
      UNION ALL SELECT table_name || '.' || column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND (table_name ILIKE '%loan%' OR column_name ILIKE '%loan%')
      UNION ALL SELECT key FROM public.system_settings WHERE key ILIKE '%loan%'`);
    expect(found.rows).toEqual([]);
  });

  it('process_qr_checkout gives fiction titles 5 days and non-fiction titles 3 days', async () => {
    const seeded = await db.query<{ key: string; value: string }>(
      `SELECT key, value FROM public.system_settings WHERE key IN ('borrow_period_days', 'nonfiction_borrow_period_days') ORDER BY key`);
    expect(seeded.rows).toEqual([{ key: 'borrow_period_days', value: '5' }, { key: 'nonfiction_borrow_period_days', value: '3' }]);

    const fiction = await createBookWithCopies(db, { title: 'Noli Me Tangere', copyStatuses: ['AVAILABLE'] });
    const nonfiction = await createBookWithCopies(db, { title: 'Database Systems', copyStatuses: ['AVAILABLE'] });
    await db.query(`UPDATE public.books SET is_fiction = true WHERE id = $1`, [fiction.bookId]);
    const unmarked = await db.query<{ is_fiction: boolean }>(`SELECT is_fiction FROM public.books WHERE id = $1`, [nonfiction.bookId]);
    expect(unmarked.rows[0].is_fiction).toBe(false);

    const dueIn = async (qr: string, preview: boolean) => {
      const res = await db.query<{ res: Record<string, unknown> }>(
        `SELECT public.process_qr_checkout($1, $2, $3, NULL, $4) AS res`, [librarian.id, student1.cardNumber, qr, preview]);
      const out = res.rows[0].res;
      expect(out.ok).toBe(true);
      return { out, days: Math.round((new Date(out.due_date as string).getTime() - Date.now()) / 86_400_000) };
    };

    const fictionPreview = await dueIn(fiction.copies[0].qr, true);
    expect(fictionPreview.out).toMatchObject({ preview: true, is_fiction: true, borrow_days: 5 });
    expect(fictionPreview.days).toBe(5);

    const fictionBorrow = await dueIn(fiction.copies[0].qr, false);
    expect(fictionBorrow.out).toMatchObject({ is_fiction: true, borrow_days: 5 });
    const nonfictionBorrow = await dueIn(nonfiction.copies[0].qr, false);
    expect(nonfictionBorrow.out).toMatchObject({ is_fiction: false, borrow_days: 3 });
    expect(nonfictionBorrow.days).toBe(3);

    const stored = await db.query<{ title: string; days: number }>(
      `SELECT b.title, round(extract(epoch FROM (br.due_date - br.borrowed_at)) / 86400)::int AS days
       FROM public.borrowing_records br JOIN public.book_copies bc ON bc.id = br.book_copy_id JOIN public.books b ON b.id = bc.book_id
       WHERE b.id IN ($1, $2) ORDER BY b.title`, [fiction.bookId, nonfiction.bookId]);
    expect(stored.rows).toEqual([{ title: 'Database Systems', days: 3 }, { title: 'Noli Me Tangere', days: 5 }]);
  });

  it('process_qr_checkout falls back to 5 and 3 days when the duration rows are missing', async () => {
    const fiction = await createBookWithCopies(db, { title: 'Fallback Fiction', copyStatuses: ['AVAILABLE'] });
    const nonfiction = await createBookWithCopies(db, { title: 'Fallback Text', copyStatuses: ['AVAILABLE'] });
    await db.query(`UPDATE public.books SET is_fiction = true WHERE id = $1`, [fiction.bookId]);
    await db.query(`DELETE FROM public.system_settings WHERE key IN ('borrow_period_days', 'nonfiction_borrow_period_days')`);
    const preview = async (qr: string) => (await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, true) AS res`, [librarian.id, student1.cardNumber, qr])).rows[0].res;
    expect(await preview(fiction.copies[0].qr)).toMatchObject({ ok: true, borrow_days: 5 });
    expect(await preview(nonfiction.copies[0].qr)).toMatchObject({ ok: true, borrow_days: 3 });
  });

  it('the fiction migration marks Literature & Fiction titles, fixes the durations, and can be undone and rerun', async () => {
    const cat = await db.query<{ id: string }>(`INSERT INTO public.categories (name, slug) VALUES ('Literature & Fiction', 'literature-fiction') RETURNING id`);
    const other = await db.query<{ id: string }>(`INSERT INTO public.categories (name, slug) VALUES ('Computer Science', 'computer-science') RETURNING id`);
    const novel = await createBookWithCopies(db, { title: 'Florante at Laura', categoryId: cat.rows[0].id, copyStatuses: ['AVAILABLE'] });
    const text = await createBookWithCopies(db, { title: 'Algorithms', categoryId: other.rows[0].id, copyStatuses: ['AVAILABLE'] });
    await db.query(`UPDATE public.system_settings SET value = '14' WHERE key = 'borrow_period_days'`);

    await db.exec(UNDO_FICTION_PERIODS_SQL);
    const gone = await db.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'books' AND column_name = 'is_fiction'`);
    expect(gone.rows).toEqual([]);
    expect((await db.query(`SELECT key FROM public.system_settings WHERE key = 'nonfiction_borrow_period_days'`)).rows).toEqual([]);
    const oldBorrow = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, true) AS res`, [librarian.id, student1.cardNumber, text.copies[0].qr]);
    expect(oldBorrow.rows[0].res.ok).toBe(true);
    expect(oldBorrow.rows[0].res).not.toHaveProperty('borrow_days');

    await db.exec(FICTION_PERIODS_SQL);
    await db.exec(FICTION_PERIODS_SQL);
    const marks = await db.query<{ title: string; is_fiction: boolean }>(
      `SELECT title, is_fiction FROM public.books WHERE id IN ($1, $2) ORDER BY title`, [novel.bookId, text.bookId]);
    expect(marks.rows).toEqual([{ title: 'Algorithms', is_fiction: false }, { title: 'Florante at Laura', is_fiction: true }]);
    const settings = await db.query(`SELECT key, value FROM public.system_settings WHERE key LIKE '%borrow_period_days' ORDER BY key`);
    expect(settings.rows).toEqual([{ key: 'borrow_period_days', value: '5' }, { key: 'nonfiction_borrow_period_days', value: '3' }]);
    const preview = async (qr: string) => (await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, true) AS res`, [librarian.id, student1.cardNumber, qr])).rows[0].res;
    expect(await preview(novel.copies[0].qr)).toMatchObject({ ok: true, is_fiction: true, borrow_days: 5 });
    expect(await preview(text.copies[0].qr)).toMatchObject({ ok: true, is_fiction: false, borrow_days: 3 });
  });

  it('insert_catalog_book keeps the fiction mark and defaults to non-fiction', async () => {
    const rows = await db.query<{ is_fiction: boolean }>(
      `SELECT (public.insert_catalog_book(jsonb_build_object('title', 'A Novel', 'author', 'X', 'is_fiction', true))).is_fiction`);
    expect(rows.rows[0].is_fiction).toBe(true);
    const plain = await db.query<{ is_fiction: boolean }>(
      `SELECT (public.insert_catalog_book(jsonb_build_object('title', 'A Manual', 'author', 'Y'))).is_fiction`);
    expect(plain.rows[0].is_fiction).toBe(false);
  });

  it('process_qr_checkout enforces max_borrow_limit policy bounds', async () => {
    const { copies } = await createBookWithCopies(db, { title: 'Policy Test', copyStatuses: ['AVAILABLE', 'AVAILABLE'] });

    // The limit is fixed at 2 books: only 2 is a valid setting.
    expect(isValidPolicyValue('max_borrow_limit', '2')).toBe(true);
    expect(isValidPolicyValue('max_borrow_limit', '1')).toBe(false);
    expect(isValidPolicyValue('max_borrow_limit', '3')).toBe(false);
    expect(isValidPolicyValue('max_borrow_limit', '5')).toBe(false);
    const { copies: third } = await createBookWithCopies(db, { title: 'Policy Test Third', copyStatuses: ['AVAILABLE'] });
    await db.query(`UPDATE public.system_settings SET value = '2' WHERE key = 'max_borrow_limit'`);
    for (const qr of [copies[0].qr, copies[1].qr]) {
      const ok = await db.query<{ res: Record<string, unknown> }>(
        `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`, [librarian.id, student1.cardNumber, qr]
      );
      expect(ok.rows[0].res).toMatchObject({ ok: true });
    }
    copies[1] = third[0];
    const blocked = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, student1.cardNumber, copies[1].qr]
    );
    expect(blocked.rows[0].res).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED' });
  });

  it('process_qr_checkout blocks staff self-checkout and allows another staff member to process staff borrowing', async () => {
    const { copies } = await createBookWithCopies(db, {
      title: 'Staff Borrowing Book',
      copyStatuses: ['AVAILABLE'],
    });
    const staff2 = await createUser(db, {
      email: 'staff2@alabang.sti.edu.ph',
      fullName: 'Library Staff Two',
      role: 'library_staff',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });

    // Self-checkout preview & commit both rejected
    const selfPreview = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, true) AS res`,
      [librarian.id, librarian.cardNumber, copies[0].qr]
    );
    expect(selfPreview.rows[0].res).toMatchObject({ ok: false, code: 'SELF_CHECKOUT_FORBIDDEN' });

    const selfCommit = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [librarian.id, librarian.cardNumber, copies[0].qr]
    );
    expect(selfCommit.rows[0].res).toMatchObject({ ok: false, code: 'SELF_CHECKOUT_FORBIDDEN' });

    // A second staff member can check out the book to the librarian
    const otherStaffCheckout = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_checkout($1, $2, $3, NULL, false) AS res`,
      [staff2.id, librarian.cardNumber, copies[0].qr]
    );
    expect(otherStaffCheckout.rows[0].res).toMatchObject({
      ok: true,
      student_name: 'Librarian User',
      book_title: 'Staff Borrowing Book',
    });
  });

  it('process_qr_return handles preview, on-time return, Asia/Manila overdue calculation, and fine_amount snapshot immutability', async () => {
    const { copies } = await createBookWithCopies(db, {
      title: 'Overdue Calc Book',
      copyStatuses: ['BORROWED', 'BORROWED'],
    });

    // Copy 0: On-time return
    const onTimeBorrowId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES ($1, $2, NOW() - interval '2 days', NOW() + interval '5 days', 'ACTIVE') RETURNING id`,
        [student1.id, copies[0].id]
      )
    ).rows[0].id;

    const onTimePrev = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, NULL, true) AS res`,
      [librarian.id, copies[0].qr]
    );
    expect(onTimePrev.rows[0].res).toMatchObject({
      ok: true,
      preview: true,
      borrowing_id: onTimeBorrowId,
      fine_amount: 0,
      overdue_days: 0,
    });

    const onTimeCommit = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, 'ret-ontime', false) AS res`,
      [librarian.id, copies[0].qr]
    );
    expect(onTimeCommit.rows[0].res).toMatchObject({
      ok: true,
      borrowing_id: onTimeBorrowId,
      fine_amount: 0,
      overdue_days: 0,
      reservation_ready: false,
    });

    // Copy 1: Overdue using Asia/Manila calendar day boundary (00:30 Manila = 16:30 UTC previous day, still exactly 3 Manila days ago)
    await db.query(`UPDATE public.system_settings SET value = '10' WHERE key = 'overdue_fine_per_day'`);
    const overdueBorrowId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES (
           $1,
           $2,
           NOW() - interval '20 days',
           (((NOW() AT TIME ZONE 'Asia/Manila')::date - 3) + time '00:30:00') AT TIME ZONE 'Asia/Manila',
           'ACTIVE'
         )
         RETURNING id`,
        [student2.id, copies[1].id]
      )
    ).rows[0].id;

    const overduePrev = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, NULL, true) AS res`,
      [librarian.id, copies[1].qr]
    );
    expect(overduePrev.rows[0].res).toMatchObject({
      ok: true,
      preview: true,
      borrowing_id: overdueBorrowId,
      overdue_days: 3,
      fine_amount: 30,
    });

    const overdueCommit = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, 'ret-overdue', false) AS res`,
      [librarian.id, copies[1].qr]
    );
    expect(overdueCommit.rows[0].res).toMatchObject({
      ok: true,
      borrowing_id: overdueBorrowId,
      overdue_days: 3,
      fine_amount: 30,
    });

    // Later rate change in system_settings does NOT alter snapshotted fine_amount
    await db.query(`UPDATE public.system_settings SET value = '50' WHERE key = 'overdue_fine_per_day'`);
    const persisted = await db.query<{ fine_amount: string; status: string }>(
      `SELECT fine_amount::text, status::text FROM public.borrowing_records WHERE id = $1`,
      [overdueBorrowId]
    );
    expect(persisted.rows[0]).toEqual({ fine_amount: '30.00', status: 'RETURNED' });

    // Idempotency replay returns cached response with idempotent: true
    const replay = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, 'ret-overdue', false) AS res`,
      [librarian.id, copies[1].qr]
    );
    expect(replay.rows[0].res).toMatchObject({
      ok: true,
      borrowing_id: overdueBorrowId,
      fine_amount: 30,
      idempotent: true,
    });
  });

  it('process_qr_return recovers orphaned BORROWED copies, rejects non-borrowed copies, and promotes oldest queued reservation via release_copy', async () => {
    const { bookId, copies } = await createBookWithCopies(db, {
      title: 'Queue Promotion Book',
      copyStatuses: ['BORROWED', 'BORROWED', 'AVAILABLE', 'MAINTENANCE'],
    });

    // Copy 2 is AVAILABLE -> NOT_BORROWED
    const availErr = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, NULL, false) AS res`,
      [librarian.id, copies[2].qr]
    );
    expect(availErr.rows[0].res).toMatchObject({ ok: false, code: 'NOT_BORROWED' });

    // Copy 3 is MAINTENANCE -> NOT_BORROWED
    const maintErr = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, NULL, false) AS res`,
      [librarian.id, copies[3].qr]
    );
    expect(maintErr.rows[0].res).toMatchObject({ ok: false, code: 'NOT_BORROWED' });

    // Unknown QR -> COPY_NOT_FOUND
    const notFoundErr = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, 'QR-MISSING', NULL, false) AS res`,
      [librarian.id]
    );
    expect(notFoundErr.rows[0].res).toMatchObject({ ok: false, code: 'COPY_NOT_FOUND' });

    // Copy 0 is orphaned BORROWED (no borrowing_records row) -> preview & commit recovery
    const orphanPrev = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, NULL, true) AS res`,
      [librarian.id, copies[0].qr]
    );
    expect(orphanPrev.rows[0].res).toMatchObject({
      ok: true,
      preview: true,
      student_name: 'System Recovery (No Record)',
      fine_amount: 0,
      overdue_days: 0,
    });
    const orphanCommit = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, NULL, false) AS res`,
      [librarian.id, copies[0].qr]
    );
    expect(orphanCommit.rows[0].res).toMatchObject({ ok: true, reservation_ready: false });
    expect(
      (await db.query<{ status: string }>(`SELECT status FROM public.book_copies WHERE id = $1`, [copies[0].id])).rows[0].status
    ).toBe('AVAILABLE');

    // Queue two ACTIVE reservations on bookId (student2 pos 1, admin pos 2) and return Copy 1 (borrowed by student1)
    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status)
       VALUES ($1, $2, NOW() + interval '5 days', 'ACTIVE')`,
      [student1.id, copies[1].id]
    );
    const rsvFirst = (
      await db.query<{ id: string }>(
        `INSERT INTO public.reservations (user_id, book_id, queue_position, status, created_at)
         VALUES ($1, $2, 1, 'ACTIVE', NOW() - interval '2 hours') RETURNING id`,
        [student2.id, bookId]
      )
    ).rows[0].id;
    const rsvSecond = (
      await db.query<{ id: string }>(
        `INSERT INTO public.reservations (user_id, book_id, queue_position, status, created_at)
         VALUES ($1, $2, 2, 'ACTIVE', NOW() - interval '1 hour') RETURNING id`,
        [admin.id, bookId]
      )
    ).rows[0].id;

    const retPromoted = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.process_qr_return($1, $2, NULL, false) AS res`,
      [librarian.id, copies[1].qr]
    );
    expect(retPromoted.rows[0].res).toMatchObject({
      ok: true,
      reservation_ready: true,
      reserved_for: 'Maria Clara',
    });

    // Verify copy became RESERVED, oldest queued reservation became READY with copy_id & hold_expires_at, and second compressed to queue_position 1
    expect(
      (await db.query<{ status: string }>(`SELECT status FROM public.book_copies WHERE id = $1`, [copies[1].id])).rows[0].status
    ).toBe('RESERVED');

    const promotedRow = await db.query<{ status: string; copy_id: string; hold_expires_at: string | null }>(
      `SELECT status::text, copy_id, hold_expires_at::text FROM public.reservations WHERE id = $1`,
      [rsvFirst]
    );
    expect(promotedRow.rows[0].status).toBe('READY');
    expect(promotedRow.rows[0].copy_id).toBe(copies[1].id);
    expect(promotedRow.rows[0].hold_expires_at).not.toBeNull();

    const secondRow = await db.query<{ queue_position: number; status: string }>(
      `SELECT queue_position, status::text FROM public.reservations WHERE id = $1`,
      [rsvSecond]
    );
    expect(secondRow.rows[0]).toEqual({ queue_position: 1, status: 'ACTIVE' });

    // Direct release_copy error on missing copy
    const releaseMissing = await db.query<{ res: Record<string, unknown> }>(
      `SELECT public.release_copy(gen_random_uuid()) AS res`
    );
    expect(releaseMissing.rows[0].res).toMatchObject({ ok: false, code: 'COPY_NOT_FOUND', reservation_ready: false });
  });
});

describe('get_borrowing_history_v2', () => {
  let db: PGlite;
  let sa: { id: string };
  let student1: { id: string; studentId: string | null };
  let student2: { id: string };
  let recActiveId: string;
  let recPastDueActiveId: string;
  let recOverdueStatusId: string;
  let recUnpaidLateReturnId: string;
  let recSettledLateReturnId: string;
  let recLegacyNullFineReturnId: string;
  let recLostId: string;

  beforeEach(async () => {
    db = await bootLuminaDb();
    await createUser(db, { email: 'admin@alabang.sti.edu.ph', fullName: 'Admin' });
    sa = await createUser(db, {
      email: 'sa@alabang.sti.edu.ph',
      fullName: 'Assistant',
      role: 'library_staff',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    student1 = await createUser(db, {
      email: 'alice.100001@alabang.sti.edu.ph',
      fullName: 'Alice Reyes',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    student2 = await createUser(db, {
      email: 'bob.200002@alabang.sti.edu.ph',
      fullName: 'Bob Mendoza',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });

    const b1 = await createBookWithCopies(db, {
      title: 'Algorithms Unlocked',
      author: 'Thomas Cormen',
      isbn: '9780262518802',
      copyStatuses: ['BORROWED', 'BORROWED', 'BORROWED', 'AVAILABLE', 'AVAILABLE', 'AVAILABLE', 'LOST'],
    });
    const b2 = await createBookWithCopies(db, {
      title: 'Database Internals',
      author: 'Alex Petrov',
      isbn: '9781492040347',
      copyStatuses: ['AVAILABLE'],
    });

    // 1. Truly ACTIVE (due in future)
    recActiveId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES ($1, $2, '2024-03-14T10:00:00+08:00', NOW() + interval '7 days', 'ACTIVE') RETURNING id`,
        [student1.id, b1.copies[0].id]
      )
    ).rows[0].id;

    // 2. Past-due ACTIVE (status still ACTIVE, due_date < NOW(), fine_amount NULL -> live computed fine)
    recPastDueActiveId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES (
           $1, $2,
           NOW() - interval '15 days',
           (((NOW() AT TIME ZONE 'Asia/Manila')::date - 2) + time '08:00:00') AT TIME ZONE 'Asia/Manila',
           'ACTIVE'
         ) RETURNING id`,
        [student1.id, b1.copies[1].id]
      )
    ).rows[0].id;

    // 3. Explicit OVERDUE status
    recOverdueStatusId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES (
           $1, $2,
           NOW() - interval '18 days',
           (((NOW() AT TIME ZONE 'Asia/Manila')::date - 4) + time '08:00:00') AT TIME ZONE 'Asia/Manila',
           'OVERDUE'
         ) RETURNING id`,
        [student2.id, b1.copies[2].id]
      )
    ).rows[0].id;

    // 4. Returned late with unpaid fine (fine_amount = 15.00, fine_settled_at IS NULL) -> shows in OVERDUE, NOT RETURNED
    recUnpaidLateReturnId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, returned_at, status, fine_amount)
         VALUES ($1, $2, NOW() - interval '12 days', NOW() - interval '3 days', NOW() - interval '1 day', 'RETURNED', 15.00) RETURNING id`,
        [student1.id, b1.copies[3].id]
      )
    ).rows[0].id;

    // 5. Returned late with settled fine -> shows in RETURNED and SETTLED
    recSettledLateReturnId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, returned_at, status, fine_amount, fine_settled_at, fine_resolution, fine_remarks)
         VALUES ($1, $2, NOW() - interval '22 days', NOW() - interval '10 days', NOW() - interval '8 days', 'RETURNED', 25.00, NOW() - interval '7 days', 'PAID', 'Cash receipt #101') RETURNING id`,
        [student1.id, b1.copies[4].id]
      )
    ).rows[0].id;

    // 6. Legacy closed RETURNED with fine_amount IS NULL -> shows in RETURNED at 0.00
    recLegacyNullFineReturnId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, returned_at, status, fine_amount)
         VALUES ($1, $2, NOW() - interval '30 days', NOW() - interval '20 days', NOW() - interval '15 days', 'RETURNED', NULL) RETURNING id`,
        [student2.id, b2.copies[0].id]
      )
    ).rows[0].id;

    // 7. LOST record
    recLostId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES ($1, $2, NOW() - interval '40 days', NOW() - interval '25 days', 'LOST') RETURNING id`,
        [student2.id, b1.copies[6].id]
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    if (db) await db.close();
  });

  it('filters statuses accurately (all, ACTIVE, OVERDUE, RETURNED, SETTLED, LOST) and computes dynamic vs legacy fines', async () => {
    const queryStatus = async (status: string | null) =>
      withRole(db, 'authenticated', sa.id, (tx) =>
        tx.query<{ id: string; fine_amount: string; total_count: string }>(
          `SELECT id, fine_amount::text, total_count::text FROM public.get_borrowing_history_v2(NULL, 1, 50, $1, NULL)`,
          [status]
        )
      );

    const allRes = await queryStatus('all');
    expect(allRes.rows).toHaveLength(7);
    expect(allRes.rows[0].total_count).toBe('7');

    // ACTIVE excludes past-due ACTIVE
    const activeRes = await queryStatus('ACTIVE');
    expect(activeRes.rows.map((r) => r.id)).toEqual([recActiveId]);
    expect(activeRes.rows[0].fine_amount).toBe('0.00');

    // OVERDUE includes status=OVERDUE, past-due ACTIVE (live fine = 2 * 5 = 10.00), and unpaid late RETURNED
    const overdueRes = await queryStatus('OVERDUE');
    const overdueMap = new Map(overdueRes.rows.map((r) => [r.id, r.fine_amount]));
    expect(Array.from(overdueMap.keys()).sort()).toEqual(
      [recPastDueActiveId, recOverdueStatusId, recUnpaidLateReturnId].sort()
    );
    expect(overdueMap.get(recPastDueActiveId)).toBe('10.00');
    expect(overdueMap.get(recOverdueStatusId)).toBe('20.00');
    expect(overdueMap.get(recUnpaidLateReturnId)).toBe('15.00');

    // RETURNED includes legacy NULL-fine return (0.00) and settled return (25.00), excluding unpaid late return
    const returnedRes = await queryStatus('RETURNED');
    const returnedMap = new Map(returnedRes.rows.map((r) => [r.id, r.fine_amount]));
    expect(Array.from(returnedMap.keys()).sort()).toEqual(
      [recLegacyNullFineReturnId, recSettledLateReturnId].sort()
    );
    expect(returnedMap.get(recLegacyNullFineReturnId)).toBe('0.00');
    expect(returnedMap.get(recSettledLateReturnId)).toBe('25.00');

    // SETTLED only returns paid fines > 0
    const settledRes = await queryStatus('SETTLED');
    expect(settledRes.rows.map((r) => r.id)).toEqual([recSettledLateReturnId]);

    // LOST returns only LOST
    const lostRes = await queryStatus('LOST');
    expect(lostRes.rows.map((r) => r.id)).toEqual([recLostId]);
  });

  it('orders by an allowlisted p_sort column and ignores unknown values', async () => {
    const run = (sort: string | null) =>
      withRole(db, 'authenticated', sa.id, (tx) =>
        tx.query<{ id: string; due_date: string; title: string }>(
          `SELECT h.id, h.due_date::text, lower(b.title) AS title
             FROM public.get_borrowing_history_v2(NULL, 1, 50, 'all', NULL, NULL, $1) h
             JOIN public.book_copies bc ON bc.id = h.book_copy_id
             JOIN public.books b ON b.id = bc.book_id`,
          [sort]
        )
      );
    const isSorted = (xs: string[], desc = false) =>
      xs.every((x, i) => i === 0 || (desc ? xs[i - 1] >= x : xs[i - 1] <= x));

    const dueAsc = (await run('due_asc')).rows;
    const dueDesc = (await run('due_desc')).rows;
    expect(dueAsc).toHaveLength(7);
    expect(isSorted(dueAsc.map((r) => r.due_date))).toBe(true);
    expect(isSorted(dueDesc.map((r) => r.due_date), true)).toBe(true);
    expect(dueAsc[0].due_date).not.toBe(dueAsc[6].due_date);

    const titleAsc = (await run('title_asc')).rows;
    expect(isSorted(titleAsc.map((r) => r.title))).toBe(true);

    const defaultOrder = (await run(null)).rows.map((r) => r.id);
    expect((await run('nonsense; DROP TABLE books')).rows.map((r) => r.id)).toEqual(defaultOrder);
  });

  it('supports pagination, search (borrower/title/ISBN/QR/dates), and patron self-scoping vs staff full view', async () => {
    // Pagination as staff
    const page1 = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ id: string; total_count: string }>(
        `SELECT id, total_count::text FROM public.get_borrowing_history_v2(NULL, 1, 3, 'all', NULL)`
      )
    );
    const page2 = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ id: string; total_count: string }>(
        `SELECT id, total_count::text FROM public.get_borrowing_history_v2(NULL, 2, 3, 'all', NULL)`
      )
    );
    expect(page1.rows).toHaveLength(3);
    expect(page2.rows).toHaveLength(3);
    expect(page1.rows[0].total_count).toBe('7');
    expect(new Set([...page1.rows, ...page2.rows].map((r) => r.id)).size).toBe(6);

    // Search by borrower name, ISBN, copy QR, and Asia/Manila date
    const byBorrower = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ id: string }>(`SELECT id FROM public.get_borrowing_history_v2(NULL, 1, 10, NULL, 'Alice Reyes')`)
    );
    expect(byBorrower.rows).toHaveLength(4);

    const byIsbn = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ id: string }>(`SELECT id FROM public.get_borrowing_history_v2(NULL, 1, 10, NULL, '9781492040347')`)
    );
    expect(byIsbn.rows.map((r) => r.id)).toEqual([recLegacyNullFineReturnId]);

    const activeQr = (
      await db.query<{ qr_string: string }>(
        `SELECT bc.qr_string FROM public.borrowing_records br JOIN public.book_copies bc ON bc.id = br.book_copy_id WHERE br.id = $1`,
        [recActiveId]
      )
    ).rows[0].qr_string;
    const byQr = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ id: string }>(`SELECT id FROM public.get_borrowing_history_v2(NULL, 1, 10, NULL, $1)`, [activeQr])
    );
    expect(byQr.rows.map((r) => r.id)).toEqual([recActiveId]);

    const byDate = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ id: string }>(`SELECT id FROM public.get_borrowing_history_v2(NULL, 1, 10, NULL, 'March 14, 2024')`)
    );
    expect(byDate.rows.map((r) => r.id)).toEqual([recActiveId]);

    // Patron self-scoping: student1 passing student2.id still gets ONLY student1's 4 records
    const s1Scoped = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ user_id: string }>(`SELECT user_id FROM public.get_borrowing_history_v2($1, 1, 50, 'all', NULL)`, [student2.id])
    );
    expect(s1Scoped.rows).toHaveLength(4);
    expect(s1Scoped.rows.every((r) => r.user_id === student1.id)).toBe(true);

    // Unauthenticated (no uid, not service_role) returns empty set
    const unauth = await db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE authenticated`);
      await tx.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
      await tx.query(`SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', true)`);
      return tx.query(`SELECT id FROM public.get_borrowing_history_v2(NULL, 1, 10, NULL, NULL)`);
    });
    expect(unauth.rows).toHaveLength(0);
  });

  it('enforces fine_resolution constraints, filters SETTLED by p_resolution, and returns CURRENT borrows overdue-first', async () => {
    const condonedBook = await createBookWithCopies(db, {
      title: 'Condoned Fine Book',
      copyStatuses: ['AVAILABLE'],
    });
    const recCondonedId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (
           user_id, book_copy_id, borrowed_at, due_date, returned_at, status,
           fine_amount, fine_settled_at, fine_resolution, fine_remarks, fine_settled_by
         )
         VALUES ($1, $2, NOW() - interval '15 days', NOW() - interval '8 days', NOW() - interval '5 days', 'RETURNED',
           15.00, NOW() - interval '4 days', 'CONDONED', 'Medical excuse approved', $3)
         RETURNING id`,
        [student1.id, condonedBook.copies[0].id, sa.id]
      )
    ).rows[0].id;

    // Invalid fine_resolution enum value rejected
    await expect(
      db.query(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status, fine_amount, fine_settled_at, fine_resolution)
         VALUES ($1, $2, NOW(), 'RETURNED', 10.00, NOW(), 'WAIVED')`,
        [student1.id, condonedBook.copies[0].id]
      )
    ).rejects.toThrow();

    // fine_settled_at without fine_resolution rejected
    await expect(
      db.query(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status, fine_amount, fine_settled_at)
         VALUES ($1, $2, NOW(), 'RETURNED', 10.00, NOW())`,
        [student1.id, condonedBook.copies[0].id]
      )
    ).rejects.toThrow();

    // fine_resolution without fine_settled_at rejected
    await expect(
      db.query(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status, fine_amount, fine_resolution)
         VALUES ($1, $2, NOW(), 'RETURNED', 10.00, 'PAID')`,
        [student1.id, condonedBook.copies[0].id]
      )
    ).rejects.toThrow();

    // Verify migration backfill logic: dropping pair constraint, inserting legacy settled row, running backfill UPDATE, re-adding constraint
    await db.exec(`
      ALTER TABLE public.borrowing_records DROP CONSTRAINT borrowing_records_fine_settlement_pair_check;
      INSERT INTO public.borrowing_records (id, user_id, book_copy_id, borrowed_at, due_date, returned_at, status, fine_amount, fine_settled_at)
      VALUES ('00000000-0000-4000-8000-000000000999', '${student2.id}', '${condonedBook.copies[0].id}', NOW() - interval '10 days', NOW() - interval '5 days', NOW() - interval '2 days', 'RETURNED', 15.00, NOW() - interval '1 day');
      UPDATE public.borrowing_records SET fine_resolution = 'PAID' WHERE fine_settled_at IS NOT NULL AND fine_resolution IS NULL;
      ALTER TABLE public.borrowing_records ADD CONSTRAINT borrowing_records_fine_settlement_pair_check CHECK (
        (fine_settled_at IS NULL AND fine_resolution IS NULL)
        OR (fine_settled_at IS NOT NULL AND fine_resolution IS NOT NULL)
      );
    `);
    const backfilled = await db.query<{ fine_resolution: string }>(
      `SELECT fine_resolution FROM public.borrowing_records WHERE id = '00000000-0000-4000-8000-000000000999'`
    );
    expect(backfilled.rows[0].fine_resolution).toBe('PAID');

    // Filter SETTLED by p_resolution = PAID / CONDONED / all
    const paidRows = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ id: string; fine_resolution: string; fine_remarks: string | null }>(
        `SELECT id, fine_resolution, fine_remarks FROM public.get_borrowing_history_v2(NULL, 1, 50, 'SETTLED', NULL, 'PAID')`
      )
    );
    expect(paidRows.rows.every((r) => r.fine_resolution === 'PAID')).toBe(true);
    expect(paidRows.rows.map((r) => r.id)).toContain(recSettledLateReturnId);
    expect(paidRows.rows.map((r) => r.id)).not.toContain(recCondonedId);

    const condonedRows = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ id: string; fine_resolution: string; fine_remarks: string; fine_settled_by: string }>(
        `SELECT id, fine_resolution, fine_remarks, fine_settled_by FROM public.get_borrowing_history_v2(NULL, 1, 50, 'SETTLED', NULL, 'CONDONED')`
      )
    );
    expect(condonedRows.rows).toEqual([
      {
        id: recCondonedId,
        fine_resolution: 'CONDONED',
        fine_remarks: 'Medical excuse approved',
        fine_settled_by: sa.id,
      },
    ]);

    // p_status = 'CURRENT' for student1 returns past-due ACTIVE and unpaid RETURNED before non-overdue ACTIVE
    const currentRows = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.get_borrowing_history_v2($1, 1, 50, 'CURRENT', NULL, NULL)`,
        [student1.id]
      )
    );
    expect(currentRows.rows.map((r) => r.id)).toEqual([
      recUnpaidLateReturnId,
      recPastDueActiveId,
      recActiveId,
    ]);

    await db.query(
      "UPDATE public.borrowing_records SET borrowed_at = NOW() - interval '1 day' WHERE id = $1",
      [recActiveId],
    );
    const newest = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.get_borrowing_history_v2($1, 1, 1, 'CURRENT', NULL, NULL, 'borrowed_desc')`,
        [student1.id],
      ),
    );
    expect(newest.rows.map((row) => row.id)).toEqual([recActiveId]);
  });

  it('returns the book condition recorded at borrow and at return, and the rollback removes it', async () => {
    await db.query(
      `UPDATE public.borrowing_records
          SET borrow_condition = 'GOOD', return_condition = 'OTHER', return_condition_remarks = 'Coffee stain on cover'
        WHERE id = $1`,
      [recSettledLateReturnId],
    );
    type Row = { id: string; borrow_condition: string | null; borrow_condition_remarks: string | null; return_condition: string | null; return_condition_remarks: string | null };
    const staffRows = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<Row>(`SELECT * FROM public.get_borrowing_history_v2(NULL, 1, 50, 'all', NULL, NULL, NULL)`),
    );
    const recorded = staffRows.rows.find((r) => r.id === recSettledLateReturnId)!;
    expect(recorded).toMatchObject({
      borrow_condition: 'GOOD',
      borrow_condition_remarks: null,
      return_condition: 'OTHER',
      return_condition_remarks: 'Coffee stain on cover',
    });
    // Older borrows without a check come back as nulls, not errors.
    const unrecorded = staffRows.rows.find((r) => r.id === recActiveId)!;
    expect(unrecorded.borrow_condition).toBeNull();
    expect(unrecorded.return_condition).toBeNull();

    // The patron sees the same condition on their own record, and nobody else's.
    const owner = (await db.query<{ user_id: string }>(`SELECT user_id FROM public.borrowing_records WHERE id = $1`, [recSettledLateReturnId])).rows[0].user_id;
    const ownRows = await withRole(db, 'authenticated', owner, (tx) =>
      tx.query<Row & { user_id: string }>(`SELECT * FROM public.get_borrowing_history_v2(NULL, 1, 50, 'all', NULL, NULL, NULL)`),
    );
    expect(ownRows.rows.every((r) => r.user_id === owner)).toBe(true);
    expect(ownRows.rows.find((r) => r.id === recSettledLateReturnId)?.return_condition).toBe('OTHER');

    await db.exec(UNDO_HISTORY_CONDITION_SQL);
    const undone = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<Record<string, unknown>>(`SELECT * FROM public.get_borrowing_history_v2(NULL, 1, 1, 'all', NULL, NULL, NULL)`),
    );
    expect(undone.fields.map((f) => f.name)).not.toContain('return_condition');
    await db.exec(HISTORY_CONDITION_SQL);
    const redone = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<Record<string, unknown>>(`SELECT * FROM public.get_borrowing_history_v2(NULL, 1, 1, 'all', NULL, NULL, NULL)`),
    );
    expect(redone.fields.map((f) => f.name)).toEqual(expect.arrayContaining(['borrow_condition', 'return_condition_remarks']));
  });

  it('semestral reset puts student patrons back to Pending, and the rollback suspends them again', async () => {
    const studentStatus = async (id: string) =>
      (await db.query<{ status: string; card_status: string }>(
        `SELECT p.status, lc.status AS card_status FROM public.profiles p JOIN public.library_cards lc ON lc.user_id = p.id WHERE p.id = $1`,
        [id],
      )).rows[0];
    await db.query(`UPDATE public.profiles SET patron_type = 'student', status = 'ACTIVE' WHERE id = $1`, [student2.id]);

    const count = await withRole(db, 'service_role', null, (tx) => tx.query<{ n: number }>(`SELECT public.annual_student_reset() AS n`));
    expect(count.rows[0].n).toBeGreaterThanOrEqual(1);
    expect(await studentStatus(student2.id)).toEqual({ status: 'PENDING', card_status: 'PENDING' });
    // Staff accounts are untouched.
    expect((await db.query<{ status: string }>(`SELECT status FROM public.profiles WHERE id = $1`, [sa.id])).rows[0].status).toBe('ACTIVE');

    await db.exec(UNDO_SEMESTRAL_PENDING_SQL);
    await db.query(`UPDATE public.profiles SET status = 'ACTIVE' WHERE id = $1`, [student2.id]);
    await withRole(db, 'service_role', null, (tx) => tx.query(`SELECT public.annual_student_reset()`));
    expect(await studentStatus(student2.id)).toEqual({ status: 'SUSPENDED', card_status: 'SUSPENDED' });
    await db.exec(SEMESTRAL_PENDING_SQL);
  });
});

describe('Reservation, Search, Ownership Transfer, Analytics, Bulk & Cron RPCs', () => {
  let db: PGlite;
  let admin: { id: string };
  let librarian: { id: string };
  let sa: { id: string };
  let student1: { id: string };
  let student2: { id: string };
  let pendingStudent: { id: string };

  beforeEach(async () => {
    db = await bootLuminaDb();
    admin = await createUser(db, { email: 'admin@alabang.sti.edu.ph', fullName: 'Super Admin' });
    librarian = await createUser(db, {
      email: 'lib@alabang.sti.edu.ph',
      fullName: 'Head Librarian',
      role: 'librarian',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    sa = await createUser(db, {
      email: 'sa@alabang.sti.edu.ph',
      fullName: 'Student Assistant',
      role: 'library_staff',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    student1 = await createUser(db, {
      email: 's1.100001@alabang.sti.edu.ph',
      fullName: 'Student One',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    student2 = await createUser(db, {
      email: 's2.100002@alabang.sti.edu.ph',
      fullName: 'Student Two',
      status: 'ACTIVE',
      cardStatus: 'ACTIVE',
    });
    pendingStudent = await createUser(db, {
      email: 'p.100003@alabang.sti.edu.ph',
      fullName: 'Pending Student',
      status: 'PENDING',
      cardStatus: 'PENDING',
    });
  });

  afterAll(async () => {
    if (db) await db.close();
  });

  it('create_reservation_atomic enforces auth/RBAC, duplicate/limit checks, queue ordering, and expires stale READY holds', async () => {
    const { bookId, copies } = await createBookWithCopies(db, {
      title: 'Distributed Systems',
      copyStatuses: ['AVAILABLE'],
    });
    const { bookId: book2Id } = await createBookWithCopies(db, { title: 'Compilers', copyStatuses: ['BORROWED'] });
    const { bookId: book3Id } = await createBookWithCopies(db, { title: 'OS Concepts', copyStatuses: ['BORROWED'] });
    const { bookId: book4Id } = await createBookWithCopies(db, { title: 'Networks', copyStatuses: ['BORROWED'] });

    // Mismatched actor -> UNAUTHORIZED
    const unauth = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2) AS res`,
        [student2.id, bookId]
      )
    );
    expect(unauth.rows[0].res).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });

    // Student reserving for someone else -> FORBIDDEN
    const forbid = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2, $3) AS res`,
        [student1.id, bookId, student2.id]
      )
    );
    expect(forbid.rows[0].res).toMatchObject({ ok: false, code: 'FORBIDDEN' });

    // Pending account -> ACCOUNT_INACTIVE
    const inactive = await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2, $3) AS res`,
        [sa.id, bookId, pendingStudent.id]
      )
    );
    expect(inactive.rows[0].res).toMatchObject({ ok: false, code: 'ACCOUNT_INACTIVE' });

    // Student1 reserves book1 (available copy) -> READY
    const r1 = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2) AS res`,
        [student1.id, bookId]
      )
    );
    expect(r1.rows[0].res).toMatchObject({ ok: true, status: 'READY', copy_id: copies[0].id });

    // Duplicate reservation blocked
    const dup = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2) AS res`,
        [student1.id, bookId]
      )
    );
    expect(dup.rows[0].res).toMatchObject({ ok: false, code: 'DUPLICATE' });

    // Student2 reserves book1 -> queued ACTIVE pos 1
    const r2 = await withRole(db, 'authenticated', student2.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2) AS res`,
        [student2.id, bookId]
      )
    );
    expect(r2.rows[0].res).toMatchObject({ ok: true, status: 'ACTIVE', queue_position: 1 });

    // Staff reserves on behalf of student1 up to max_reservations_per_student (default 3)
    await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query(`SELECT public.create_reservation_atomic($1, $2, $3)`, [sa.id, book2Id, student1.id])
    );
    await withRole(db, 'authenticated', sa.id, (tx) =>
      tx.query(`SELECT public.create_reservation_atomic($1, $2, $3)`, [sa.id, book3Id, student1.id])
    );
    const overLimit = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2) AS res`,
        [student1.id, book4Id]
      )
    );
    expect(overLimit.rows[0].res).toMatchObject({ ok: false, code: 'RESERVATION_LIMIT' });

    // Force student1's READY hold on book1 to expire; next reservation call on book1 expires it & promotes student2 to READY
    await db.query(
      `UPDATE public.reservations
       SET reserved_at = NOW() - interval '4 days',
           hold_expires_at = NOW() - interval '1 hour'
       WHERE id = $1`,
      [r1.rows[0].res.reservation_id]
    );
    const r3 = await withRole(db, 'authenticated', admin.id, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(
        `SELECT public.create_reservation_atomic($1, $2) AS res`,
        [admin.id, bookId]
      )
    );
    expect(r3.rows[0].res).toMatchObject({ ok: true, status: 'ACTIVE', queue_position: 1 });

    const r1Status = await db.query<{ status: string }>(`SELECT status::text FROM public.reservations WHERE id = $1`, [
      r1.rows[0].res.reservation_id,
    ]);
    const r2Status = await db.query<{ status: string; copy_id: string }>(
      `SELECT status::text, copy_id FROM public.reservations WHERE id = $1`,
      [r2.rows[0].res.reservation_id]
    );
    expect(r1Status.rows[0].status).toBe('EXPIRED');
    expect(r2Status.rows[0]).toEqual({ status: 'READY', copy_id: copies[0].id });
    const expiryAlerts = await db.query(
      `SELECT user_id, type FROM public.notifications WHERE metadata->>'reservationId' = $1`,
      [r1.rows[0].res.reservation_id]
    );
    expect(expiryAlerts.rows).toEqual([{ user_id: student1.id, type: 'RESERVATION_EXPIRED' }]);
  });

  it('expires an uncollected hold once via maintenance and releases its copy to the waitlist', async () => {
    const { bookId, copies } = await createBookWithCopies(db, { title: 'Daily expiry', copyStatuses: ['AVAILABLE'] });
    const reserve = (userId: string) => withRole(db, 'authenticated', userId, (tx) =>
      tx.query<{ hold: { reservation_id: string } }>(
        'SELECT public.create_reservation_atomic($1, $2) AS hold', [userId, bookId]
      )
    );
    const { reservation_id: readyId } = (await reserve(student1.id)).rows[0].hold;
    const { reservation_id: waitingId } = (await reserve(student2.id)).rows[0].hold;
    const expire = (role: DbRole) => withRole(db, role, student1.id, (tx) =>
      tx.query('SELECT public.expire_ready_reservation($1) AS expired', [readyId])
    );
    await expect(expire('authenticated')).rejects.toThrow(/permission denied/);
    expect((await expire('service_role')).rows).toEqual([{ expired: false }]);
    await db.query("UPDATE public.reservations SET reserved_at = now() - interval '4 days', hold_expires_at = now() - interval '1 minute' WHERE id = $1", [readyId]);
    expect((await expire('service_role')).rows).toEqual([{ expired: true }]);
    expect((await expire('service_role')).rows).toEqual([{ expired: false }]);
    expect((await db.query('SELECT status, copy_id FROM public.reservations WHERE id = $1', [waitingId])).rows)
      .toEqual([{ status: 'READY', copy_id: copies[0].id }]);
    expect((await db.query("SELECT user_id, type FROM public.notifications WHERE metadata->>'reservationId' = $1", [readyId])).rows)
      .toEqual([{ user_id: student1.id, type: 'RESERVATION_EXPIRED' }]);
  });

  it('claims each borrowing reminder, preserves the bell on retries and rejects ineligible calls', async () => {
    const { copies } = await createBookWithCopies(db, { title: 'Reminder test', copyStatuses: ['BORROWED'] });
    const { rows: [borrow] } = await db.query<{ id: string }>(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date)
       VALUES ($1, $2, now() + interval '1 hour') RETURNING id`, [student1.id, copies[0].id]
    );
    const claim = async (role: DbRole, kind: string) => (await withRole(db, role, student1.id, (tx) =>
      tx.query<{ lease: string | null }>(
        `SELECT public.claim_borrowing_reminder($1, $2, 'Reminder', 'Return this book', '{}'::jsonb) AS lease`, [borrow.id, kind]
      )
    )).rows[0].lease;
    await expect(claim('authenticated', 'DUE_SOON')).rejects.toThrow(/permission denied/);
    await expect(claim('service_role', 'SYSTEM')).rejects.toThrow(/Invalid reminder type/);
    expect(await claim('service_role', 'OVERDUE')).toBeNull();
    expect(await claim('service_role', 'DUE_SOON')).toBeTruthy();
    expect(await claim('service_role', 'DUE_SOON')).toBeNull();
    await db.query("UPDATE public.borrowing_records SET reminder_claim_until = now() - interval '1 minute' WHERE id = $1", [borrow.id]);
    expect(await claim('service_role', 'DUE_SOON')).toBeTruthy();
    expect((await db.query("SELECT type FROM public.notifications WHERE metadata->>'borrowingId' = $1", [borrow.id])).rows)
      .toEqual([{ type: 'DUE_SOON' }]);
    await db.query("DELETE FROM public.notifications WHERE metadata->>'borrowingId' = $1", [borrow.id]);
    await db.query('UPDATE public.borrowing_records SET reminder_claim_until = null WHERE id = $1', [borrow.id]);
    expect(await claim('service_role', 'DUE_SOON')).toBeTruthy();
    expect((await db.query("SELECT type FROM public.notifications WHERE metadata->>'borrowingId' = $1", [borrow.id])).rows).toEqual([]);
    await db.query("UPDATE public.borrowing_records SET reminder_sent = true, reminder_claim_until = null WHERE id = $1", [borrow.id]);
    expect(await claim('service_role', 'DUE_SOON')).toBeNull();
    await db.query("UPDATE public.borrowing_records SET borrowed_at = now() - interval '2 days', due_date = now() - interval '1 day' WHERE id = $1", [borrow.id]);
    expect(await claim('service_role', 'OVERDUE')).toBeTruthy();
    await db.query('UPDATE public.borrowing_records SET reminder_claim_until = null WHERE id = $1', [borrow.id]);
    expect(await claim('service_role', 'OVERDUE')).toBeTruthy();
    expect((await db.query("SELECT type FROM public.notifications WHERE metadata->>'borrowingId' = $1 ORDER BY type", [borrow.id])).rows)
      .toEqual([{ type: 'OVERDUE' }]);
  });

  it.each([false, true])('leaves a pre-upgrade bell intact when its email retries (borrowing ID present: %s)', async (hasBorrowingId) => {
    const { bookId, copies } = await createBookWithCopies(db, { title: 'Pre-upgrade reminder', copyStatuses: ['BORROWED'] });
    const due = new Date(Date.now() + 3600_000).toISOString();
    const metadata = JSON.stringify({ bookId, dueDate: due });
    const { rows: [borrow] } = await db.query<{ id: string }>(
      'INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date) VALUES ($1, $2, $3) RETURNING id',
      [student1.id, copies[0].id, due]
    );
    await db.query(`INSERT INTO public.notifications (user_id, title, content, type, priority, metadata)
      VALUES ($1, 'Original notice', 'Return this book', 'DUE_SOON', 'medium', $2)`,
      [student1.id, hasBorrowingId ? JSON.stringify({ bookId, dueDate: due, borrowingId: borrow.id }) : metadata]);
    const first = await withRole(db, 'service_role', null, (tx) =>
      tx.query<{ lease: string }>(
        `SELECT public.claim_borrowing_reminder($1, 'DUE_SOON', 'Second notice', 'Return this book', $2) AS lease`,
        [borrow.id, metadata]
      )
    );
    expect(first.rows[0].lease).toBeTruthy();
    expect((await db.query("SELECT title FROM public.notifications WHERE user_id = $1 AND type = 'DUE_SOON'", [student1.id])).rows)
      .toEqual([{ title: 'Original notice' }]);
  });

  it('compress_reservation_queue and get_next_due_date work accurately', async () => {
    const { bookId, copies } = await createBookWithCopies(db, {
      title: 'Queue & Due Book',
      copyStatuses: ['BORROWED', 'BORROWED'],
    });

    const d1 = new Date(Date.now() + 2 * 86400_000).toISOString();
    const d2 = new Date(Date.now() + 5 * 86400_000).toISOString();
    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status) VALUES ($1, $2, $3, 'OVERDUE'), ($4, $5, $6, 'ACTIVE')`,
      [student1.id, copies[0].id, d1, student2.id, copies[1].id, d2]
    );

    const nextDue = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ due: string }>(`SELECT public.get_next_due_date($1)::text AS due`, [bookId])
    );
    expect(new Date(nextDue.rows[0].due).getTime()).toBeCloseTo(new Date(d1).getTime(), -2);

    const resA = (
      await db.query<{ id: string }>(
        `INSERT INTO public.reservations (user_id, book_id, queue_position, status, created_at)
         VALUES ($1, $2, 1, 'ACTIVE', NOW() - interval '3 hours') RETURNING id`,
        [student1.id, bookId]
      )
    ).rows[0].id;
    const resB = (
      await db.query<{ id: string }>(
        `INSERT INTO public.reservations (user_id, book_id, queue_position, status, created_at)
         VALUES ($1, $2, 5, 'ACTIVE', NOW() - interval '2 hours') RETURNING id`,
        [student2.id, bookId]
      )
    ).rows[0].id;
    const resC = (
      await db.query<{ id: string }>(
        `INSERT INTO public.reservations (user_id, book_id, queue_position, status, created_at)
         VALUES ($1, $2, 9, 'ACTIVE', NOW() - interval '1 hour') RETURNING id`,
        [admin.id, bookId]
      )
    ).rows[0].id;

    await db.query(`UPDATE public.reservations SET status = 'CANCELLED' WHERE id = $1`, [resA]);
    await db.query(`SELECT public.compress_reservation_queue($1)`, [bookId]);

    const positions = await db.query<{ id: string; queue_position: number }>(
      `SELECT id, queue_position FROM public.reservations WHERE id IN ($1, $2) ORDER BY queue_position`,
      [resB, resC]
    );
    expect(positions.rows).toEqual([
      { id: resB, queue_position: 1 },
      { id: resC, queue_position: 2 },
    ]);
  });

  it('search_book_ids ranks matches by tier (ISBN > exact > prefix > title > author), filters, and respects RLS', async () => {
    const catId = (
      await db.query<{ id: string }>(`INSERT INTO public.categories (name, slug) VALUES ('CS', 'cs') RETURNING id`)
    ).rows[0].id;

    const exactTitle = await createBookWithCopies(db, {
      title: 'Clean',
      author: 'Someone',
      categoryId: catId,
      section: 'A1',
      copyStatuses: ['AVAILABLE'],
    });
    const prefixTitle = await createBookWithCopies(db, {
      title: 'Clean Architecture',
      author: 'Robert Martin',
      categoryId: catId,
      section: 'A1',
      copyStatuses: ['BORROWED'],
    });
    const containsTitle = await createBookWithCopies(db, {
      title: 'The Clean Coder',
      author: 'Robert Martin',
      categoryId: catId,
      section: 'A2',
      copyStatuses: ['AVAILABLE'],
    });
    const authorMatch = await createBookWithCopies(db, {
      title: 'Refactoring',
      author: 'Clean Author',
      isbn: '978-0-13-475759-9',
      categoryId: catId,
      section: 'A1',
      copyStatuses: ['AVAILABLE'],
    });
    const archivedBook = await createBookWithCopies(db, {
      title: 'Clean Archived',
      author: 'Old Author',
      isActive: false,
      copyStatuses: ['AVAILABLE'],
    });

    // Ranked order for 'clean'
    const ranked = await withRole(db, 'authenticated', student1.id, (tx) =>
      tx.query<{ id: string; total_count: string }>(
        `SELECT id, total_count::text FROM public.search_book_ids('clean', 'ALL', NULL, NULL, false, 0, 10)`
      )
    );
    // Archived hidden from student even with p_status='ALL' due to SECURITY INVOKER RLS
    expect(ranked.rows.map((r) => r.id)).toEqual([
      exactTitle.bookId,
      prefixTitle.bookId,
      containsTitle.bookId,
      authorMatch.bookId,
    ]);

    // Staff sees archived book too
    const staffArchived = await withRole(db, 'authenticated', librarian.id, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.search_book_ids('clean', 'ARCHIVED', NULL, NULL, false, 0, 10)`
      )
    );
    expect(staffArchived.rows.map((r) => r.id)).toEqual([archivedBook.bookId]);

    // Exact ISBN match (tier 0)
    const isbnRes = await withRole(db, 'anon', null, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.search_book_ids('978-0-13-475759-9', 'ACTIVE', NULL, NULL, false, 0, 10)`
      )
    );
    expect(isbnRes.rows.map((r) => r.id)).toEqual([authorMatch.bookId]);

    // ISBN typed without hyphens, with spaces, or as a partial run still matches the hyphenated record
    for (const typed of ['9780134757599', '978 0 13 475759 9', '0134757599', '47575']) {
      const res = await withRole(db, 'anon', null, (tx) =>
        tx.query<{ id: string }>(`SELECT id FROM public.search_book_ids($1, 'ACTIVE', NULL, NULL, false, 0, 10)`, [typed])
      );
      expect(res.rows.map((r) => r.id)).toEqual([authorMatch.bookId]);
    }
    // A non-ISBN word does not trigger the digits-only match
    const wordRes = await withRole(db, 'anon', null, (tx) =>
      tx.query<{ id: string }>(`SELECT id FROM public.search_book_ids('xyzzy', 'ACTIVE', NULL, NULL, false, 0, 10)`)
    );
    expect(wordRes.rows).toHaveLength(0);

    // Short query (<3 chars) matches title only (ignores author 'Clean Author')
    const shortRes = await withRole(db, 'anon', null, (tx) =>
      tx.query<{ id: string }>(
        `SELECT id FROM public.search_book_ids('cl', 'ACTIVE', NULL, NULL, true, 0, 10)`
      )
    );
    expect(shortRes.rows.map((r) => r.id)).toEqual([exactTitle.bookId, containsTitle.bookId]);
  });

  it('serves both sort directions from book indexes and paginates the filtered rows within RLS', async () => {
    const category = await db.query<{ id: string }>(
      `INSERT INTO public.categories (name, slug) VALUES ('Catalog Sort', 'catalog-sort') RETURNING id`
    );
    const categoryId = category.rows[0].id;
    const sameAuthorA = await createBookWithCopies(db, { title: 'Clean Code', author: 'Martin', categoryId });
    const sameAuthorB = await createBookWithCopies(db, { title: 'Clean Architecture', author: 'Martin', categoryId });
    const archived = await createBookWithCopies(db, { title: 'Clean Archived', author: 'Adams', categoryId, isActive: false });
    await createBookWithCopies(db, { title: 'Clean Other Category', author: 'Adams' });
    const [firstId, secondId] = [sameAuthorA.bookId, sameAuthorB.bookId].sort();

    for (const [userId, expected] of [[student1.id, secondId], [librarian.id, firstId]]) {
      const page = await withRole(db, 'authenticated', userId, (tx) => tx.query<{ id: string }>(
        `SELECT id FROM public.books WHERE category_id = $1 AND title ILIKE '%clean%' AND available_copies > 0
         ORDER BY author ASC, id ASC LIMIT 1 OFFSET 1`,
        [categoryId]
      ));
      expect(page.rows).toEqual([{ id: expected }]);
    }
    const staffFirst = await withRole(db, 'authenticated', librarian.id, (tx) => tx.query<{ id: string }>(
      `SELECT id FROM public.books WHERE category_id = $1 ORDER BY author ASC, id ASC LIMIT 1`,
      [categoryId]
    ));
    expect(staffFirst.rows).toEqual([{ id: archived.bookId }]);

    await db.transaction(async (tx) => {
      // Force the planner to consider ordered access on the small test fixture.
      await tx.exec('SET LOCAL enable_seqscan = off');
      for (const column of ['title', 'author', 'available_copies', 'created_at']) {
        for (const direction of ['ASC', 'DESC']) {
          const plan = await tx.query<{ 'QUERY PLAN': string }>(
            `EXPLAIN SELECT id FROM public.books ORDER BY ${column} ${direction}, id ${direction} LIMIT 2`
          );
          expect(plan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(`books_${column}_id_idx`);
        }
      }
    });
  });

  it('transfer_super_admin_ownership transfers singleton ownership atomically and rejects unauthorized callers', async () => {
    await expect(
      withRole(db, 'authenticated', student1.id, (tx) =>
        tx.query(`SELECT public.transfer_super_admin_ownership($1, $2)`, [admin.id, librarian.id])
      )
    ).rejects.toThrow(/Unauthorized: Only the current super admin can transfer ownership|permission denied/);

    await expect(
      withRole(db, 'service_role', null, (tx) =>
        tx.query(`SELECT public.transfer_super_admin_ownership($1, $2)`, [student1.id, librarian.id])
      )
    ).rejects.toThrow(/Current user is not the super admin/);

    await expect(
      withRole(db, 'service_role', null, (tx) =>
        tx.query(`SELECT public.transfer_super_admin_ownership($1, $2)`, [admin.id, '00000000-0000-0000-0000-000000000000'])
      )
    ).rejects.toThrow(/Target user does not exist/);

    await withRole(db, 'service_role', null, (tx) =>
      tx.query(`SELECT public.transfer_super_admin_ownership($1, $2)`, [admin.id, librarian.id])
    );

    const roles = await db.query<{ id: string; role: string }>(
      `SELECT id, role::text FROM public.profiles WHERE id IN ($1, $2)`,
      [admin.id, librarian.id]
    );
    const roleMap = new Map(roles.rows.map((r) => [r.id, r.role]));
    expect(roleMap.get(admin.id)).toBe('librarian');
    expect(roleMap.get(librarian.id)).toBe('super_admin');
  });

  it('annual_student_reset, reactivate_users_bulk, send_bulk_notifications_by_target, get_analytics_summary, and auto_checkout_forgotten_attendance work with proper RBAC', async () => {
    // annual_student_reset: only student patrons go back to PENDING (paper REQ033); faculty patrons keep their status
    await expect(
      withRole(db, 'authenticated', librarian.id, (tx) => tx.query(`SELECT public.annual_student_reset()`))
    ).rejects.toThrow(/Unauthorized/);

    await db.query("UPDATE public.profiles SET patron_type = 'faculty' WHERE id = $1", [student1.id]);
    const facultyBefore = await db.query<{ status: string; card_status: string }>(
      `SELECT p.status, lc.status AS card_status FROM public.profiles p JOIN public.library_cards lc ON lc.user_id = p.id WHERE p.id = $1`,
      [student1.id]
    );
    const resetRes = await withRole(db, 'authenticated', admin.id, (tx) =>
      tx.query<{ cnt: number }>(`SELECT public.annual_student_reset() AS cnt`)
    );
    expect(resetRes.rows[0].cnt).toBe(2); // student2, pendingStudent (student1 is faculty)

    const afterReset = await db.query<{ id: string; role: string; status: string; card_status: string }>(
      `SELECT p.id, p.role::text, p.status, lc.status AS card_status
       FROM public.profiles p JOIN public.library_cards lc ON lc.user_id = p.id`
    );
    for (const row of afterReset.rows) {
      if (row.id === student1.id) {
        expect(row.status).toBe(facultyBefore.rows[0].status);
        expect(row.card_status).toBe(facultyBefore.rows[0].card_status);
        expect(row.status).not.toBe('PENDING');
      } else if (row.role === 'patron') {
        // Students wait for approval again; the semestral reset never suspends them.
        expect(row.status).toBe('PENDING');
        expect(row.card_status).toBe('PENDING');
      } else {
        expect(row.status).toBe('ACTIVE');
      }
    }

    // Put student1 back as a suspended student so the reactivation checks below start from a reset state.
    await db.query(`UPDATE public.profiles SET patron_type = 'student', status = 'SUSPENDED' WHERE id = $1`, [student1.id]);

    // reactivate_users_bulk: student/SA rejected; librarian only reactivates students; super_admin reactivates any
    await expect(
      withRole(db, 'authenticated', sa.id, (tx) =>
        tx.query(`SELECT public.reactivate_users_bulk($1::uuid[])`, [[student1.id]])
      )
    ).rejects.toThrow(/Unauthorized/);

    await db.query(`UPDATE public.profiles SET status = 'SUSPENDED' WHERE id = $1`, [sa.id]);
    const libReactivate = await withRole(db, 'authenticated', librarian.id, (tx) =>
      tx.query<{ cnt: number }>(`SELECT public.reactivate_users_bulk($1::uuid[]) AS cnt`, [[student1.id, sa.id]])
    );
    expect(libReactivate.rows[0].cnt).toBe(1);
    expect(
      (await db.query<{ status: string }>(`SELECT status FROM public.profiles WHERE id = $1`, [sa.id])).rows[0].status
    ).toBe('SUSPENDED');

    const adminReactivate = await withRole(db, 'authenticated', admin.id, (tx) =>
      tx.query<{ cnt: number }>(`SELECT public.reactivate_users_bulk($1::uuid[]) AS cnt`, [[sa.id, student2.id]])
    );
    expect(adminReactivate.rows[0].cnt).toBe(2);

    const emptyReactivate = await withRole(db, 'authenticated', librarian.id, (tx) =>
      tx.query<{ cnt: number }>(`SELECT public.reactivate_users_bulk('{}'::uuid[]) AS cnt`)
    );
    expect(emptyReactivate.rows[0].cnt).toBe(0);

    // send_bulk_notifications_by_target: SA rejected; manager sends to students (student + library_staff) or all
    await expect(
      withRole(db, 'authenticated', sa.id, (tx) =>
        tx.query(`SELECT public.send_bulk_notifications_by_target('students', 'Hi', 'Body')`)
      )
    ).rejects.toThrow(/Unauthorized/);

    const sentStudents = await withRole(db, 'authenticated', librarian.id, (tx) =>
      tx.query<{ cnt: number }>(
        `SELECT public.send_bulk_notifications_by_target('students', 'Term Start', 'Welcome back') AS cnt`
      )
    );
    expect(sentStudents.rows[0].cnt).toBe(4); // student1, student2, pendingStudent, and library_staff (sa)

    const studentNotifUsers = await db.query<{ user_id: string }>(
      `SELECT user_id FROM public.notifications WHERE title = 'Term Start' ORDER BY user_id`
    );
    expect(studentNotifUsers.rows.map((r) => r.user_id)).toEqual(
      [student1.id, student2.id, pendingStudent.id, sa.id].sort()
    );

    const sentAll = await withRole(db, 'authenticated', admin.id, (tx) =>
      tx.query<{ cnt: number }>(
        `SELECT public.send_bulk_notifications_by_target('all', 'Notice', 'Maintenance') AS cnt`
      )
    );
    expect(sentAll.rows[0].cnt).toBe(6);

    // auto_checkout_forgotten_attendance: closes yesterday's Manila attendance at library_closing_time (default 17:00), leaves today's open
    const yesterdayCheckIn = await db.query<{ id: string }>(
      `INSERT INTO public.attendance (user_id, check_in_at)
       VALUES ($1, (((NOW() AT TIME ZONE 'Asia/Manila')::date - 1) + time '09:30:00') AT TIME ZONE 'Asia/Manila')
       RETURNING id`,
      [student1.id]
    );
    const todayCheckIn = await db.query<{ id: string }>(
      `INSERT INTO public.attendance (user_id, check_in_at)
       VALUES ($1, ((NOW() AT TIME ZONE 'Asia/Manila')::date + time '00:05:00') AT TIME ZONE 'Asia/Manila')
       RETURNING id`,
      [student2.id]
    );

    await db.query(`SELECT public.auto_checkout_forgotten_attendance()`);

    const yesterdayAfter = await db.query<{ notes: string; manila_hour: number; manila_min: number }>(
      `SELECT notes,
              EXTRACT(HOUR FROM (check_out_at AT TIME ZONE 'Asia/Manila'))::int AS manila_hour,
              EXTRACT(MINUTE FROM (check_out_at AT TIME ZONE 'Asia/Manila'))::int AS manila_min
       FROM public.attendance WHERE id = $1`,
      [yesterdayCheckIn.rows[0].id]
    );
    expect(yesterdayAfter.rows[0]).toEqual({
      notes: 'No Log Out',
      manila_hour: 17,
      manila_min: 0,
    });

    const todayAfter = await db.query<{ check_out_at: string | null }>(
      `SELECT check_out_at FROM public.attendance WHERE id = $1`,
      [todayCheckIn.rows[0].id]
    );
    expect(todayAfter.rows[0].check_out_at).toBeNull();

    // Custom closing time + check-in after closing time never yields check_out_at < check_in_at
    await db.query(
      `UPDATE public.system_settings SET value = '19:30' WHERE key = 'library_closing_time'`
    );
    const beforeCustomClosing = await db.query<{ id: string }>(
      `INSERT INTO public.attendance (user_id, check_in_at)
       VALUES ($1, (((NOW() AT TIME ZONE 'Asia/Manila')::date - 2) + time '10:00:00') AT TIME ZONE 'Asia/Manila')
       RETURNING id`,
      [student1.id]
    );
    const afterCustomClosing = await db.query<{ id: string }>(
      `INSERT INTO public.attendance (user_id, check_in_at)
       VALUES ($1, (((NOW() AT TIME ZONE 'Asia/Manila')::date - 2) + time '21:15:00') AT TIME ZONE 'Asia/Manila')
       RETURNING id`,
      [sa.id]
    );

    await db.query(`SELECT public.auto_checkout_forgotten_attendance()`);

    const beforeRes = await db.query<{ notes: string; manila_hour: number; manila_min: number; non_negative: boolean }>(
      `SELECT notes,
              EXTRACT(HOUR FROM (check_out_at AT TIME ZONE 'Asia/Manila'))::int AS manila_hour,
              EXTRACT(MINUTE FROM (check_out_at AT TIME ZONE 'Asia/Manila'))::int AS manila_min,
              (check_out_at >= check_in_at) AS non_negative
       FROM public.attendance WHERE id = $1`,
      [beforeCustomClosing.rows[0].id]
    );
    expect(beforeRes.rows[0]).toEqual({
      notes: 'No Log Out',
      manila_hour: 19,
      manila_min: 30,
      non_negative: true,
    });

    const afterRes = await db.query<{ notes: string; manila_hour: number; manila_min: number; non_negative: boolean; same_ts: boolean }>(
      `SELECT notes,
              EXTRACT(HOUR FROM (check_out_at AT TIME ZONE 'Asia/Manila'))::int AS manila_hour,
              EXTRACT(MINUTE FROM (check_out_at AT TIME ZONE 'Asia/Manila'))::int AS manila_min,
              (check_out_at >= check_in_at) AS non_negative,
              (check_out_at = check_in_at) AS same_ts
       FROM public.attendance WHERE id = $1`,
      [afterCustomClosing.rows[0].id]
    );
    expect(afterRes.rows[0]).toEqual({
      notes: 'No Log Out',
      manila_hour: 21,
      manila_min: 15,
      non_negative: true,
      same_ts: true,
    });

    // Malformed library_closing_time safely falls back to 17:00
    await db.query(
      `UPDATE public.system_settings SET value = 'invalid-time' WHERE key = 'library_closing_time'`
    );
    const fallbackCheckIn = await db.query<{ id: string }>(
      `INSERT INTO public.attendance (user_id, check_in_at)
       VALUES ($1, (((NOW() AT TIME ZONE 'Asia/Manila')::date - 3) + time '08:00:00') AT TIME ZONE 'Asia/Manila')
       RETURNING id`,
      [student1.id]
    );
    await db.query(`SELECT public.auto_checkout_forgotten_attendance()`);
    const fallbackRes = await db.query<{ notes: string; manila_hour: number; manila_min: number }>(
      `SELECT notes,
              EXTRACT(HOUR FROM (check_out_at AT TIME ZONE 'Asia/Manila'))::int AS manila_hour,
              EXTRACT(MINUTE FROM (check_out_at AT TIME ZONE 'Asia/Manila'))::int AS manila_min
       FROM public.attendance WHERE id = $1`,
      [fallbackCheckIn.rows[0].id]
    );
    expect(fallbackRes.rows[0]).toEqual({
      notes: 'No Log Out',
      manila_hour: 17,
      manila_min: 0,
    });
    // Restore default closing time
    await db.query(
      `UPDATE public.system_settings SET value = '17:00' WHERE key = 'library_closing_time'`
    );

    // get_analytics_summary: SA rejected; librarian/super_admin gets 7d, 30d, 1y summaries
    await expect(
      withRole(db, 'authenticated', sa.id, (tx) => tx.query(`SELECT public.get_analytics_summary('7d')`))
    ).rejects.toThrow(/Forbidden/);

    const catId = (
      await db.query<{ id: string }>(`INSERT INTO public.categories (name, slug) VALUES ('Fiction', 'fiction') RETURNING id`)
    ).rows[0].id;
    const { copies } = await createBookWithCopies(db, {
      title: 'Dune',
      categoryId: catId,
      copyStatuses: ['BORROWED'],
    });
    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
       VALUES ($1, $2, NOW() - interval '1 day', NOW() + interval '10 days', 'ACTIVE')`,
      [student1.id, copies[0].id]
    );

    const summary7d = await withRole(db, 'authenticated', librarian.id, (tx) =>
      tx.query<{ summary: Record<string, unknown[]> }>(`SELECT public.get_analytics_summary('7d') AS summary`)
    );
    expect(summary7d.rows[0].summary.attendanceTrends).toHaveLength(7);
    expect(summary7d.rows[0].summary.borrowingTrends).toHaveLength(7);
    expect(summary7d.rows[0].summary.peakHours).toHaveLength(11); // 8 AM to 6 PM
    expect(summary7d.rows[0].summary.categoryDistribution).toEqual([{ name: 'Fiction', value: 1 }]);
    expect(summary7d.rows[0].summary.popularBooks).toHaveLength(1);

    const summary30d = await withRole(db, 'authenticated', admin.id, (tx) =>
      tx.query<{ summary: Record<string, unknown[]> }>(`SELECT public.get_analytics_summary('30d') AS summary`)
    );
    expect(summary30d.rows[0].summary.attendanceTrends).toHaveLength(30);

    const summary1y = await withRole(db, 'authenticated', admin.id, (tx) =>
      tx.query<{ summary: Record<string, unknown[]> }>(`SELECT public.get_analytics_summary('1y') AS summary`)
    );
    expect(summary1y.rows[0].summary.attendanceTrends.length).toBeGreaterThanOrEqual(12);
  });

  it('archive_old_logs enforces super_admin, rejects recent cutoffs, and moves only eligible completed rows', async () => {
    const patron = student1;
    const patron2 = student2;

    const { copies } = await createBookWithCopies(db, {
      title: 'Archive Test Book',
      copyStatuses: ['AVAILABLE', 'AVAILABLE', 'AVAILABLE', 'BORROWED', 'BORROWED', 'LOST'],
    });

    // Compute a cutoff strictly more than 1 year old and one strictly less than 1 year old in Manila time
    const datesRes = await db.query<{ valid_cutoff: string; too_recent: string }>(
      `SELECT
         (((NOW() AT TIME ZONE 'Asia/Manila')::date - INTERVAL '1 year' - INTERVAL '10 days')::date)::text AS valid_cutoff,
         (((NOW() AT TIME ZONE 'Asia/Manila')::date - INTERVAL '1 year' + INTERVAL '1 day')::date)::text AS too_recent`
    );
    const { valid_cutoff: validCutoff, too_recent: tooRecent } = datesRes.rows[0];

    // 1. Non-super-admin roles & anon denied
    await expect(
      withRole(db, 'anon', null, (tx) => tx.query(`SELECT public.archive_old_logs($1::date)`, [validCutoff]))
    ).rejects.toThrow();
    for (const actorId of [patron.id, sa.id, librarian.id]) {
      await expect(
        withRole(db, 'authenticated', actorId, (tx) => tx.query(`SELECT public.archive_old_logs($1::date)`, [validCutoff]))
      ).rejects.toThrow(/Unauthorized/);
    }

    // 2. Cutoff less than 1 year old or null refused
    await expect(
      withRole(db, 'authenticated', admin.id, (tx) => tx.query(`SELECT public.archive_old_logs($1::date)`, [tooRecent]))
    ).rejects.toThrow(/at least 1 year old/);
    await expect(
      withRole(db, 'authenticated', admin.id, (tx) => tx.query(`SELECT public.archive_old_logs(NULL::date)`))
    ).rejects.toThrow(/at least 1 year old/);

    // 3. Seed borrowing_records (eligible vs ineligible)
    const oldStart = `('${validCutoff}'::date - 30)::timestamp AT TIME ZONE 'Asia/Manila'`;
    const oldDue = `('${validCutoff}'::date - 16)::timestamp AT TIME ZONE 'Asia/Manila'`;
    const oldEnd = `('${validCutoff}'::date - 10)::timestamp AT TIME ZONE 'Asia/Manila'`;
    const afterCutoff = `('${validCutoff}'::date + 2)::timestamp AT TIME ZONE 'Asia/Manila'`;

    // Eligible 1: RETURNED, no fine, before cutoff
    const brEligibleClean = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, returned_at, status)
         VALUES ($1, $2, ${oldStart}, ${oldDue}, ${oldEnd}, 'RETURNED') RETURNING id`,
        [patron.id, copies[0].id]
      )
    ).rows[0].id;

    // Eligible 2: RETURNED, settled fine (CONDONED with remarks & settled_by), before cutoff
    const brEligibleSettled = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (
           user_id, book_copy_id, borrowed_at, due_date, returned_at, status,
           fine_amount, fine_settled_at, fine_resolution, fine_remarks, fine_settled_by
         ) VALUES (
           $1, $2, ${oldStart}, ${oldDue}, ${oldEnd}, 'RETURNED',
           25.00, ${oldEnd}, 'CONDONED', 'Medical excuse approved', $3
         ) RETURNING id`,
        [patron.id, copies[1].id, librarian.id]
      )
    ).rows[0].id;

    // Ineligible 1: RETURNED before cutoff, but UNSETTLED receivable fine
    const brUnsettled = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (
           user_id, book_copy_id, borrowed_at, due_date, returned_at, status, fine_amount
         ) VALUES ($1, $2, ${oldStart}, ${oldDue}, ${oldEnd}, 'RETURNED', 30.00) RETURNING id`,
        [patron.id, copies[2].id]
      )
    ).rows[0].id;

    // Ineligible 2: ACTIVE old borrow
    const brActive = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES ($1, $2, ${oldStart}, ${oldDue}, 'ACTIVE') RETURNING id`,
        [patron.id, copies[3].id]
      )
    ).rows[0].id;

    // Ineligible 3: OVERDUE old borrow
    const brOverdue = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES ($1, $2, ${oldStart}, ${oldDue}, 'OVERDUE') RETURNING id`,
        [patron.id, copies[4].id]
      )
    ).rows[0].id;

    // Ineligible 4: LOST old borrow
    const brLost = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status)
         VALUES ($1, $2, ${oldStart}, ${oldDue}, 'LOST') RETURNING id`,
        [patron.id, copies[5].id]
      )
    ).rows[0].id;

    // Ineligible 5: RETURNED on/after cutoff
    const brRecent = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, returned_at, status)
         VALUES ($1, $2, ${oldStart}, ${oldDue}, ${afterCutoff}, 'RETURNED') RETURNING id`,
        [patron2.id, copies[0].id]
      )
    ).rows[0].id;

    // 4. Seed attendance (eligible vs ineligible)
    // Eligible attendance: checked out before cutoff with 'No Log Out' note
    const attEligible = (
      await db.query<{ id: string }>(
        `INSERT INTO public.attendance (user_id, check_in_at, check_out_at, notes)
         VALUES ($1, ${oldStart}, ${oldEnd}, 'No Log Out') RETURNING id`,
        [patron.id]
      )
    ).rows[0].id;

    // Ineligible attendance 1: open check-in (check_out_at IS NULL)
    const attOpen = (
      await db.query<{ id: string }>(
        `INSERT INTO public.attendance (user_id, check_in_at)
         VALUES ($1, ${oldStart}) RETURNING id`,
        [patron.id]
      )
    ).rows[0].id;

    // Ineligible attendance 2: checked out on/after cutoff
    const attRecent = (
      await db.query<{ id: string }>(
        `INSERT INTO public.attendance (user_id, check_in_at, check_out_at)
         VALUES ($1, ${oldStart}, ${afterCutoff}) RETURNING id`,
        [patron2.id]
      )
    ).rows[0].id;

    // Run RPC as super_admin
    const res = await withRole(db, 'authenticated', admin.id, (tx) =>
      tx.query<{ result: { before: string; borrowing_count: number; attendance_count: number; total_count: number } }>(
        `SELECT public.archive_old_logs($1::date) AS result`,
        [validCutoff]
      )
    );

    expect(res.rows[0].result).toEqual({
      before: validCutoff,
      borrowing_count: 2,
      attendance_count: 1,
      total_count: 3,
    });

    // Verify remaining rows in live tables
    const liveBorrowingIds = (
      await db.query<{ id: string }>(`SELECT id FROM public.borrowing_records ORDER BY id`)
    ).rows.map((r) => r.id);
    expect(new Set(liveBorrowingIds)).toEqual(new Set([brUnsettled, brActive, brOverdue, brLost, brRecent]));

    const liveAttendanceIds = (
      await db.query<{ id: string }>(`SELECT id FROM public.attendance ORDER BY id`)
    ).rows.map((r) => r.id);
    expect(new Set(liveAttendanceIds)).toEqual(new Set([attOpen, attRecent]));

    // Verify archived rows & WP1/WP3 columns preserved
    const archBorrowing = await db.query<{
      id: string;
      fine_resolution: string | null;
      fine_remarks: string | null;
      fine_settled_by: string | null;
      archived_at: string;
    }>(`SELECT id, fine_resolution, fine_remarks, fine_settled_by, archived_at FROM public.borrowing_records_archive`);
    expect(new Set(archBorrowing.rows.map((r) => r.id))).toEqual(new Set([brEligibleClean, brEligibleSettled]));
    const settledArch = archBorrowing.rows.find((r) => r.id === brEligibleSettled)!;
    expect(settledArch.fine_resolution).toBe('CONDONED');
    expect(settledArch.fine_remarks).toBe('Medical excuse approved');
    expect(settledArch.fine_settled_by).toBe(librarian.id);
    expect(settledArch.archived_at).toBeTruthy();

    const archAttendance = await db.query<{ id: string; notes: string | null; archived_at: string }>(
      `SELECT id, notes, archived_at FROM public.attendance_archive`
    );
    expect(archAttendance.rows).toHaveLength(1);
    expect(archAttendance.rows[0].id).toBe(attEligible);
    expect(archAttendance.rows[0].notes).toBe('No Log Out');
    expect(archAttendance.rows[0].archived_at).toBeTruthy();
  });
});

describe('QA circulation fixes (20261117120000)', () => {
  let db: PGlite;
  let librarian: { id: string; cardNumber: string };
  let student1: { id: string; cardNumber: string };
  let student2: { id: string; cardNumber: string };

  beforeEach(async () => {
    db = await bootLuminaDb();
    await createUser(db, { email: 'admin@alabang.sti.edu.ph', fullName: 'Admin User' });
    librarian = await createUser(db, { email: 'lib@alabang.sti.edu.ph', fullName: 'Librarian User', role: 'librarian', status: 'ACTIVE', cardStatus: 'ACTIVE' });
    student1 = await createUser(db, { email: 'juan.111111@alabang.sti.edu.ph', fullName: 'Juan Dela Cruz', status: 'ACTIVE', cardStatus: 'ACTIVE' });
    student2 = await createUser(db, { email: 'maria.222222@alabang.sti.edu.ph', fullName: 'Maria Clara', status: 'ACTIVE', cardStatus: 'ACTIVE' });
  });

  afterAll(async () => {
    if (db) await db.close();
  });

  const reserve = (userId: string, bookId: string) =>
    withRole(db, 'authenticated', userId, (tx) =>
      tx.query<{ res: Record<string, unknown> }>(`SELECT public.create_reservation_atomic($1, $2) AS res`, [userId, bookId])
    ).then((r) => r.rows[0].res);

  const checkout = (card: string, qr: string, key: string | null = null) =>
    db
      .query<{ res: Record<string, unknown> }>(`SELECT public.process_qr_checkout($1, $2, $3, $4, false) AS res`, [librarian.id, card, qr, key])
      .then((r) => r.rows[0].res);

  const giveBorrow = async (userId: string, copyId: string, status: string, dueOffset: string, fine: number | null = null) => {
    await db.query(`UPDATE public.book_copies SET status = $2 WHERE id = $1`, [copyId, status === 'LOST' ? 'LOST' : 'BORROWED']);
    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, status, fine_amount)
       VALUES ($1, $2, NOW() - interval '30 days', NOW() + $3::interval, $4, $5)`,
      [userId, copyId, dueOffset, status, fine]
    );
  };

  it('returning a borrowed copy promotes the next hold to READY and notifies that patron', async () => {
    const { bookId, copies } = await createBookWithCopies(db, { title: 'Queued Book' });
    expect(await checkout(student1.cardNumber, copies[0].qr)).toMatchObject({ ok: true });
    expect(await reserve(student2.id, bookId)).toMatchObject({ ok: true, status: 'ACTIVE' });

    const ret = await db.query<{ res: Record<string, unknown> }>(`SELECT public.process_qr_return($1, $2, NULL, false) AS res`, [librarian.id, copies[0].qr]);
    expect(ret.rows[0].res).toMatchObject({ ok: true, reservation_ready: true });

    const notes = await db.query<{ title: string; type: string; priority: string; content: string }>(
      `SELECT title, type, priority, content FROM public.notifications WHERE user_id = $1`,
      [student2.id]
    );
    expect(notes.rows).toHaveLength(1);
    expect(notes.rows[0]).toMatchObject({ title: 'Reservation Ready for Pickup', type: 'RESERVATION', priority: 'high' });
    expect(notes.rows[0].content).toContain('"Queued Book" is ready for pickup');
    expect((await db.query(`SELECT id FROM public.notifications WHERE user_id = $1`, [student1.id])).rows).toHaveLength(0);
  });

  it('refuses reservations and checkouts of archived titles', async () => {
    const { bookId, copies } = await createBookWithCopies(db, { title: 'Archived', isActive: false });
    expect(await reserve(student1.id, bookId)).toMatchObject({ ok: false, code: 'BOOK_ARCHIVED' });
    expect(await checkout(student1.cardNumber, copies[0].qr)).toMatchObject({ ok: false, code: 'BOOK_ARCHIVED' });
    expect((await db.query(`SELECT id FROM public.reservations`)).rows).toHaveLength(0);
    expect((await db.query(`SELECT id FROM public.borrowing_records`)).rows).toHaveLength(0);
  });

  it('blocks reservations for overdue borrows, lost borrows and unpaid fines, with the checkout wording', async () => {
    const { bookId } = await createBookWithCopies(db, { title: 'Wanted' });
    const other = await createBookWithCopies(db, { title: 'Held', copyStatuses: ['AVAILABLE', 'AVAILABLE'] });

    // Not yet due: allowed
    await giveBorrow(student1.id, other.copies[0].id, 'ACTIVE', '3 days');
    expect(await reserve(student1.id, bookId)).toMatchObject({ ok: true });
    await db.query(`DELETE FROM public.reservations`);
    await db.query(`UPDATE public.book_copies SET status = 'AVAILABLE' WHERE book_id = $1`, [bookId]);

    // ACTIVE but past due (cron has not flipped it yet) counts as overdue
    await db.query(`UPDATE public.borrowing_records SET due_date = NOW() - interval '2 days' WHERE user_id = $1`, [student1.id]);
    const overdue = await reserve(student1.id, bookId);
    expect(overdue).toMatchObject({ ok: false, code: 'BORROWING_BLOCKED' });
    expect(overdue.message).toMatch(/^User has 1 overdue book\(s\) and ₱\d+\.00 in unpaid fines\./);

    // LOST borrow counts as overdue
    await giveBorrow(student2.id, other.copies[1].id, 'LOST', '5 days', 0);
    expect(await reserve(student2.id, bookId)).toMatchObject({
      ok: false,
      code: 'BORROWING_BLOCKED',
      message: 'User has 1 overdue book(s). Please return them before borrowing more.',
    });

    // Returned borrow with an unsettled fine
    await db.query(`DELETE FROM public.borrowing_records`);
    await db.query(`UPDATE public.book_copies SET status = 'AVAILABLE'`);
    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date, returned_at, status, fine_amount)
       VALUES ($1, $2, NOW() - interval '20 days', NOW() - interval '6 days', NOW() - interval '1 day', 'RETURNED', 25)`,
      [student1.id, other.copies[0].id]
    );
    expect(await reserve(student1.id, bookId)).toMatchObject({
      ok: false,
      code: 'BORROWING_BLOCKED',
      message: 'User has ₱25.00 in unpaid fines. Please settle them before borrowing more.',
    });

    // Settled fine: allowed again
    await db.query(`UPDATE public.borrowing_records SET fine_settled_at = NOW(), fine_resolution = 'PAID'`);
    expect(await reserve(student1.id, bookId)).toMatchObject({ ok: true });
  });

  it('checkout of a READY hold sets fulfilled_at', async () => {
    const { bookId, copies } = await createBookWithCopies(db, { title: 'Hold Me' });
    const rsv = await reserve(student1.id, bookId);
    expect(rsv).toMatchObject({ ok: true, status: 'READY' });
    await db.query(`UPDATE public.reservations SET fulfilled_at = NULL WHERE id = $1`, [rsv.reservation_id]);
    expect(await checkout(student1.cardNumber, copies[0].qr)).toMatchObject({ ok: true });
    const row = await db.query<{ status: string; fulfilled: boolean }>(
      `SELECT status::text, fulfilled_at IS NOT NULL AS fulfilled FROM public.reservations WHERE id = $1`,
      [rsv.reservation_id]
    );
    expect(row.rows[0]).toEqual({ status: 'FULFILLED', fulfilled: true });
  });

  it('rejects a reused idempotency key with a different card or book, but replays the same request', async () => {
    const { copies } = await createBookWithCopies(db, { title: 'Twice', copyStatuses: ['AVAILABLE', 'AVAILABLE'] });
    const first = await checkout(student1.cardNumber, copies[0].qr, 'k-1');
    expect(first).toMatchObject({ ok: true });
    expect(await checkout(student1.cardNumber, copies[0].qr, 'k-1')).toMatchObject({ ok: true, idempotent: true, borrowing_id: first.borrowing_id });
    expect(await checkout(student1.cardNumber, copies[1].qr, 'k-1')).toMatchObject({ ok: false, code: 'IDEMPOTENCY_CONFLICT' });
    expect(await checkout(student2.cardNumber, copies[0].qr, 'k-1')).toMatchObject({ ok: false, code: 'IDEMPOTENCY_CONFLICT' });
    expect((await db.query(`SELECT id FROM public.borrowing_records`)).rows).toHaveLength(1);

    const ret = (qr: string) =>
      db
        .query<{ res: Record<string, unknown> }>(`SELECT public.process_qr_return($1, $2, 'r-1', false) AS res`, [librarian.id, qr])
        .then((r) => r.rows[0].res);
    expect(await ret(copies[0].qr)).toMatchObject({ ok: true });
    expect(await ret(copies[0].qr)).toMatchObject({ ok: true, idempotent: true });
    expect(await ret(copies[1].qr)).toMatchObject({ ok: false, code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('scanning a found LOST copy closes the lost borrow, computes the overdue fine and frees the copy', async () => {
    const { copies } = await createBookWithCopies(db, { title: 'Found Book' });
    await giveBorrow(student1.id, copies[0].id, 'LOST', '-3 days');

    const res = await db.query<{ res: Record<string, unknown> }>(`SELECT public.process_qr_return($1, $2, NULL, false) AS res`, [librarian.id, copies[0].qr]);
    expect(res.rows[0].res).toMatchObject({ ok: true, student_name: 'Juan Dela Cruz', overdue_days: 3, fine_amount: 15 });

    const borrow = await db.query<{ status: string; returned: boolean; fine_amount: string }>(
      `SELECT status::text, returned_at IS NOT NULL AS returned, fine_amount::text FROM public.borrowing_records`
    );
    expect(borrow.rows[0]).toEqual({ status: 'RETURNED', returned: true, fine_amount: '15.00' });
    expect((await db.query<{ status: string }>(`SELECT status FROM public.book_copies WHERE id = $1`, [copies[0].id])).rows[0].status).toBe('AVAILABLE');
  });
});

describe('Library holdings (20261202120000)', () => {
  let db: PGlite;
  beforeEach(async () => { db = await bootLuminaDb(); });
  afterEach(async () => { await db.close(); });

  const register = (books: object[], role: DbRole = 'service_role') => withRole(db, role, null, (tx) =>
    tx.query<{ result: { books: { id: string; copyIds: string[] }[]; copyIds: string[] } }>(
      'select public.apply_catalog_spreadsheet($1::jsonb, $2::jsonb) as result', [JSON.stringify(books), '[]']));
  const accounting = {
    book: { title: 'Mock Accounting', author: 'A. Mock', edition: '2nd', publisher: 'Mock Press', author_number: 'M71a', copyright_text: '1998-99', published_year: 1998, dewey_decimal: "621.382'2", section: 'Reference', location: 'II-B' },
    copies: [{ accession_number: '4622' }, { accession_number: '4622a', location: 'III-A', call_number: '004.22', section: 'Fiction', author_number: 'M72' }],
  };
  const count = async (table: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0].n;

  it('keeps every register value, with a copy storing only what differs', async () => {
    await register([accounting]);
    expect((await db.query(`select title, edition, publisher, author_number, copyright_text, dewey_decimal, section, location, total_copies from public.books`)).rows)
      .toEqual([{ title: 'Mock Accounting', edition: '2nd', publisher: 'Mock Press', author_number: 'M71a', copyright_text: '1998-99', dewey_decimal: "621.382'2", section: 'Reference', location: 'II-B', total_copies: 2 }]);
    expect((await db.query(`select accession_number, accession_sort::int as sort, section, location, call_number, author_number from public.book_copies order by accession_number`)).rows).toEqual([
      { accession_number: '4622', sort: 4622, section: null, location: null, call_number: null, author_number: null },
      { accession_number: '4622a', sort: 4622, section: 'Fiction', location: 'III-A', call_number: '004.22', author_number: 'M72' },
    ]);
  });

  it('rejects a repeated accession number in any letter case, or a bad one, and saves nothing from that batch', async () => {
    await register([accounting]);
    for (const number of ['4622', '4622A', '12 34', 'x'.repeat(21)]) {
      await expect(register([{ book: { title: 'Good', author: 'B' }, copies: [{ accession_number: '1' }] }, { book: { title: 'Bad', author: 'B' }, copies: [{ accession_number: number }] }])).rejects.toThrow();
    }
    expect(await count('public.books')).toBe(1);
    expect(await count('public.book_copies')).toBe(2);
  });

  it('treats another edition or year as its own title and still refuses the same title twice', async () => {
    await register([accounting]);
    const other = (changes: object, accession: string) => [{ book: { ...accounting.book, ...changes }, copies: [{ accession_number: accession }] }];
    await register(other({ edition: '3rd' }, '10'));
    await register(other({ copyright_text: null, published_year: 2001 }, '11'));
    await expect(register(other({ title: ' mock ACCOUNTING ' }, '12'))).rejects.toThrow('matching title');
    expect(await count('public.books')).toBe(3);
  });

  it('numbers copies itself when no accession number is given, and sorts 9 before 10', async () => {
    const { bookId } = await createBookWithCopies(db, { title: 'Plain' });
    await withRole(db, 'service_role', null, (tx) => tx.query('select * from public.create_book_copy_batch($1::jsonb)',
      [JSON.stringify([{ book_id: bookId }, { book_id: bookId, accession_number: '10' }, { book_id: bookId, accession_number: '9' }])]));
    const { rows } = await db.query<{ accession_number: string }>(`select accession_number from public.book_copies where accession_number !~ '^ACC' order by accession_sort`);
    expect(rows.map((row) => row.accession_number)).toEqual(['9', '10']);
    expect(await count(`public.book_copies where accession_number ~ '^ACC-[0-9]{5}$'`)).toBe(2);
  });

  it('finds titles by accession, call number and publisher; visitors cannot search by accession but search still works', async () => {
    await register([accounting]);
    const patron = await createUser(db, { email: 'p.123456@alabang.sti.edu.ph', fullName: 'P', status: 'ACTIVE' });
    await db.exec(`insert into public.books (title, author, section, is_active) values ('S1', 'A', 'Reference', true), ('S2', 'A', 'Reference', true), ('S3', 'A', ' ', true), ('S4', 'A', 'Hidden', false)`);
    for (const role of ['anon', 'authenticated'] as const) {
      const sections = await withRole(db, role, role === 'authenticated' ? patron.id : null, async (tx) => (await tx.query<{ section: string }>('select * from public.book_sections()')).rows.map(({ section }) => section));
      expect(sections.filter((name) => name === 'Reference')).toHaveLength(1);
      expect(sections).not.toContain('Hidden');
      expect(sections.every((name) => name.trim())).toBe(true);
    }
    const found = (role: DbRole, q: string) => withRole(db, role, role === 'authenticated' ? patron.id : null, async (tx) => (await tx.query('select id from public.search_book_ids($1)', [q])).rows.length);
    for (const q of ['4622A', 'mock press', "621.382'2", 'accounting']) expect(await found('authenticated', q)).toBe(1);
    expect(await found('authenticated', '46')).toBe(0);
    expect(await found('anon', '4622')).toBe(0);
    expect(await found('anon', 'mock press')).toBe(1);
  });

  it('does not let visitors or patrons save register rows', async () => {
    await expect(register([accounting], 'anon')).rejects.toThrow('permission denied');
    await expect(register([accounting], 'authenticated')).rejects.toThrow('permission denied');
  });

  it('can run twice, and its rollback restores the earlier schema', async () => {
    await db.exec(UNDO_ATOMIC_AUDIT_SQL);
    await db.exec(HOLDINGS_SQL);
    await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261202_undo_library_holdings.sql'), 'utf8'));
    expect(await count(`information_schema.columns where table_schema = 'public' and column_name in ('edition', 'accession_sort')`)).toBe(0);
    await register([{ book: { title: 'Old way', author: 'A' }, acquisitions: [null] }]);
    expect(await count('public.books')).toBe(1);
  });

  it('opens the audit records through the id indexes instead of reading every copy', async () => {
    await db.exec(`insert into public.audit_logs (entity_type, entity_id, action) select 'book_copy', gen_random_uuid(), 'x' from generate_series(1, 500);
      insert into public.books (title, author) select 'T' || i, 'A' from generate_series(1, 3000) i;
      insert into public.book_copies (book_id) select id from public.books; analyze;`);
    const { rows } = await db.query<Record<string, string>>('explain select * from public.audit_log_records order by created_at desc limit 25');
    expect(rows.map((row) => row['QUERY PLAN']).join('\n')).toContain('book_copies_id_text_idx');
  });
});

describe('New copies of a title with a reservation queue', () => {
  let db: PGlite;
  let waiting: { id: string }[];
  let bookId: string;
  const statuses = async (ids: string[]) =>
    (await db.query<{ status: string }>('select status from public.book_copies where id = any($1::uuid[]) order by accession_sort, id', [ids])).rows.map(({ status }) => status);
  const queue = async () => (await db.query<{ user_id: string; status: string; copy_id: string | null; queue_position: number }>(
    'select user_id, status::text, copy_id, queue_position from public.reservations where book_id = $1 order by created_at', [bookId])).rows;
  const addCopies = async (count: number) => (await withRole(db, 'service_role', null, (tx) =>
    tx.query<{ id: string }>('select id from public.create_book_copy_batch($1::jsonb)', [JSON.stringify(Array.from({ length: count }, () => ({ book_id: bookId })))]))).rows.map(({ id }) => id);

  beforeEach(async () => {
    db = await bootLuminaDb();
    waiting = [];
    ({ bookId } = await createBookWithCopies(db, { title: 'Waited For', copyStatuses: ['BORROWED'] }));
    for (const [index, email] of ['first@alabang.sti.edu.ph', 'second@alabang.sti.edu.ph'].entries()) {
      const user = await createUser(db, { email, fullName: email, role: 'patron', status: 'ACTIVE', cardStatus: 'ACTIVE' });
      waiting.push(user);
      await db.query(`insert into public.reservations (user_id, book_id, queue_position, status, created_at) values ($1, $2, $3, 'ACTIVE', now() - make_interval(hours => $4))`, [user.id, bookId, index + 1, 2 - index]);
    }
  }, 60_000);
  afterEach(async () => { await db.close(); });

  it('holds one new copy for the first person waiting and tells them', async () => {
    const [copy] = await addCopies(1);
    expect(await statuses([copy])).toEqual(['RESERVED']);
    expect(await queue()).toEqual([
      expect.objectContaining({ user_id: waiting[0].id, status: 'READY', copy_id: copy }),
      expect.objectContaining({ user_id: waiting[1].id, status: 'ACTIVE', copy_id: null, queue_position: 1 }),
    ]);
    const notes = (await db.query<{ user_id: string }>("select user_id from public.notifications where title = 'Reservation Ready for Pickup'")).rows;
    expect(notes).toEqual([{ user_id: waiting[0].id }]);
    expect((await db.query('select total_copies, available_copies from public.books where id = $1', [bookId])).rows).toEqual([{ total_copies: 2, available_copies: 0 }]);
  });

  it('serves everyone waiting and leaves the rest of the copies available', async () => {
    const copies = await addCopies(3);
    expect(await statuses(copies)).toEqual(['RESERVED', 'RESERVED', 'AVAILABLE']);
    expect((await queue()).map(({ status }) => status)).toEqual(['READY', 'READY']);
    expect((await db.query('select available_copies from public.books where id = $1', [bookId])).rows).toEqual([{ available_copies: 1 }]);
  });

  it('applies to a spreadsheet import, with its acquisition details', async () => {
    await withRole(db, 'service_role', null, (tx) => tx.query('select public.apply_catalog_spreadsheet($1::jsonb, $2::jsonb)',
      ['[]', JSON.stringify([{ book_id: bookId, acquisition: { method: 'DONATED', acquiredOn: '2026-01-05', purchasePrice: null } }])]));
    expect((await queue())[0].status).toBe('READY');
    expect((await db.query("select count(*)::int as n from public.book_copy_lifecycle where acquisition_method = 'DONATED'")).rows).toEqual([{ n: 1 }]);
  });

  it('applies to several copies inserted in one statement', async () => {
    const { rows } = await db.query<{ id: string }>(`insert into public.book_copies (book_id, status) select $1, 'AVAILABLE' from generate_series(1, 2) returning id`, [bookId]);
    expect(await statuses(rows.map(({ id }) => id))).toEqual(['RESERVED', 'RESERVED']);
  });

  it('leaves copies alone when nobody waits, or when the copy is not for borrowing', async () => {
    const { bookId: other, copies } = await createBookWithCopies(db, { title: 'Nobody Waits', copyStatuses: ['AVAILABLE'] });
    expect(await statuses([copies[0].id])).toEqual(['AVAILABLE']);
    expect((await db.query('select available_copies from public.books where id = $1', [other])).rows).toEqual([{ available_copies: 1 }]);
    const { rows } = await db.query<{ status: string }>(`insert into public.book_copies (book_id, status) values ($1, 'MAINTENANCE') returning status`, [bookId]);
    expect(rows).toEqual([{ status: 'MAINTENANCE' }]);
    expect((await queue()).map(({ status }) => status)).toEqual(['ACTIVE', 'ACTIVE']);
  });

  it('cannot be called directly, and the rollback removes it', async () => {
    const { rows } = await db.query<{ allowed: boolean }>(`select has_function_privilege('authenticated', 'public.offer_new_copy_to_queue()', 'execute') as allowed`);
    expect(rows).toEqual([{ allowed: false }]);
    await db.exec(UNDO_NEW_COPY_QUEUE_SQL);
    expect(await statuses(await addCopies(1))).toEqual(['AVAILABLE']);
    await db.exec(NEW_COPY_QUEUE_SQL);
    expect(await statuses(await addCopies(1))).toEqual(['RESERVED']);
  });
});
