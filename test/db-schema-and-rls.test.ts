// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { DEFAULT_POLICIES, isValidPolicyValue } from '@/lib/actions/policy-constants';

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
  CREATE SCHEMA IF NOT EXISTS realtime;
  CREATE TABLE IF NOT EXISTS realtime.messages (id bigserial PRIMARY KEY, topic text NOT NULL, extension text NOT NULL, payload jsonb, event text, private boolean DEFAULT true, inserted_at timestamptz DEFAULT now());
  ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
  CREATE OR REPLACE FUNCTION realtime.send(payload jsonb, event text, topic text, private boolean DEFAULT true) RETURNS void LANGUAGE sql AS $$ INSERT INTO realtime.messages (topic, extension, payload, event, private) VALUES ($3, 'broadcast', $1, $2, $4) $$;
  CREATE OR REPLACE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('realtime.topic', true), '') $$;
  GRANT USAGE ON SCHEMA realtime TO anon, authenticated, service_role;
  GRANT SELECT ON realtime.messages TO authenticated, service_role;

  GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
  GRANT ALL ON TABLE storage.objects TO anon, authenticated, service_role;
  GRANT ALL ON TABLE storage.buckets TO anon, authenticated, service_role;
`;

type DbRole = 'anon' | 'authenticated' | 'service_role';

async function bootLuminaDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pg_trgm, uuid_ossp } });
  await db.exec(SUPABASE_PRELUDE);
  await db.exec(SCHEMA_SQL);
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

async function expectRoleFailure(
  db: PGlite,
  role: DbRole,
  userId: string | null,
  sql: string,
  params: unknown[] = []
): Promise<string> {
  let errorMessage = '';
  try {
    await withRole(db, role, userId, async (tx) => {
      await tx.query(sql, params);
    });
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err);
  }
  expect(errorMessage).not.toBe('');
  return errorMessage;
}

async function insertAuthUser(
  db: PGlite,
  opts: { id?: string; email: string; fullName?: string; avatarUrl?: string }
): Promise<string> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO auth.users (id, email, raw_user_meta_data)
     VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3::jsonb)
     RETURNING id`,
    [
      opts.id ?? null,
      opts.email,
      JSON.stringify({
        full_name: opts.fullName ?? null,
        avatar_url: opts.avatarUrl ?? null,
      }),
    ]
  );
  return res.rows[0].id;
}

describe('DB Schema, Constraints, Seeds & Triggers', () => {
  let db: PGlite;

  beforeEach(async () => {
    db = await bootLuminaDb();
  });

  afterAll(async () => {
    if (db) await db.close();
  });

  it('creates all 18 public tables, audit_log_records view, FK indexes, and required columns on borrowing_records', async () => {
    const tablesRes = await db.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
    );
    const tables = tablesRes.rows.map((r) => r.tablename);
    expect(tables).toEqual([
      'attendance',
      'audit_logs',
      'book_copies',
      'book_copy_lifecycle',
      'books',
      'borrow_idempotency',
      'borrowing_records',
      'catalog_import_items',
      'catalog_import_jobs',
      'categories',
      'library_cards',
      'notifications',
      'profiles',
      'reservations',
      'return_idempotency',
      'system_settings',
      'ui_preferences',
    ]);

    const viewRes = await db.query<{ viewname: string }>(
      `SELECT viewname FROM pg_views WHERE schemaname = 'public' AND viewname = 'audit_log_records'`
    );
    expect(viewRes.rows.map((r) => r.viewname)).toEqual(['audit_log_records']);

    const idxRes = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = 'public'
         AND indexname IN ('catalog_import_items_book_id_idx', 'catalog_import_jobs_created_by_idx')
       ORDER BY indexname`
    );
    expect(idxRes.rows.map((r) => r.indexname)).toEqual([
      'catalog_import_items_book_id_idx',
      'catalog_import_jobs_created_by_idx',
    ]);

    const colRes = await db.query<{ column_name: string; data_type: string; numeric_precision: number | null; numeric_scale: number | null }>(
      `SELECT column_name, data_type, numeric_precision, numeric_scale
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'borrowing_records'
       ORDER BY ordinal_position`
    );
    const cols = new Map(colRes.rows.map((r) => [r.column_name, r]));
    expect(cols.get('fine_amount')).toMatchObject({
      data_type: 'numeric',
      numeric_precision: 10,
      numeric_scale: 2,
    });
    expect(cols.get('fine_settled_at')?.data_type).toBe('timestamp with time zone');
    expect(cols.get('fine_resolution')?.data_type).toBe('text');
    expect(cols.get('fine_remarks')?.data_type).toBe('text');
    expect(cols.get('fine_settled_by')?.data_type).toBe('uuid');
    expect(cols.has('reminder_sent')).toBe(true);
    expect(cols.has('overdue_notified')).toBe(true);
    expect(cols.has('processed_by')).toBe(true);
    expect(cols.has('returned_by')).toBe(true);
  });

  it('defines exact custom enum types and values', async () => {
    const enumRes = await db.query<{ typname: string; labels: string[] }>(
      `SELECT t.typname, array_agg(e.enumlabel ORDER BY e.enumsortorder) AS labels
       FROM pg_type t
       JOIN pg_enum e ON e.enumtypid = t.oid
       JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public'
       GROUP BY t.typname
       ORDER BY t.typname`
    );
    const enums = new Map(enumRes.rows.map((r) => [r.typname, r.labels]));
    expect(enums.get('user_role')).toEqual(['super_admin', 'librarian', 'patron', 'library_staff']);
    expect(enums.get('BorrowStatus')).toEqual(['ACTIVE', 'RETURNED', 'OVERDUE', 'LOST']);
    expect(enums.get('ReservationStatus')).toEqual(['ACTIVE', 'READY', 'FULFILLED', 'CANCELLED', 'EXPIRED']);
  });

  it('seeds default system_settings rows and validates them with isValidPolicyValue', async () => {
    const res = await db.query<{ key: string; value: string; data_type: string }>(
      `SELECT key, value, data_type FROM public.system_settings ORDER BY key`
    );
    const settings = new Map(res.rows.map((r) => [r.key, r]));

    expect(settings.get('max_borrow_limit')).toMatchObject({ value: '2', data_type: 'number' });
    expect(settings.get('borrow_period_days')).toMatchObject({ value: '5', data_type: 'number' });
    expect(settings.get('nonfiction_borrow_period_days')).toMatchObject({ value: '3', data_type: 'number' });
    expect(DEFAULT_POLICIES.nonfiction_borrow_period_days.value).toBe(settings.get('nonfiction_borrow_period_days')!.value);
    expect(settings.get('hold_expiry_days')).toMatchObject({ value: '3', data_type: 'number' });
    // Every number setting on System Configuration has a row on a fresh install, matching the form default.
    expect(settings.get('max_reservations_per_student')).toMatchObject({ value: DEFAULT_POLICIES.max_reservations_per_student.value, data_type: 'number' });
    expect(settings.get('due_soon_reminder_days')).toMatchObject({ value: DEFAULT_POLICIES.due_soon_reminder_days.value, data_type: 'number' });
    // The form defaults match the seed: 5-day borrows, 2 books at a time.
    expect(DEFAULT_POLICIES.borrow_period_days.value).toBe(settings.get('borrow_period_days')!.value);
    expect(DEFAULT_POLICIES.max_borrow_limit.value).toBe(settings.get('max_borrow_limit')!.value);
    expect(DEFAULT_POLICIES.borrow_period_days.example).toBe('Example: borrowed Monday, due Saturday.');
    expect(DEFAULT_POLICIES.max_borrow_limit.example).toBe('Example: 2 books.');
    expect(DEFAULT_POLICIES.hold_expiry_days.value).toBe('3');
    expect(DEFAULT_POLICIES.hold_expiry_days.example).toBe('Example: 3 days.');
    expect(DEFAULT_POLICIES.hold_expiry_days.validation).toMatchObject({ min: 3, max: 3 });
    expect(DEFAULT_POLICIES.max_reservations_per_student.value).toBe('2');
    expect(DEFAULT_POLICIES.max_reservations_per_student.example).toBe('Example: 2 books.');
    expect(DEFAULT_POLICIES.max_reservations_per_student.validation).toMatchObject({ min: 2, max: 2 });
    expect(settings.get('max_reservations_per_student')).toMatchObject({ value: '2', data_type: 'number' });
    expect(JSON.parse(DEFAULT_POLICIES.student_faq_list.value)[1].answer).toMatch(/circulation desk|librarian/i);
    expect(JSON.parse(DEFAULT_POLICIES.student_faq_list.value)[1].answer).not.toMatch(/report action/i);
    expect(settings.get('overdue_fine_per_day')).toMatchObject({ value: '5', data_type: 'number' });
    expect(settings.get('library_closing_time')).toMatchObject({ value: '17:00', data_type: 'string' });

    for (const row of res.rows) {
      expect(isValidPolicyValue(row.key, row.value)).toBe(true);
    }

    // Also verify all DEFAULT_POLICIES keys validate cleanly and invalid bounds are rejected
    for (const [key, cfg] of Object.entries(DEFAULT_POLICIES)) {
      expect(isValidPolicyValue(key, cfg.value)).toBe(true);
    }
    expect(isValidPolicyValue('borrow_period_days', '1.5')).toBe(false);
    expect(isValidPolicyValue('borrow_period_days', '0')).toBe(false);
    expect(isValidPolicyValue('borrow_period_days', '6')).toBe(false);
    expect(isValidPolicyValue('max_borrow_limit', '6')).toBe(false);
    expect(isValidPolicyValue('max_borrow_limit', '2')).toBe(true);
    expect(isValidPolicyValue('max_borrow_limit', '1')).toBe(false);
    expect(isValidPolicyValue('max_borrow_limit', '3')).toBe(false);
    expect(DEFAULT_POLICIES.max_borrow_limit.validation).toMatchObject({ min: 2, max: 2 });
    expect(isValidPolicyValue('overdue_fine_per_day', '5')).toBe(true);
    expect(isValidPolicyValue('overdue_fine_per_day', '4')).toBe(false);
    expect(isValidPolicyValue('overdue_fine_per_day', '6')).toBe(false);
    expect(isValidPolicyValue('hold_expiry_days', '3')).toBe(true);
    expect(isValidPolicyValue('hold_expiry_days', '2')).toBe(false);
    expect(isValidPolicyValue('hold_expiry_days', '4')).toBe(false);
    expect(isValidPolicyValue('max_reservations_per_student', '2')).toBe(true);
    expect(isValidPolicyValue('max_reservations_per_student', '1')).toBe(false);
    expect(isValidPolicyValue('max_reservations_per_student', '3')).toBe(false);
    expect(isValidPolicyValue('library_closing_time', '00:00')).toBe(true);
    expect(isValidPolicyValue('library_closing_time', '23:59')).toBe(true);
    expect(isValidPolicyValue('library_closing_time', '24:00')).toBe(false);
    expect(isValidPolicyValue('library_closing_time', '17:60')).toBe(false);
    expect(isValidPolicyValue('library_closing_time', '5:00')).toBe(false);
    expect(isValidPolicyValue('library_closing_time', '5 PM')).toBe(false);
  });

  it('applies 20261210160000_fixed_hold_limits.sql to set hold_expiry_days=3 and max_reservations_per_student=2', async () => {
    await db.query(`UPDATE public.system_settings SET value = '7' WHERE key = 'hold_expiry_days'`);
    await db.query(`UPDATE public.system_settings SET value = '3' WHERE key = 'max_reservations_per_student'`);

    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261210160000_fixed_hold_limits.sql'),
      'utf8'
    );
    await db.exec(migrationSql);

    const after = await db.query<{ key: string; value: string }>(
      `SELECT key, value FROM public.system_settings WHERE key IN ('hold_expiry_days', 'max_reservations_per_student') ORDER BY key`
    );
    expect(after.rows).toEqual([
      { key: 'hold_expiry_days', value: '3' },
      { key: 'max_reservations_per_student', value: '2' },
    ]);
  });

  it('enforces table check constraints, unique indexes, and foreign key restrictions', async () => {
    // Books constraints & generated search_vector
    await expect(
      db.query(`INSERT INTO public.books (title, author, total_copies) VALUES ('Bad', 'A', -1)`)
    ).rejects.toThrow();
    await expect(
      db.query(`INSERT INTO public.books (title, author, total_copies, available_copies) VALUES ('Bad', 'A', 1, 2)`)
    ).rejects.toThrow();
    await expect(
      db.query(`INSERT INTO public.books (title, author, published_year) VALUES ('Old', 'A', -3001)`)
    ).rejects.toThrow();
    await expect(
      db.query(`INSERT INTO public.books (title, author, published_year) VALUES ('Future', 'A', 2101)`)
    ).rejects.toThrow();

    const bookRes = await db.query<{ id: string; has_vec: boolean }>(
      `INSERT INTO public.books (title, author, isbn, published_year)
       VALUES ('Clean Code', 'Robert Martin', '9780132350884', 2008)
       RETURNING id, (search_vector @@ to_tsquery('english', 'clean & code')) AS has_vec`
    );
    expect(bookRes.rows[0].has_vec).toBe(true);
    const bookId = bookRes.rows[0].id;

    // Book copies default QR & accession sequences and status check
    const copy1 = await db.query<{ id: string; qr_string: string; accession_number: string }>(
      `INSERT INTO public.book_copies (book_id) VALUES ($1) RETURNING id, qr_string, accession_number`,
      [bookId]
    );
    const copy2 = await db.query<{ id: string; qr_string: string; accession_number: string }>(
      `INSERT INTO public.book_copies (book_id) VALUES ($1) RETURNING id, qr_string, accession_number`,
      [bookId]
    );
    expect(copy1.rows[0].qr_string).toBe('QR-10000');
    expect(copy1.rows[0].accession_number).toBe('ACC-00001');
    expect(copy2.rows[0].qr_string).toBe('QR-10001');
    expect(copy2.rows[0].accession_number).toBe('ACC-00002');
    await expect(
      db.query(`INSERT INTO public.book_copies (book_id, status) VALUES ($1, 'ARCHIVED')`, [bookId])
    ).rejects.toThrow();

    // Users & one_super_admin_idx singleton
    const adminId = await insertAuthUser(db, { email: 'admin@alabang.sti.edu.ph', fullName: 'Admin' });
    const studentId = await insertAuthUser(db, { email: 'juan.123456@alabang.sti.edu.ph', fullName: 'Juan' });
    await expect(
      db.query(`UPDATE public.profiles SET role = 'super_admin' WHERE id = $1`, [studentId])
    ).rejects.toThrow();

    // Borrowing records date checks & ON DELETE RESTRICT
    await expect(
      db.query(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date)
         VALUES ($1, $2, NOW(), NOW() - interval '1 day')`,
        [studentId, copy1.rows[0].id]
      )
    ).rejects.toThrow();

    await db.query(
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, borrowed_at, due_date)
       VALUES ($1, $2, NOW(), NOW() + interval '7 days')`,
      [studentId, copy1.rows[0].id]
    );
    await expect(db.query(`DELETE FROM public.profiles WHERE id = $1`, [studentId])).rejects.toThrow();
    await expect(db.query(`DELETE FROM public.book_copies WHERE id = $1`, [copy1.rows[0].id])).rejects.toThrow();

    // Reservations constraints
    await expect(
      db.query(
        `INSERT INTO public.reservations (user_id, book_id, queue_position) VALUES ($1, $2, 0)`,
        [studentId, bookId]
      )
    ).rejects.toThrow();

    // Attendance open session uniqueness & checkout >= checkin
    await db.query(`INSERT INTO public.attendance (user_id) VALUES ($1)`, [adminId]);
    await expect(
      db.query(`INSERT INTO public.attendance (user_id) VALUES ($1)`, [adminId])
    ).rejects.toThrow();
    await expect(
      db.query(
        `UPDATE public.attendance SET check_out_at = check_in_at - interval '1 minute' WHERE user_id = $1`,
        [adminId]
      )
    ).rejects.toThrow();
    await db.query(`UPDATE public.attendance SET check_out_at = check_in_at + interval '1 hour' WHERE user_id = $1`, [adminId]);
    // Second check-in allowed once first is closed
    await expect(
      db.query(`INSERT INTO public.attendance (user_id) VALUES ($1)`, [adminId])
    ).resolves.toBeDefined();

    // Notifications & system_settings checks
    await expect(
      db.query(
        `INSERT INTO public.notifications (user_id, title, content, priority) VALUES ($1, 'T', 'C', 'urgent')`,
        [studentId]
      )
    ).rejects.toThrow();
    await expect(
      db.query(`INSERT INTO public.system_settings (key, value, data_type) VALUES ('k1', 'v', 'float')`)
    ).rejects.toThrow();
  });

  it('handle_new_user and auto_set_student_id handle first super_admin, subsequent students, STI IDs, and non-STI rejection', async () => {
    // 1. Non-STI account rejected by default
    await expect(
      insertAuthUser(db, { email: 'outsider@gmail.com', fullName: 'Outsider' })
    ).rejects.toThrow(/Sign-up is limited to @alabang\.sti\.edu\.ph accounts/);

    // 2. First STI user becomes ACTIVE super_admin + ACTIVE library card + FAC- id
    const firstId = await insertAuthUser(db, {
      email: 'head.librarian@alabang.sti.edu.ph',
      fullName: 'Head Librarian',
    });
    const firstProfile = await db.query<{
      role: string;
      status: string;
      student_id: string | null;
      full_name: string;
    }>(`SELECT role::text, status, student_id, full_name FROM public.profiles WHERE id = $1`, [firstId]);
    expect(firstProfile.rows[0]).toEqual({
      role: 'super_admin',
      status: 'ACTIVE',
      student_id: 'FAC-HEAD.LIBRARIAN',
      full_name: 'Head Librarian',
    });
    const firstCard = await db.query<{ card_number: string; status: string }>(
      `SELECT card_number, status FROM public.library_cards WHERE user_id = $1`,
      [firstId]
    );
    expect(firstCard.rows[0].status).toBe('ACTIVE');
    expect(firstCard.rows[0].card_number).toMatch(/^LIB-\d{4}-[A-F0-9]{8}$/);

    // 3. Subsequent STI student with 6+ digits gets PENDING student + STU-XXXXXX + PENDING card
    const secondId = await insertAuthUser(db, {
      email: 'santos.202401@alabang.sti.edu.ph',
      fullName: 'Maria Santos',
    });
    const secondProfile = await db.query<{ role: string; status: string; student_id: string | null }>(
      `SELECT role::text, status, student_id FROM public.profiles WHERE id = $1`,
      [secondId]
    );
    expect(secondProfile.rows[0]).toEqual({
      role: 'patron',
      status: 'PENDING',
      student_id: 'STU-202401',
    });
    const secondCard = await db.query<{ card_number: string; status: string }>(
      `SELECT card_number, status FROM public.library_cards WHERE user_id = $1`,
      [secondId]
    );
    expect(secondCard.rows[0].status).toBe('PENDING');
    expect(secondCard.rows[0].card_number).not.toBe(firstCard.rows[0].card_number);

    // 4. Non-STI @lumina.test accounts are rejected now that demo_accounts is removed
    await expect(
      insertAuthUser(db, {
        email: 'demo.patron@lumina.test',
        fullName: 'Demo Patron',
      })
    ).rejects.toThrow(/Sign-up is limited to @alabang\.sti\.edu\.ph accounts/);

    // 5. Sign-up + profile library card trigger provisions a library_cards row for every role (firstId covers super_admin), and patron_type rejects invalid values
    const adminCard = await db.query<{ card_number: string }>(
      `SELECT card_number FROM public.library_cards WHERE user_id = $1`,
      [firstId]
    );
    expect(adminCard.rows).toHaveLength(1);
    for (const [idx, roleName] of (['librarian', 'library_staff', 'patron'] as const).entries()) {
      const email = `wp4card${idx + 1}.2026${idx}@alabang.sti.edu.ph`;
      const uid = await insertAuthUser(db, { email, fullName: `Role ${roleName}` });
      await db.query(`UPDATE public.profiles SET role = $1::public.user_role, status = 'ACTIVE' WHERE id = $2`, [roleName, uid]);
      const cardRes = await db.query<{ card_number: string }>(
        `SELECT card_number FROM public.library_cards WHERE user_id = $1`,
        [uid]
      );
      expect(cardRes.rows).toHaveLength(1);
      expect(cardRes.rows[0].card_number).toMatch(/^LIB-\d{4}-[A-F0-9]{8}$/);
    }

    await expect(
      db.query(`UPDATE public.profiles SET patron_type = 'guest' WHERE id = $1`, [secondId])
    ).rejects.toThrow();
  });

  it('fn_sync_book_counts updates total_copies and available_copies on insert, status update, book move, and delete', async () => {
    const b1 = (
      await db.query<{ id: string }>(
        `INSERT INTO public.books (title, author) VALUES ('Book One', 'Author A') RETURNING id`
      )
    ).rows[0].id;
    const b2 = (
      await db.query<{ id: string }>(
        `INSERT INTO public.books (title, author) VALUES ('Book Two', 'Author B') RETURNING id`
      )
    ).rows[0].id;

    const getCounts = async (bookId: string) =>
      (
        await db.query<{ total_copies: number; available_copies: number }>(
          `SELECT total_copies, available_copies FROM public.books WHERE id = $1`,
          [bookId]
        )
      ).rows[0];

    expect(await getCounts(b1)).toEqual({ total_copies: 0, available_copies: 0 });

    const c1 = (
      await db.query<{ id: string }>(
        `INSERT INTO public.book_copies (book_id, status) VALUES ($1, 'AVAILABLE') RETURNING id`,
        [b1]
      )
    ).rows[0].id;
    expect(await getCounts(b1)).toEqual({ total_copies: 1, available_copies: 1 });

    const c2 = (
      await db.query<{ id: string }>(
        `INSERT INTO public.book_copies (book_id, status) VALUES ($1, 'MAINTENANCE') RETURNING id`,
        [b1]
      )
    ).rows[0].id;
    expect(await getCounts(b1)).toEqual({ total_copies: 2, available_copies: 1 });

    // AVAILABLE -> BORROWED -> LOST -> RESERVED -> AVAILABLE
    await db.query(`UPDATE public.book_copies SET status = 'BORROWED' WHERE id = $1`, [c1]);
    expect(await getCounts(b1)).toEqual({ total_copies: 2, available_copies: 0 });

    await db.query(`UPDATE public.book_copies SET status = 'LOST' WHERE id = $1`, [c1]);
    expect(await getCounts(b1)).toEqual({ total_copies: 2, available_copies: 0 });

    await db.query(`UPDATE public.book_copies SET status = 'RESERVED' WHERE id = $1`, [c1]);
    expect(await getCounts(b1)).toEqual({ total_copies: 2, available_copies: 0 });

    await db.query(`UPDATE public.book_copies SET status = 'AVAILABLE' WHERE id = $1`, [c1]);
    expect(await getCounts(b1)).toEqual({ total_copies: 2, available_copies: 1 });

    // Move c1 to b2
    await db.query(`UPDATE public.book_copies SET book_id = $1 WHERE id = $2`, [b2, c1]);
    expect(await getCounts(b1)).toEqual({ total_copies: 1, available_copies: 0 });
    expect(await getCounts(b2)).toEqual({ total_copies: 1, available_copies: 1 });

    // Delete AVAILABLE copy c1 from b2 and MAINTENANCE copy c2 from b1
    await db.query(`DELETE FROM public.book_copies WHERE id = $1`, [c1]);
    expect(await getCounts(b2)).toEqual({ total_copies: 0, available_copies: 0 });

    await db.query(`DELETE FROM public.book_copies WHERE id = $1`, [c2]);
    expect(await getCounts(b1)).toEqual({ total_copies: 0, available_copies: 0 });
  });
});

describe('auto_set_student_id: school IDs from sign-up emails', () => {
  let db: PGlite;

  beforeEach(async () => {
    db = await bootLuminaDb();
    // The first sign-up becomes super_admin; create it so the users below are ordinary sign-ups.
    await insertAuthUser(db, { email: 'first.admin@alabang.sti.edu.ph', fullName: 'First Admin' });
  });

  afterAll(async () => {
    if (db) await db.close();
  });

  async function idOf(id: string): Promise<string | null> {
    const res = await db.query<{ student_id: string | null }>(`SELECT student_id FROM public.profiles WHERE id = $1`, [id]);
    return res.rows[0].student_id;
  }

  it('gives students STU-<number> and staff FAC-<LOCALPART> in uppercase', async () => {
    const student = await insertAuthUser(db, { email: 'neri.376375@alabang.sti.edu.ph', fullName: 'Neri' });
    const staff = await insertAuthUser(db, { email: 'ronjo.lauron@alabang.sti.edu.ph', fullName: 'Ronjo Lauron' });
    expect(await idOf(student)).toBe('STU-376375');
    expect(await idOf(staff)).toBe('FAC-RONJO.LAURON');
  });

  it('lets two staff with same-length names both sign up with different IDs', async () => {
    const a = await insertAuthUser(db, { email: 'ana.cruz@alabang.sti.edu.ph', fullName: 'Ana Cruz' });
    const b = await insertAuthUser(db, { email: 'ben.dela@alabang.sti.edu.ph', fullName: 'Ben Dela' });
    expect(await idOf(a)).toBe('FAC-ANA.CRUZ');
    expect(await idOf(b)).toBe('FAC-BEN.DELA');
  });

  it('handles an uppercase email the same way', async () => {
    const id = await insertAuthUser(db, { email: 'Maria.Reyes@ALABANG.STI.EDU.PH', fullName: 'Maria Reyes' });
    expect(await idOf(id)).toBe('FAC-MARIA.REYES');
  });

  it('leaves the ID empty instead of failing sign-up when two emails clean to the same ID', async () => {
    const first = await insertAuthUser(db, { email: 'a+b@alabang.sti.edu.ph', fullName: 'Plus' });
    const second = await insertAuthUser(db, { email: 'a_b@alabang.sti.edu.ph', fullName: 'Underscore' });
    expect(await idOf(first)).toBe('FAC-A_B');
    expect(await idOf(second)).toBeNull();
    const card = await db.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.library_cards WHERE user_id = $1`, [second]);
    expect(card.rows[0].cnt).toBe(1);
  });

  it('gives no ID to emails outside alabang.sti.edu.ph and keeps an ID that is already set', async () => {
    await db.query('ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created');
    const other = await db.query<{ id: string }>(`INSERT INTO auth.users (email) VALUES ('juan.123456@makati.sti.edu.ph') RETURNING id`);
    const preset = await db.query<{ id: string }>(`INSERT INTO auth.users (email) VALUES ('pedro.654321@alabang.sti.edu.ph') RETURNING id`);
    await db.query('ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created');
    await db.query(`INSERT INTO public.profiles (id, email) VALUES ($1, 'juan.123456@makati.sti.edu.ph')`, [other.rows[0].id]);
    await db.query(`INSERT INTO public.profiles (id, email, student_id) VALUES ($1, 'pedro.654321@alabang.sti.edu.ph', 'STU-000001')`, [preset.rows[0].id]);
    expect(await idOf(other.rows[0].id)).toBeNull();
    expect(await idOf(preset.rows[0].id)).toBe('STU-000001');
  });
});

describe('Helper Functions, Privilege Revocations & Row-Level Security (RLS)', () => {
  let db: PGlite;
  let superAdminId: string;
  let librarianId: string;
  let saId: string;
  let student1Id: string;
  let student2Id: string;
  let pendingLibrarianId: string;
  let activeCategoryId: string;
  let activeBookId: string;
  let inactiveBookId: string;
  let copyAvailableId: string;
  let student1BorrowId: string;
  let student2BorrowId: string;
  let student1ResId: string;
  let student2ResId: string;
  let student1NotifId: string;
  let student2NotifId: string;

  beforeAll(async () => {
    db = await bootLuminaDb();

    superAdminId = await insertAuthUser(db, { email: 'sa.admin@alabang.sti.edu.ph', fullName: 'Super Admin' });
    librarianId = await insertAuthUser(db, { email: 'lib.staff@alabang.sti.edu.ph', fullName: 'Librarian' });
    saId = await insertAuthUser(db, { email: 'assistant.100001@alabang.sti.edu.ph', fullName: 'Student Assistant' });
    student1Id = await insertAuthUser(db, { email: 's1.200001@alabang.sti.edu.ph', fullName: 'Student One' });
    student2Id = await insertAuthUser(db, { email: 's2.200002@alabang.sti.edu.ph', fullName: 'Student Two' });
    pendingLibrarianId = await insertAuthUser(db, { email: 'pending.lib@alabang.sti.edu.ph', fullName: 'Pending Lib' });

    await db.query(`UPDATE public.profiles SET role = 'librarian', status = 'ACTIVE' WHERE id = $1`, [librarianId]);
    await db.query(`UPDATE public.profiles SET role = 'library_staff', status = 'ACTIVE' WHERE id = $1`, [saId]);
    await db.query(`UPDATE public.profiles SET status = 'ACTIVE' WHERE id IN ($1, $2)`, [student1Id, student2Id]);
    await db.query(`UPDATE public.profiles SET role = 'librarian', status = 'PENDING' WHERE id = $1`, [pendingLibrarianId]);
    await db.query(`UPDATE public.library_cards SET status = 'ACTIVE' WHERE user_id IN ($1, $2, $3, $4)`, [
      librarianId,
      saId,
      student1Id,
      student2Id,
    ]);

    activeCategoryId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.categories (name, slug) VALUES ('Computer Science', 'computer-science') RETURNING id`
      )
    ).rows[0].id;

    activeBookId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.books (title, author, category_id, is_active)
         VALUES ('Active Book', 'Author One', $1, true) RETURNING id`,
        [activeCategoryId]
      )
    ).rows[0].id;

    inactiveBookId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.books (title, author, category_id, is_active)
         VALUES ('Archived Book', 'Author Two', $1, false) RETURNING id`,
        [activeCategoryId]
      )
    ).rows[0].id;

    copyAvailableId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.book_copies (book_id, status) VALUES ($1, 'AVAILABLE') RETURNING id`,
        [activeBookId]
      )
    ).rows[0].id;
    const copy2Id = (
      await db.query<{ id: string }>(
        `INSERT INTO public.book_copies (book_id, status) VALUES ($1, 'BORROWED') RETURNING id`,
        [activeBookId]
      )
    ).rows[0].id;

    student1BorrowId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status)
         VALUES ($1, $2, NOW() + interval '7 days', 'ACTIVE') RETURNING id`,
        [student1Id, copy2Id]
      )
    ).rows[0].id;
    student2BorrowId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status, returned_at)
         VALUES ($1, $2, NOW() + interval '7 days', 'RETURNED', NOW()) RETURNING id`,
        [student2Id, copyAvailableId]
      )
    ).rows[0].id;

    student1ResId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.reservations (user_id, book_id, queue_position, status)
         VALUES ($1, $2, 1, 'ACTIVE') RETURNING id`,
        [student1Id, activeBookId]
      )
    ).rows[0].id;
    student2ResId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.reservations (user_id, book_id, queue_position, status)
         VALUES ($1, $2, 2, 'ACTIVE') RETURNING id`,
        [student2Id, activeBookId]
      )
    ).rows[0].id;

    await db.query(`INSERT INTO public.attendance (user_id, notes) VALUES ($1, 'S1 checkin')`, [student1Id]);
    await db.query(`INSERT INTO public.attendance (user_id, notes) VALUES ($1, 'S2 checkin')`, [student2Id]);

    student1NotifId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.notifications (user_id, title, content) VALUES ($1, 'N1', 'Body 1') RETURNING id`,
        [student1Id]
      )
    ).rows[0].id;
    student2NotifId = (
      await db.query<{ id: string }>(
        `INSERT INTO public.notifications (user_id, title, content) VALUES ($1, 'N2', 'Body 2') RETURNING id`,
        [student2Id]
      )
    ).rows[0].id;

    await db.query(
      `INSERT INTO public.audit_logs (admin_id, entity_type, action) VALUES ($1, 'system', 'seed')`,
      [superAdminId]
    );
  });

  afterAll(async () => {
    if (db) await db.close();
  });

  it('evaluates is_staff() and is_manager() accurately across anon, student, pending staff, library_staff, librarian, and super_admin', async () => {
    await expectRoleFailure(db, 'anon', null, `SELECT public.is_staff()`);
    await expectRoleFailure(db, 'anon', null, `SELECT public.is_manager()`);

    const checkHelpers = async (userId: string) =>
      withRole(db, 'authenticated', userId, async (tx) => {
        const res = await tx.query<{ staff: boolean; mgr: boolean }>(
          `SELECT public.is_staff() AS staff, public.is_manager() AS mgr`
        );
        return res.rows[0];
      });

    expect(await checkHelpers(student1Id)).toEqual({ staff: false, mgr: false });
    expect(await checkHelpers(pendingLibrarianId)).toEqual({ staff: false, mgr: false });
    expect(await checkHelpers(saId)).toEqual({ staff: true, mgr: false });
    expect(await checkHelpers(librarianId)).toEqual({ staff: true, mgr: true });
    expect(await checkHelpers(superAdminId)).toEqual({ staff: true, mgr: true });
  });

  it('enforces sensitive RPC EXECUTE revocations and confirms demo_accounts removal', async () => {
    for (const fnCall of [
      `SELECT public.process_qr_checkout('${librarianId}', 'X', 'Y', NULL, true)`,
      `SELECT public.process_qr_return('${librarianId}', 'Y', NULL, true)`,
      `SELECT public.release_copy('${copyAvailableId}')`,
      `SELECT public.compress_reservation_queue('${activeBookId}')`,
      `SELECT public.auto_checkout_forgotten_attendance()`,
      `SELECT public.transfer_super_admin_ownership('${superAdminId}', '${librarianId}')`,
    ]) {
      await expectRoleFailure(db, 'anon', null, fnCall);
      await expectRoleFailure(db, 'authenticated', student1Id, fnCall);
    }

    await expectRoleFailure(db, 'anon', null, `SELECT public.create_reservation_atomic('${student1Id}', '${activeBookId}')`);
    await expectRoleFailure(db, 'anon', null, `SELECT * FROM public.get_borrowing_history_v2()`);
    await expectRoleFailure(db, 'anon', null, `SELECT public.annual_student_reset()`);
    await expectRoleFailure(db, 'anon', null, `SELECT public.get_analytics_summary('7d')`);

    const demoTableReg = await db.query<{ reg: string | null }>(`SELECT to_regclass('public.demo_accounts') AS reg`);
    expect(demoTableReg.rows[0].reg).toBeNull();

    // Verify trigger function ensure_profile_library_card() is not directly executable by PUBLIC, anon, authenticated, or service_role
    const cardFnPrivs = await db.query<{ anon_exec: boolean; auth_exec: boolean; pub_exec: boolean; sr_exec: boolean }>(
      `SELECT
        has_function_privilege('anon', 'public.ensure_profile_library_card()', 'EXECUTE') AS anon_exec,
        has_function_privilege('authenticated', 'public.ensure_profile_library_card()', 'EXECUTE') AS auth_exec,
        has_function_privilege('public', 'public.ensure_profile_library_card()', 'EXECUTE') AS pub_exec,
        has_function_privilege('service_role', 'public.ensure_profile_library_card()', 'EXECUTE') AS sr_exec`
    );
    expect(cardFnPrivs.rows[0]).toEqual({
      anon_exec: false,
      auth_exec: false,
      pub_exec: false,
      sr_exec: false,
    });

    // Verify book_copy_lifecycle has explicit deny-all RLS policy and blocks reads/writes even if table privileges existed
    const lifecyclePolicies = await db.query<{ policyname: string; cmd: string; qual: string; with_check: string }>(
      `SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'book_copy_lifecycle'`
    );
    expect(lifecyclePolicies.rows).toEqual([
      {
        policyname: 'Deny direct access to book copy lifecycle',
        cmd: 'ALL',
        qual: 'false',
        with_check: 'false',
      },
    ]);

    await expect(
      db.transaction(async (tx) => {
        await tx.exec(`INSERT INTO public.book_copy_lifecycle (copy_id, acquisition_method) VALUES ('${copyAvailableId}', 'DONATED')`);
        await tx.exec(`GRANT ALL ON public.book_copy_lifecycle TO anon, authenticated`);
        await tx.exec(`SET LOCAL ROLE authenticated`);
        await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [superAdminId]);
        const visible = await tx.query(`SELECT copy_id FROM public.book_copy_lifecycle`);
        expect(visible.rows).toHaveLength(0);
        await expect(
          tx.query(`INSERT INTO public.book_copy_lifecycle (copy_id, acquisition_method) VALUES ('${copyAvailableId}', 'PURCHASED')`)
        ).rejects.toThrow();
        throw new Error('rollback-lifecycle-probe');
      })
    ).rejects.toThrow('rollback-lifecycle-probe');

    // Verify covering FK index exists for borrowing_records.fine_settled_by
    const fineSettledIdx = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'borrowing_records' AND indexname = 'borrowing_records_fine_settled_by_idx'`
    );
    expect(fineSettledIdx.rows).toHaveLength(1);
  });

  it('enforces profiles RLS and fn_guard_profile_updates across all roles', async () => {
    // anon sees 0 rows
    const anonRows = await withRole(db, 'anon', null, (tx) => tx.query(`SELECT id FROM public.profiles`));
    expect(anonRows.rows).toHaveLength(0);

    // student sees only self, cannot view other student, can update own phone, cannot escalate role/status/permissions/student_id
    const s1Rows = await withRole(db, 'authenticated', student1Id, (tx) => tx.query<{ id: string }>(`SELECT id FROM public.profiles`));
    expect(s1Rows.rows.map((r) => r.id)).toEqual([student1Id]);

    await withRole(db, 'authenticated', student1Id, async (tx) => {
      await tx.query(`UPDATE public.profiles SET phone = '09171234567' WHERE id = $1`, [student1Id]);
    });
    const updatedPhone = await db.query<{ phone: string }>(`SELECT phone FROM public.profiles WHERE id = $1`, [student1Id]);
    expect(updatedPhone.rows[0].phone).toBe('09171234567');

    await expectRoleFailure(db, 'authenticated', student1Id, `UPDATE public.profiles SET role = 'librarian' WHERE id = $1`, [student1Id]);
    await expectRoleFailure(db, 'authenticated', student1Id, `UPDATE public.profiles SET status = 'SUSPENDED' WHERE id = $1`, [student1Id]);
    await expectRoleFailure(db, 'authenticated', student1Id, `UPDATE public.profiles SET student_id = 'STU-999999' WHERE id = $1`, [student1Id]);

    // student cannot update another student's row (0 rows affected)
    const s1UpdateOther = await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query(`UPDATE public.profiles SET phone = 'hack' WHERE id = $1 RETURNING id`, [student2Id])
    );
    expect(s1UpdateOther.rows).toHaveLength(0);

    // library_staff sees all profiles, cannot update others
    const saViewAll = await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT id FROM public.profiles`));
    expect(saViewAll.rows).toHaveLength(6);
    const saUpdateOther = await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`UPDATE public.profiles SET status = 'SUSPENDED' WHERE id = $1 RETURNING id`, [student1Id])
    );
    expect(saUpdateOther.rows).toHaveLength(0);

    const otherLibrarian = student2Id;
    await db.query("UPDATE public.profiles SET role = 'librarian', status = 'ACTIVE' WHERE id = $1", [otherLibrarian]);
    await expectRoleFailure(db, 'authenticated', librarianId, `UPDATE public.profiles SET full_name = 'Changed' WHERE id = $1`, [otherLibrarian]);
    await withRole(db, 'authenticated', librarianId, tx => tx.query(`UPDATE public.profiles SET full_name = 'Own name' WHERE id = $1`, [librarianId]));
    await db.query("UPDATE public.profiles SET role = 'patron' WHERE id = $1", [otherLibrarian]);
    for (const status of ['PENDING', 'INACTIVE', 'ACTIVE']) {
      const changed = await withRole(db, 'authenticated', librarianId, tx => tx.query(`UPDATE public.profiles SET status = $1 WHERE id = $2 RETURNING status`, [status, saId]));
      expect(changed.rows).toEqual([{ status }]);
    }

    // librarian can update student status/student_id, cannot change role, permissions, or edit super_admin
    await withRole(db, 'authenticated', librarianId, async (tx) => {
      await tx.query(`UPDATE public.profiles SET status = 'INACTIVE' WHERE id = $1`, [student2Id]);
      await tx.query(`UPDATE public.profiles SET status = 'ACTIVE' WHERE id = $1`, [student2Id]);
    });
    await expectRoleFailure(db, 'authenticated', librarianId, `UPDATE public.profiles SET status = 'SUSPENDED' WHERE id = $1`, [student2Id]);
    await expectRoleFailure(db, 'authenticated', librarianId, `UPDATE public.profiles SET status = 'ARCHIVED' WHERE id = $1`, [student2Id]);
    await expectRoleFailure(db, 'authenticated', librarianId, `UPDATE public.profiles SET status = 'INACTIVE' WHERE id = $1`, [librarianId]);
    await expectRoleFailure(db, 'authenticated', librarianId, `UPDATE public.profiles SET role = 'librarian' WHERE id = $1`, [student2Id]);
    await expectRoleFailure(db, 'authenticated', librarianId, `UPDATE public.profiles SET permissions = '{"x":true}'::jsonb WHERE id = $1`, [student2Id]);
    await expectRoleFailure(db, 'authenticated', librarianId, `UPDATE public.profiles SET full_name = 'No' WHERE id = $1`, [superAdminId]);

    // super_admin can change another user's role/permissions, cannot change own role/status directly
    await expectRoleFailure(db, 'authenticated', superAdminId, `UPDATE public.profiles SET role = 'librarian' WHERE id = $1`, [superAdminId]);
    await expectRoleFailure(db, 'authenticated', superAdminId, `UPDATE public.profiles SET status = 'SUSPENDED' WHERE id = $1`, [superAdminId]);
    await withRole(db, 'authenticated', superAdminId, async (tx) => {
      await tx.query(`UPDATE public.profiles SET permissions = '{"manage_circulation":true}'::jsonb WHERE id = $1`, [saId]);
    });

    // service_role sees all and bypasses trigger JWT checks
    const srvRows = await withRole(db, 'service_role', null, (tx) => tx.query(`SELECT id FROM public.profiles`));
    expect(srvRows.rows).toHaveLength(6);
  });

  it('20261223090000 stops a librarian who is not active from deleting catalog rows or changing settings, and rolls back', async () => {
    const unusedCopy = await db.query<{ id: string }>(`INSERT INTO public.book_copies (book_id, status) VALUES ($1, 'MAINTENANCE') RETURNING id`, [activeBookId]);
    const attempts: [string, unknown[]][] = [
      [`DELETE FROM public.book_copies WHERE id = $1 RETURNING id`, [unusedCopy.rows[0].id]],
      [`DELETE FROM public.books WHERE id = $1 RETURNING id`, [inactiveBookId]],
      [`UPDATE public.system_settings SET value = '99' WHERE key = $1 RETURNING key`, ['max_borrow_limit']],
      [`DELETE FROM public.system_settings WHERE key = $1 RETURNING key`, ['max_borrow_limit']],
    ];
    // Runs each statement, then undoes it, and returns how many rows it reached.
    const reach = async (userId: string, statement: string, params: unknown[]) => {
      let rows = -1;
      await withRole(db, 'authenticated', userId, async (tx) => {
        rows = (await tx.query(statement, params)).rows.length;
        await tx.rollback();
      });
      return rows;
    };
    const insertSetting = `INSERT INTO public.system_settings (key, value) VALUES ('made_up', '1')`;

    for (const [statement, params] of attempts) {
      expect(await reach(pendingLibrarianId, statement, params)).toBe(0);
      expect(await reach(librarianId, statement, params)).toBe(1);
    }
    expect(await reach(pendingLibrarianId, `DELETE FROM public.categories WHERE id = $1 RETURNING id`, [activeCategoryId])).toBe(0);
    expect(await expectRoleFailure(db, 'authenticated', pendingLibrarianId, insertSetting)).toMatch(/row-level security/);

    const undo = fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261223_undo_active_manager_writes_and_identity_guard.sql'), 'utf8');
    const migration = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261223090000_active_manager_writes_and_identity_guard.sql'), 'utf8');
    await db.exec(undo);
    expect(await reach(pendingLibrarianId, ...attempts[2])).toBe(1);
    await db.exec(migration);
    expect(await reach(pendingLibrarianId, ...attempts[2])).toBe(0);
    await db.query(`DELETE FROM public.book_copies WHERE id = $1`, [unusedCopy.rows[0].id]);
  });

  it('lets a patron change contact details but not their name, email, patron type or program after sign-up', async () => {
    const own = (change: string) => `UPDATE public.profiles SET ${change} WHERE id = $1`;
    await db.query(own("onboarding_completed = true, status = 'ACTIVE', patron_type = 'student', department = 'BSIT'"), [student1Id]);

    for (const change of ["full_name = 'Someone Else'", "email = 'other@alabang.sti.edu.ph'"]) {
      expect(await expectRoleFailure(db, 'authenticated', student1Id, own(change), [student1Id])).toMatch(/Cannot modify name or email/);
    }
    for (const change of ["patron_type = 'faculty'", "department = 'BSCS'", 'onboarding_completed = false']) {
      expect(await expectRoleFailure(db, 'authenticated', student1Id, own(change), [student1Id])).toMatch(/Cannot modify patron type or program/);
    }
    await withRole(db, 'authenticated', student1Id, (tx) => tx.query(own("phone = '09171234567', address = 'Alabang', avatar_url = NULL"), [student1Id]));

    // The sign-up form stays open while the account is PENDING, for example after the semestral reset.
    await db.query(own("status = 'PENDING'"), [student1Id]);
    await withRole(db, 'authenticated', student1Id, (tx) => tx.query(own("patron_type = 'faculty', department = NULL, onboarding_completed = true"), [student1Id]));
    // Staff can still correct any of these.
    await withRole(db, 'authenticated', librarianId, (tx) => tx.query(own("patron_type = 'student', department = 'BSIT', full_name = 'Student One', status = 'ACTIVE'"), [student1Id]));
    const saved = await db.query(`SELECT patron_type, department, full_name FROM public.profiles WHERE id = $1`, [student1Id]);
    expect(saved.rows[0]).toEqual({ patron_type: 'student', department: 'BSIT', full_name: 'Student One' });
  });

  it('enforces books, book_copies, and categories RLS across all roles', async () => {
    const bookSelectPolicies = await db.query<{ policyname: string }>(
      `SELECT policyname FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'books' AND cmd = 'SELECT'
       ORDER BY policyname`
    );
    expect(bookSelectPolicies.rows.map((r) => r.policyname)).toEqual(['Books select policy']);

    // anon, student, & pending librarian see active books only, all book_copies, all categories; cannot write
    for (const [role, uid] of [
      ['anon', null],
      ['authenticated', student1Id],
      ['authenticated', pendingLibrarianId],
    ] as const) {
      const booksRes = await withRole(db, role, uid, (tx) => tx.query<{ id: string }>(`SELECT id FROM public.books`));
      expect(booksRes.rows.map((r) => r.id)).toEqual([activeBookId]);

      // book_copies (QR strings): signed-in users only (GAP-027)
      const copiesRes = await withRole(db, role, uid, (tx) => tx.query<{ id: string }>(`SELECT id FROM public.book_copies`));
      if (role === 'anon') expect(copiesRes.rows).toHaveLength(0);
      else expect(copiesRes.rows.length).toBeGreaterThanOrEqual(2);

      const catsRes = await withRole(db, role, uid, (tx) => tx.query<{ id: string }>(`SELECT id FROM public.categories`));
      expect(catsRes.rows).toHaveLength(1);

      await expectRoleFailure(db, role, uid, `INSERT INTO public.books (title, author) VALUES ('X', 'Y')`);
      await expectRoleFailure(db, role, uid, `INSERT INTO public.book_copies (book_id) VALUES ($1)`, [activeBookId]);
      await expectRoleFailure(db, role, uid, `INSERT INTO public.categories (name, slug) VALUES ('X', 'x')`);
      const noUpdBook = await withRole(db, role, uid, (tx) =>
        tx.query(`UPDATE public.books SET title = 'Blocked' WHERE id = $1 RETURNING id`, [activeBookId])
      );
      expect(noUpdBook.rows).toHaveLength(0);
      const noUpdCat = await withRole(db, role, uid, (tx) =>
        tx.query(`UPDATE public.categories SET name = 'Blocked' WHERE id = $1 RETURNING id`, [activeCategoryId])
      );
      expect(noUpdCat.rows).toHaveLength(0);
    }

    // library_staff sees inactive books too, but CANNOT insert/update/delete books, categories, or book_copies
    const saBooks = await withRole(db, 'authenticated', saId, (tx) => tx.query<{ id: string }>(`SELECT id FROM public.books`));
    expect(saBooks.rows).toHaveLength(2);

    await expectRoleFailure(db, 'authenticated', saId, `INSERT INTO public.books (title, author) VALUES ('SA Book', 'SA')`);
    const saUpdBook = await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`UPDATE public.books SET title = 'SA Edit' WHERE id = $1 RETURNING id`, [activeBookId])
    );
    expect(saUpdBook.rows).toHaveLength(0);
    const saDelBook = await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`DELETE FROM public.books WHERE id = $1 RETURNING id`, [activeBookId])
    );
    expect(saDelBook.rows).toHaveLength(0);

    await expectRoleFailure(db, 'authenticated', saId, `INSERT INTO public.categories (name, slug) VALUES ('SA Cat', 'sa-cat')`);
    const saUpdCat = await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`UPDATE public.categories SET name = 'SA Cat Edit' WHERE id = $1 RETURNING id`, [activeCategoryId])
    );
    expect(saUpdCat.rows).toHaveLength(0);
    const saDelCat = await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`DELETE FROM public.categories WHERE id = $1 RETURNING id`, [activeCategoryId])
    );
    expect(saDelCat.rows).toHaveLength(0);

    await expectRoleFailure(db, 'authenticated', saId, `INSERT INTO public.book_copies (book_id) VALUES ($1)`, [activeBookId]);
    const saUpdCopy = await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`UPDATE public.book_copies SET condition = 'Worn' WHERE id = $1 RETURNING id`, [copyAvailableId])
    );
    expect(saUpdCopy.rows).toHaveLength(0);

    // librarian & super_admin can insert/update/delete books, book_copies, categories
    const libBook = await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query<{ id: string }>(`INSERT INTO public.books (title, author) VALUES ('Lib Book', 'Lib') RETURNING id`)
    );
    expect(libBook.rows[0].id).toBeTruthy();
    const adminUpdBook = await withRole(db, 'authenticated', superAdminId, (tx) =>
      tx.query<{ title: string }>(`UPDATE public.books SET title = 'Lib Book v2' WHERE id = $1 RETURNING title`, [libBook.rows[0].id])
    );
    expect(adminUpdBook.rows[0].title).toBe('Lib Book v2');

    const libCopy = await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query<{ id: string }>(`INSERT INTO public.book_copies (book_id) VALUES ($1) RETURNING id`, [libBook.rows[0].id])
    );
    await withRole(db, 'authenticated', superAdminId, (tx) =>
      tx.query(`DELETE FROM public.book_copies WHERE id = $1`, [libCopy.rows[0].id])
    );
    await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query(`DELETE FROM public.books WHERE id = $1`, [libBook.rows[0].id])
    );

    const libCat = await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query<{ id: string }>(`INSERT INTO public.categories (name, slug) VALUES ('History', 'history') RETURNING id`)
    );
    const libUpdCat = await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query<{ name: string }>(`UPDATE public.categories SET name = 'World History' WHERE id = $1 RETURNING name`, [libCat.rows[0].id])
    );
    expect(libUpdCat.rows[0].name).toBe('World History');
    await withRole(db, 'authenticated', superAdminId, (tx) =>
      tx.query(`DELETE FROM public.categories WHERE id = $1`, [libCat.rows[0].id])
    );
  });

  it('enforces borrowing_records and reservations RLS across all roles', async () => {
    const resPolicies = await db.query<{ policyname: string; cmd: string }>(
      `SELECT policyname, cmd FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'reservations'
       ORDER BY cmd, policyname`
    );
    expect(resPolicies.rows).toEqual([
      { policyname: 'Librarians can delete reservations', cmd: 'DELETE' },
      { policyname: 'Librarians can insert reservations', cmd: 'INSERT' },
      { policyname: 'Reservations select policy', cmd: 'SELECT' },
      { policyname: 'Librarians can update reservations', cmd: 'UPDATE' },
    ]);

    // anon sees 0 rows
    expect((await withRole(db, 'anon', null, (tx) => tx.query(`SELECT id FROM public.borrowing_records`))).rows).toHaveLength(0);
    expect((await withRole(db, 'anon', null, (tx) => tx.query(`SELECT id FROM public.reservations`))).rows).toHaveLength(0);

    // student sees own rows only, cannot insert/update/delete
    const s1Borrows = await withRole(db, 'authenticated', student1Id, (tx) => tx.query<{ id: string }>(`SELECT id FROM public.borrowing_records`));
    expect(s1Borrows.rows.map((r) => r.id)).toEqual([student1BorrowId]);
    const s1Res = await withRole(db, 'authenticated', student1Id, (tx) => tx.query<{ id: string }>(`SELECT id FROM public.reservations`));
    expect(s1Res.rows.map((r) => r.id)).toEqual([student1ResId]);

    await expectRoleFailure(
      db,
      'authenticated',
      student1Id,
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date) VALUES ($1, $2, NOW() + interval '1 day')`,
      [student1Id, copyAvailableId]
    );
    // Student cannot update fine columns on their own borrowing record
    const stuUpdFine = await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query(
        `UPDATE public.borrowing_records
         SET fine_amount = 0, fine_settled_at = NOW(), fine_resolution = 'CONDONED', fine_remarks = 'Self waived', fine_settled_by = $2
         WHERE id = $1
         RETURNING id`,
        [student1BorrowId, student1Id]
      )
    );
    expect(stuUpdFine.rows).toHaveLength(0);
    const fineCheck = await db.query<{ fine_settled_at: string | null; fine_resolution: string | null }>(
      `SELECT fine_settled_at::text, fine_resolution FROM public.borrowing_records WHERE id = $1`,
      [student1BorrowId]
    );
    expect(fineCheck.rows[0]).toEqual({ fine_settled_at: null, fine_resolution: null });
    await expectRoleFailure(
      db,
      'authenticated',
      student1Id,
      `INSERT INTO public.reservations (user_id, book_id, queue_position) VALUES ($1, $2, 3)`,
      [student1Id, inactiveBookId]
    );

    // library_staff sees all rows, CANNOT insert or update directly
    const saBorrows = await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT id FROM public.borrowing_records`));
    expect(saBorrows.rows).toHaveLength(2);
    const saRes = await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT id FROM public.reservations`));
    expect(saRes.rows).toHaveLength(2);

    await expectRoleFailure(
      db,
      'authenticated',
      saId,
      `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date) VALUES ($1, $2, NOW() + interval '1 day')`,
      [student1Id, copyAvailableId]
    );
    await expectRoleFailure(
      db,
      'authenticated',
      saId,
      `INSERT INTO public.reservations (user_id, book_id, queue_position) VALUES ($1, $2, 3)`,
      [student1Id, inactiveBookId]
    );
    const saUpdRes = await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`UPDATE public.reservations SET status = 'CANCELLED' WHERE id = $1 RETURNING id`, [student1ResId])
    );
    expect(saUpdRes.rows).toHaveLength(0);
    const saDelRes = await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`DELETE FROM public.reservations WHERE id = $1 RETURNING id`, [student1ResId])
    );
    expect(saDelRes.rows).toHaveLength(0);

    // librarian & super_admin can insert/update borrowing_records & insert/update/delete reservations
    const libBorrow = await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date, status)
         VALUES ($1, $2, NOW() + interval '5 days', 'RETURNED') RETURNING id`,
        [student2Id, copyAvailableId]
      )
    );
    await withRole(db, 'authenticated', superAdminId, (tx) =>
      tx.query(`UPDATE public.borrowing_records SET returned_at = NOW() WHERE id = $1`, [libBorrow.rows[0].id])
    );

    const libRes = await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query<{ id: string }>(
        `INSERT INTO public.reservations (user_id, book_id, queue_position, status)
         VALUES ($1, $2, 1, 'ACTIVE') RETURNING id`,
        [student2Id, inactiveBookId]
      )
    );
    const libUpdRes = await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query<{ status: string }>(
        `UPDATE public.reservations SET status = 'CANCELLED' WHERE id = $1 RETURNING status`,
        [libRes.rows[0].id]
      )
    );
    expect(libUpdRes.rows[0]?.status).toBe('CANCELLED');
    const delRes = await withRole(db, 'authenticated', superAdminId, (tx) =>
      tx.query<{ id: string }>(`DELETE FROM public.reservations WHERE id = $1 RETURNING id`, [libRes.rows[0].id])
    );
    expect(delRes.rows.map((r) => r.id)).toEqual([libRes.rows[0].id]);

    // clean up test borrow row
    await db.query(`DELETE FROM public.borrowing_records WHERE id = $1`, [libBorrow.rows[0].id]);
    expect(student2BorrowId).toBeTruthy();
    expect(student2ResId).toBeTruthy();
  });

  it('enforces attendance, notifications, audit_logs, system_settings, library_cards & ui_preferences RLS', async () => {
    // attendance: anon denied; student sees own only & cannot insert/update; all active staff see all & can insert/update
    expect((await withRole(db, 'anon', null, (tx) => tx.query(`SELECT id FROM public.attendance`))).rows).toHaveLength(0);
    const s1Att = await withRole(db, 'authenticated', student1Id, (tx) => tx.query<{ user_id: string }>(`SELECT user_id FROM public.attendance`));
    expect(s1Att.rows).toHaveLength(1);
    expect(s1Att.rows[0].user_id).toBe(student1Id);
    await expectRoleFailure(db, 'authenticated', student1Id, `INSERT INTO public.attendance (user_id) VALUES ($1)`, [student1Id]);
    const s1UpdAtt = await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query(`UPDATE public.attendance SET notes = 'self' WHERE user_id = $1 RETURNING id`, [student1Id])
    );
    expect(s1UpdAtt.rows).toHaveLength(0);

    const saAtt = await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT id FROM public.attendance`));
    expect(saAtt.rows).toHaveLength(2);
    await withRole(db, 'authenticated', saId, async (tx) => {
      const ins = await tx.query<{ id: string }>(`INSERT INTO public.attendance (user_id) VALUES ($1) RETURNING id`, [saId]);
      await tx.query(`UPDATE public.attendance SET check_out_at = NOW() WHERE id = $1`, [ins.rows[0].id]);
    });

    // notifications: users only see and update their own; cannot insert directly
    expect((await withRole(db, 'anon', null, (tx) => tx.query(`SELECT id FROM public.notifications`))).rows).toHaveLength(0);
    const s1Notifs = await withRole(db, 'authenticated', student1Id, (tx) => tx.query<{ id: string }>(`SELECT id FROM public.notifications`));
    expect(s1Notifs.rows.map((r) => r.id)).toEqual([student1NotifId]);
    await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query(`UPDATE public.notifications SET is_read = true WHERE id = $1`, [student1NotifId])
    );
    const s1UpdOtherNotif = await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query(`UPDATE public.notifications SET is_read = true WHERE id = $1 RETURNING id`, [student2NotifId])
    );
    expect(s1UpdOtherNotif.rows).toHaveLength(0);
    // delete: only own rows (the "Clear read" button); anon deletes nothing
    expect((await withRole(db, 'anon', null, (tx) => tx.query(`DELETE FROM public.notifications RETURNING id`))).rows).toHaveLength(0);
    const s1DelOther = await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query(`DELETE FROM public.notifications WHERE id = $1 RETURNING id`, [student2NotifId])
    );
    expect(s1DelOther.rows).toHaveLength(0);
    const s1DelOwn = await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query<{ id: string }>(`DELETE FROM public.notifications WHERE id = $1 RETURNING id`, [student1NotifId])
    );
    expect(s1DelOwn.rows.map((r) => r.id)).toEqual([student1NotifId]);
    expect((await db.query(`SELECT id FROM public.notifications WHERE id = $1`, [student2NotifId])).rows).toHaveLength(1);
    await expectRoleFailure(
      db,
      'authenticated',
      librarianId,
      `INSERT INTO public.notifications (user_id, title, content) VALUES ($1, 'X', 'Y')`,
      [student1Id]
    );

    // Keep only the seeded entry: the accounts and rows above were recorded too.
    await db.exec(`DELETE FROM public.audit_logs WHERE action <> 'seed'`);
    // audit_logs & audit_log_records: anon, student, pending staff & library_staff see 0 rows;
    // librarian sees non-super_admin & system (NULL actor) rows only; super_admin sees all; nobody in authenticated can insert directly; service_role can insert
    expect((await withRole(db, 'anon', null, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(0);
    expect((await withRole(db, 'authenticated', student1Id, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(0);
    expect((await withRole(db, 'authenticated', pendingLibrarianId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(0);
    expect((await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(0);
    expect((await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT id FROM public.audit_log_records`))).rows).toHaveLength(0);
    expect((await withRole(db, 'authenticated', librarianId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(0);
    expect((await withRole(db, 'authenticated', librarianId, (tx) => tx.query(`SELECT id FROM public.audit_log_records`))).rows).toHaveLength(0);
    expect((await withRole(db, 'authenticated', superAdminId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(1);
    await expectRoleFailure(
      db,
      'authenticated',
      superAdminId,
      `INSERT INTO public.audit_logs (entity_type, action) VALUES ('book', 'test')`
    );
    await withRole(db, 'service_role', null, (tx) =>
      tx.query(`INSERT INTO public.audit_logs (entity_type, action) VALUES ('book', 'srv')`)
    );
    await withRole(db, 'service_role', null, (tx) =>
      tx.query(`INSERT INTO public.audit_logs (admin_id, entity_type, action) VALUES ($1, 'book', 'lib_op')`, [librarianId])
    );
    expect((await withRole(db, 'authenticated', librarianId, (tx) => tx.query<{ action: string }>(`SELECT action FROM public.audit_logs ORDER BY action`))).rows.map((r) => r.action)).toEqual(['lib_op', 'srv']);
    expect((await withRole(db, 'authenticated', librarianId, (tx) => tx.query<{ action: string }>(`SELECT action FROM public.audit_log_records ORDER BY action`))).rows.map((r) => r.action)).toEqual(['lib_op', 'srv']);
    expect((await withRole(db, 'authenticated', superAdminId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(3);
    expect((await withRole(db, 'authenticated', superAdminId, (tx) => tx.query(`SELECT id FROM public.audit_log_records`))).rows).toHaveLength(3);

    // system_settings: signed-in users read, anon reads nothing (GAP-027); anon/student/library_staff cannot write; librarian & super_admin can write
    expect((await withRole(db, 'anon', null, (tx) => tx.query(`SELECT key FROM public.system_settings`))).rows).toHaveLength(0);
    expect((await withRole(db, 'authenticated', student1Id, (tx) => tx.query(`SELECT key FROM public.system_settings`))).rows.length).toBeGreaterThanOrEqual(4);
    await expectRoleFailure(db, 'anon', null, `INSERT INTO public.system_settings (key, value) VALUES ('blocked', '1')`);
    await expectRoleFailure(db, 'authenticated', student1Id, `INSERT INTO public.system_settings (key, value) VALUES ('blocked', '1')`);
    await expectRoleFailure(db, 'authenticated', saId, `INSERT INTO public.system_settings (key, value) VALUES ('blocked', '1')`);
    for (const [role, uid] of [['anon', null], ['authenticated', student1Id], ['authenticated', saId]] as const) {
      const upd = await withRole(db, role, uid, (tx) =>
        tx.query(`UPDATE public.system_settings SET value = '99' WHERE key = 'max_borrow_limit' RETURNING key`)
      );
      expect(upd.rows).toHaveLength(0);
    }
    await withRole(db, 'authenticated', librarianId, (tx) =>
      tx.query(`UPDATE public.system_settings SET value = '6' WHERE key = 'max_borrow_limit'`)
    );
    await withRole(db, 'authenticated', superAdminId, (tx) =>
      tx.query(`UPDATE public.system_settings SET value = '5' WHERE key = 'max_borrow_limit'`)
    );

    // library_cards: student sees own only; staff sees all
    const s1Card = await withRole(db, 'authenticated', student1Id, (tx) => tx.query<{ user_id: string }>(`SELECT user_id FROM public.library_cards`));
    expect(s1Card.rows.map((r) => r.user_id)).toEqual([student1Id]);
    const saCards = await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT user_id FROM public.library_cards`));
    expect(saCards.rows).toHaveLength(6);

    // ui_preferences: user owns own preferences only
    await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query(`INSERT INTO public.ui_preferences (user_id, preferences) VALUES ($1, '{"theme":"dark"}'::jsonb)`, [student1Id])
    );
    const s2Prefs = await withRole(db, 'authenticated', student2Id, (tx) => tx.query(`SELECT id FROM public.ui_preferences`));
    expect(s2Prefs.rows).toHaveLength(0);
  });

  it('enforces idempotency tables and storage.objects RLS policies across buckets and roles', async () => {
    // Idempotency tables: staff can manage; student & anon denied
    await expectRoleFailure(
      db,
      'authenticated',
      student1Id,
      `INSERT INTO public.borrow_idempotency (idempotency_key, response) VALUES ('k1', '{}'::jsonb)`
    );
    await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`INSERT INTO public.borrow_idempotency (idempotency_key, response) VALUES ('k1', '{"ok":true}'::jsonb)`)
    );
    expect((await withRole(db, 'authenticated', student1Id, (tx) => tx.query(`SELECT id FROM public.borrow_idempotency`))).rows).toHaveLength(0);

    // Storage buckets seeded properly
    const buckets = await db.query<{ id: string; public: boolean }>(`SELECT id, public FROM storage.buckets ORDER BY id`);
    expect(buckets.rows).toEqual([
      { id: 'avatars', public: true },
      { id: 'book-covers', public: true },
      { id: 'library-cards', public: false },
    ]);

    // Avatars: student can insert into own folder only
    await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query(`INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', $1)`, [`${student1Id}/me.png`])
    );
    await expectRoleFailure(
      db,
      'authenticated',
      student1Id,
      `INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', $1)`,
      [`${student2Id}/other.png`]
    );

    // Book covers: staff can insert; student cannot
    await expectRoleFailure(
      db,
      'authenticated',
      student1Id,
      `INSERT INTO storage.objects (bucket_id, name) VALUES ('book-covers', 'cover.png')`
    );
    await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`INSERT INTO storage.objects (bucket_id, name) VALUES ('book-covers', 'cover.png')`)
    );

    // Library cards: staff inserts; owner or staff can select, other students and anon cannot
    await withRole(db, 'authenticated', saId, (tx) =>
      tx.query(`INSERT INTO storage.objects (bucket_id, name) VALUES ('library-cards', $1), ('library-cards', $2)`, [
        `${student1Id}/card.png`,
        `${student2Id}/card.png`,
      ])
    );
    const anonStorage = await withRole(db, 'anon', null, (tx) => tx.query<{ bucket_id: string }>(`SELECT bucket_id FROM storage.objects`));
    expect(anonStorage.rows.every((r) => r.bucket_id !== 'library-cards')).toBe(true);

    const s1CardsStorage = await withRole(db, 'authenticated', student1Id, (tx) =>
      tx.query<{ name: string }>(`SELECT name FROM storage.objects WHERE bucket_id = 'library-cards'`)
    );
    expect(s1CardsStorage.rows.map((r) => r.name)).toEqual([`${student1Id}/card.png`]);
  });

  it('applies rollback and migration 20261116141500 & 20261116170000 cleanly and enforces WP4 patron_type, library cards, and audit RLS', async () => {
    const wp4RollbackSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/rollback/20261116_undo_wp4_roles_inventory_cards_audit.sql'),
      'utf8'
    );
    const wp4MigrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261116170000_wp4_roles_inventory_cards_audit.sql'),
      'utf8'
    );
    const rollbackSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/rollback/20261116_undo_tighten_audit_and_catalog_rls.sql'),
      'utf8'
    );
    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261116141500_tighten_audit_and_catalog_rls.sql'),
      'utf8'
    );

    const wp9RollbackSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261116_undo_rename_role_values.sql'), 'utf8');
    const wp9MigrationSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261116200000_rename_role_values.sql'), 'utf8');
    const removeDemoSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261127031000_remove_demo_access.sql'), 'utf8');
    await db.exec(wp9RollbackSql);
    await db.exec(wp4RollbackSql);
    await db.exec(rollbackSql);
    await db.exec(`DELETE FROM public.audit_logs WHERE action NOT IN ('seed', 'srv', 'lib_op')`);
    expect((await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(3);

    await db.exec(migrationSql);
    expect((await withRole(db, 'authenticated', saId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(0);
    await expectRoleFailure(db, 'authenticated', saId, `INSERT INTO public.books (title, author) VALUES ('Blocked', 'SA')`);
    await expectRoleFailure(db, 'authenticated', saId, `INSERT INTO public.categories (name, slug) VALUES ('Blocked', 'blocked')`);
    expect((await withRole(db, 'authenticated', librarianId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(3);

    // Re-apply WP4 migration and verify patron_type, library_cards backfill/trigger, and scoped audit RLS
    await db.exec(wp4MigrationSql);
    expect((await withRole(db, 'authenticated', librarianId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(2);
    expect((await withRole(db, 'authenticated', librarianId, (tx) => tx.query(`SELECT id FROM public.audit_log_records`))).rows).toHaveLength(2);
    expect((await withRole(db, 'authenticated', superAdminId, (tx) => tx.query(`SELECT id FROM public.audit_logs`))).rows).toHaveLength(3);

    // patron_type defaults to 'student', accepts 'faculty', rejects invalid
    const pTypeRes = await db.query<{ patron_type: string }>(`SELECT patron_type FROM public.profiles WHERE id = $1`, [student1Id]);
    expect(pTypeRes.rows[0].patron_type).toBe('student');
    await db.query(`UPDATE public.profiles SET patron_type = 'faculty' WHERE id = $1`, [student2Id]);
    await expect(
      db.query(`UPDATE public.profiles SET patron_type = 'visitor' WHERE id = $1`, [student2Id])
    ).rejects.toThrow();

    // Every role has a library_cards row
    const cardCounts = await db.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt
       FROM public.profiles p
       JOIN public.library_cards lc ON lc.user_id = p.id`
    );
    const profileCounts = await db.query<{ cnt: string }>(`SELECT count(*)::text AS cnt FROM public.profiles`);
    expect(cardCounts.rows[0].cnt).toBe(profileCounts.rows[0].cnt);

    // Delete librarian card & backfill via migration -> recreates active card for active librarian
    await db.query(`DELETE FROM public.library_cards WHERE user_id = $1`, [librarianId]);
    await db.exec(wp4MigrationSql);
    const libCard = await db.query<{ status: string }>(`SELECT status FROM public.library_cards WHERE user_id = $1`, [librarianId]);
    expect(libCard.rows[0]?.status).toBe('ACTIVE');
    await db.exec(wp9MigrationSql);
    await db.exec(removeDemoSql);
  });

  it('migrates existing role values and metadata, preserves permissions, and rolls back', async () => {
    const rollback = fs.readFileSync(path.resolve(process.cwd(), 'supabase/rollback/20261116_undo_rename_role_values.sql'), 'utf8');
    const migration = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261116200000_rename_role_values.sql'), 'utf8');
    const removeDemoSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261127031000_remove_demo_access.sql'), 'utf8');
    await db.exec(rollback);
    await db.query(`UPDATE auth.users SET raw_app_meta_data = '{"role":"student","keep":true}', raw_user_meta_data = '{"role":"student_assistant","keep":true}' WHERE id = $1`, [student1Id]);
    const before = await db.query<{ role: string }>(`SELECT role::text FROM public.profiles WHERE id IN ($1, $2, $3, $4) ORDER BY role`, [superAdminId, librarianId, saId, student1Id]);
    expect(before.rows.map(r => r.role)).toEqual(['librarian', 'student', 'student_assistant', 'super_admin']);
    await db.exec(migration);
    await db.exec(removeDemoSql);
    const migrated = await db.query<{ role: string }>(`SELECT role::text FROM public.profiles WHERE id IN ($1, $2, $3, $4) ORDER BY role`, [superAdminId, librarianId, saId, student1Id]);
    expect(migrated.rows.map(r => r.role)).toEqual(['librarian', 'library_staff', 'patron', 'super_admin']);
    const meta = await db.query<{ app: unknown; usr: unknown }>(`SELECT raw_app_meta_data AS app, raw_user_meta_data AS usr FROM auth.users WHERE id = $1`, [student1Id]);
    expect(meta.rows[0]).toEqual({ app: { role: 'patron', keep: true }, usr: { role: 'library_staff', keep: true } });
    for (const [id, staff] of [[superAdminId, true], [librarianId, true], [saId, true], [student1Id, false]] as const) {
      const result = await withRole(db, 'authenticated', id, tx => tx.query<{ staff: boolean }>(`SELECT public.is_staff() AS staff`));
      expect(result.rows[0].staff).toBe(staff);
    }
    const freshId = await insertAuthUser(db, { email: 'wp9.new@alabang.sti.edu.ph', fullName: 'New Patron' });
    expect((await db.query<{ role: string }>(`SELECT role::text FROM public.profiles WHERE id = $1`, [freshId])).rows[0].role).toBe('patron');
    await db.exec(rollback);
    const restored = await db.query<{ role: string; app: string; usr: string }>(`SELECT p.role::text, u.raw_app_meta_data->>'role' AS app, u.raw_user_meta_data->>'role' AS usr FROM public.profiles p JOIN auth.users u ON u.id = p.id WHERE p.id = $1`, [student1Id]);
    expect(restored.rows[0]).toEqual({ role: 'student', app: 'student', usr: 'student_assistant' });
    await db.exec(migration);
    await db.exec(removeDemoSql);
  });

  it('has no Archive Old Records objects, and the removal migration and its rollback apply cleanly', async () => {
    const removalSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261210140000_remove_archive_old_records.sql'),
      'utf8'
    );
    const undoSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/rollback/20261210_undo_remove_archive_old_records.sql'),
      'utf8'
    );
    const archiveObjects = async () => ({
      tables: (await db.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('borrowing_records_archive', 'attendance_archive') ORDER BY tablename`
      )).rows.map((r) => r.tablename),
      fn: (await db.query(`SELECT 1 FROM pg_proc WHERE proname = 'archive_old_logs'`)).rows.length,
    });

    // A clean install has neither the tables nor the RPC, so no role can call it.
    expect(await archiveObjects()).toEqual({ tables: [], fn: 0 });
    await expectRoleFailure(db, 'authenticated', superAdminId, `SELECT public.archive_old_logs('2020-01-01'::date)`);

    // The rollback brings everything back, still super_admin read-only.
    await db.exec(undoSql);
    expect(await archiveObjects()).toEqual({ tables: ['attendance_archive', 'borrowing_records_archive'], fn: 1 });
    await expectRoleFailure(db, 'authenticated', superAdminId, `DELETE FROM public.attendance_archive`);
    expect((await withRole(db, 'authenticated', librarianId, (tx) => tx.query(`SELECT id FROM public.borrowing_records_archive`))).rows).toHaveLength(0);

    // The removal migration drops them again and is safe to re-run.
    await db.exec(removalSql);
    await db.exec(removalSql);
    expect(await archiveObjects()).toEqual({ tables: [], fn: 0 });
  });
});
