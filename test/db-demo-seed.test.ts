// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { DEMO_ACCOUNTS } from '@/lib/demo/accounts';
import { DEMO_PATRONS } from '@/lib/demo/fixtures';
import { CLEARED_TABLES, replaceDemoData, type DemoStore } from '@/lib/demo/load';

const SCHEMA_SQL = fs.readFileSync(path.resolve(process.cwd(), 'supabase/schema_clean_install.sql'), 'utf8');
const SUPABASE_PRELUDE = `
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA auth; CREATE SCHEMA storage;
  CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE,
    raw_user_meta_data jsonb DEFAULT '{}'::jsonb, raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz DEFAULT now());
  CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(regexp_replace(name, '/[^/]+$', ''), '/') $$;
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
`;

describe('demo seed on real Postgres', () => {
  let db: PGlite;
  let ids: { patrons: string[]; librarian: string; staff: string };
  let accountIds: string[];
  const now = new Date();

  // Same role and calls as the script: service_role, plain inserts, and the copy function.
  const store: DemoStore = {
    async clear(table) { await db.exec(`DELETE FROM public.${table}`); },
    async insert(table, rows) {
      const columns = Object.keys(rows[0]).map((name) => `"${name}"`).join(', ');
      await db.query(`INSERT INTO public.${table} (${columns}) SELECT ${columns} FROM jsonb_populate_recordset(NULL::public.${table}, $1::jsonb)`, [JSON.stringify(rows)]);
    },
    async createCopies(rows) {
      return (await db.query<{ id: string }>('SELECT id FROM public.create_book_copy_batch($1::jsonb)', [JSON.stringify(rows)])).rows.map((row) => row.id);
    },
    async updateCopies(rows) {
      await db.query(`UPDATE public.book_copies c SET status = r.status, condition = r.condition, created_at = r.created_at
        FROM jsonb_populate_recordset(NULL::public.book_copies, $1::jsonb) r WHERE c.id = r.id`, [JSON.stringify(rows)]);
    },
  };
  const count = async (sql: string) => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`)).rows[0].n);

  let seeded: number[];

  beforeAll(async () => {
    db = new PGlite({ extensions: { pg_trgm, uuid_ossp } });
    await db.exec(SUPABASE_PRELUDE);
    await db.exec(SCHEMA_SQL);
    accountIds = [];
    for (const row of [...DEMO_ACCOUNTS, ...DEMO_PATRONS]) {
      const { rows } = await db.query<{ id: string }>(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1, jsonb_build_object('full_name', $2::text)) RETURNING id`, [row.email, row.fullName]);
      await db.query(`UPDATE public.profiles SET student_id = $2, role = $3::public.user_role, status = $4 WHERE id = $1`,
        [rows[0].id, row.studentId, 'role' in row ? row.role : 'patron', 'status' in row ? row.status : 'ACTIVE']);
      accountIds.push(rows[0].id);
    }
    const [, librarian, staff, patron, ...patrons] = accountIds;
    ids = { patrons: [patron, ...patrons], librarian, staff };

    // Leftovers of every kind that the reset has to remove.
    await db.exec(`
      INSERT INTO public.categories (id, name, slug) VALUES ('00000000-0000-4000-8000-000000000001', 'Old', 'old');
      INSERT INTO public.books (id, title, author, category_id) VALUES ('00000000-0000-4000-8000-000000000002', 'Old Title', 'Old Author', '00000000-0000-4000-8000-000000000001');
      INSERT INTO public.book_copies (id, book_id, status) VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', 'AVAILABLE');
      INSERT INTO public.borrowing_records (user_id, book_copy_id, due_date) VALUES ('${patron}', '00000000-0000-4000-8000-000000000003', now() + interval '1 day');
      INSERT INTO public.reservations (user_id, book_id, queue_position) VALUES ('${patron}', '00000000-0000-4000-8000-000000000002', 1);
      INSERT INTO public.attendance (user_id) VALUES ('${patron}');
      INSERT INTO public.notifications (user_id, title, content) VALUES ('${patron}', 'Old', 'Old');
      INSERT INTO public.audit_logs (admin_id, entity_type, action) VALUES ('${patron}', 'system', 'old');
    `);
    await db.exec('SET ROLE service_role');
    await replaceDemoData(store, ids, now);
    await db.exec('RESET ROLE');
    // Counted before any test runs: returning a book with a queue adds a notification.
    seeded = await Promise.all(CLEARED_TABLES.map((table) => count(`public.${table}`)));
  }, 120_000);

  afterAll(async () => { await db?.close(); });

  it('removes the old records and keeps accounts and settings', async () => {
    expect(await count(`public.books WHERE title = 'Old Title'`)).toBe(0);
    expect(await count(`public.audit_logs WHERE action = 'old'`)).toBe(0);
    expect(await count(`public.notifications WHERE title = 'Old'`)).toBe(0);
    expect(await count('public.profiles')).toBe(accountIds.length);
    expect(await count('public.library_cards')).toBe(accountIds.length);
    expect(await count('public.system_settings')).toBeGreaterThan(0);
  });

  it('keeps the book counters, copy states and acquisition records in step', async () => {
    expect(await count(`public.books b WHERE total_copies <> (SELECT count(*) FROM public.book_copies c WHERE c.book_id = b.id)
      OR available_copies <> (SELECT count(*) FROM public.book_copies c WHERE c.book_id = b.id AND c.status = 'AVAILABLE')`)).toBe(0);
    expect(await count(`public.book_copies c WHERE (c.status = 'BORROWED') <> EXISTS (SELECT 1 FROM public.borrowing_records r WHERE r.book_copy_id = c.id AND r.returned_at IS NULL)`)).toBe(0);
    expect(await count(`public.book_copies c WHERE (c.status = 'RESERVED') <> EXISTS (SELECT 1 FROM public.reservations r WHERE r.copy_id = c.id AND r.status = 'READY')`)).toBe(0);
    expect(await count('public.book_copies c WHERE NOT EXISTS (SELECT 1 FROM public.book_copy_lifecycle l WHERE l.copy_id = c.id AND l.acquired_on IS NOT NULL)')).toBe(0);
    expect(await count('public.reservations r JOIN public.book_copies c ON c.id = r.copy_id WHERE c.book_id <> r.book_id')).toBe(0);
    expect(await count(`public.audit_logs a WHERE a.entity_type = 'book_copy' AND NOT EXISTS (SELECT 1 FROM public.book_copies c WHERE c.id = a.entity_id)`)).toBe(0);
  });

  it('lets the real app rules run on top: checkout of a blocked patron is refused and a return works', async () => {
    const { rows: [overdue] } = await db.query<{ card: string; qr: string; fine_days: number }>(`
      SELECT lc.card_number AS card, c.qr_string AS qr,
        ((now() AT TIME ZONE 'Asia/Manila')::date - (r.due_date AT TIME ZONE 'Asia/Manila')::date) AS fine_days
      FROM public.borrowing_records r JOIN public.book_copies c ON c.id = r.book_copy_id JOIN public.library_cards lc ON lc.user_id = r.user_id
      WHERE r.status = 'OVERDUE' LIMIT 1`);
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`,
      [ids.librarian, JSON.stringify({ sub: ids.librarian, role: 'authenticated' })]);
    const { rows: [free] } = await db.query<{ qr: string }>(`SELECT qr_string AS qr FROM public.book_copies WHERE status = 'AVAILABLE' LIMIT 1`);
    const { rows: [checkout] } = await db.query<{ r: { ok: boolean } }>(`SELECT public.process_qr_checkout(p_librarian_id => $1, p_card_qr => $2, p_book_qr => $3) AS r`, [ids.librarian, overdue.card, free.qr]);
    expect(checkout.r.ok).toBe(false);
    const { rows: [returned] } = await db.query<{ r: { ok: boolean; overdue_days?: number; fine_amount?: number } }>(`SELECT public.process_qr_return(p_librarian_id => $1, p_book_qr => $2) AS r`, [ids.librarian, overdue.qr]);
    expect(returned.r).toMatchObject({ ok: true, overdue_days: Math.max(1, overdue.fine_days) });
    expect(Number(returned.r.fine_amount)).toBe(Math.max(1, overdue.fine_days) * 5);
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`);
  });

  it('can be run again without leftovers or collisions', async () => {
    await db.exec('SET ROLE service_role');
    await replaceDemoData(store, ids, now);
    await db.exec('RESET ROLE');
    const after = await Promise.all(CLEARED_TABLES.map((table) => count(`public.${table}`)));
    expect(after).toEqual(seeded);
  });

  it('stops when the database creates fewer copies than asked', async () => {
    await expect(replaceDemoData({ ...store, createCopies: async () => [] }, ids, now)).rejects.toThrow('did not create every copy');
  });
});
