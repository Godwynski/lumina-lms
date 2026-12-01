// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const sql = (file: string) => fs.readFileSync(path.resolve(process.cwd(), 'supabase', file), 'utf8');
const MIGRATION = sql('migrations/20261202180000_audit_coverage.sql');

const PRELUDE = `
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE SCHEMA auth; CREATE SCHEMA storage;
  CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE,
    raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{}');
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid $$;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}') $$;
  CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid);
  CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name, '/') $$;
  CREATE PUBLICATION supabase_realtime;
  SELECT set_config('request.jwt.claims', '{}', false);
  GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
`;

type Log = { admin_id: string | null; entity_type: string; entity_id: string | null; action: string; reason: string | null;
  details: Record<string, unknown>; old_value: Record<string, unknown> | null; new_value: Record<string, unknown> | null };

let db: PGlite;
let librarian: string, staff: string, patron: string, book: string, copy: string;

const one = async (text: string, params: unknown[] = []) => (await db.query<{ id: string }>(text, params)).rows[0].id;
async function user(name: string, role: string) {
  const id = await one(`insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id`, [`${name}@alabang.sti.edu.ph`, JSON.stringify({ full_name: name })]);
  await db.query(`update public.profiles set role=$2::public.user_role, status='ACTIVE', permissions='{"manage_attendance":true,"manage_circulation":true}' where id=$1`, [id, role]);
  await db.query(`update public.library_cards set status='ACTIVE' where user_id=$1`, [id]);
  return id;
}
/** Runs one statement the way the API does, as the given database role and user. */
async function as(role: 'authenticated' | 'service_role' | 'anon', sub: string | null, text: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role, ...(sub ? { sub } : {}) })]);
    await tx.exec(`set local role ${role}`);
    return tx.query<{ id: string }>(text, params);
  });
}
// One transaction gives its entries the same time, so order within it is not meaningful.
const logs = async () => (await db.query<Log>('select * from public.audit_logs order by created_at, id')).rows;

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm, uuid_ossp } });
  await db.exec(PRELUDE);
  await db.exec(sql('schema_clean_install.sql'));
  await user('Admin', 'super_admin');
  librarian = await user('Lib', 'librarian');
  staff = await user('Staff', 'library_staff');
  patron = await user('Pat', 'patron');
});
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`delete from public.attendance; delete from public.reservations; delete from public.borrowing_records;
    delete from public.catalog_import_jobs; delete from public.book_copies; delete from public.books;`);
  book = await one(`insert into public.books(title, author, isbn) values ('Clean Code', 'Martin', '9780132350884') returning id`);
  copy = await one('insert into public.book_copies(book_id) values ($1) returning id', [book]);
  await db.exec('delete from public.audit_logs');
});

describe('direct edits', () => {
  it('records a book edit with who, what changed, and both values, and nothing when nothing changed', async () => {
    await as('authenticated', librarian, `update public.books set title='Clean Code 2', updated_at=now() where id=$1`, [book]);
    await as('authenticated', librarian, `update public.books set updated_at=now() + interval '1 day' where id=$1`, [book]);
    expect(await logs()).toEqual([expect.objectContaining({
      admin_id: librarian, entity_type: 'book', entity_id: book, action: 'update', reason: 'Update: Clean Code 2',
      details: { updatedFields: ['title'] },
      old_value: expect.objectContaining({ title: 'Clean Code' }), new_value: expect.objectContaining({ title: 'Clean Code 2' }),
    })]);
  });

  it('names adding, archiving, restoring and deleting a book', async () => {
    const id = (await as('authenticated', librarian, `insert into public.books(title, author) values ('New', 'A') returning id`)).rows[0].id;
    await as('authenticated', librarian, 'update public.books set is_active=false where id=$1', [id]);
    await as('authenticated', librarian, 'update public.books set is_active=true where id=$1', [id]);
    await as('authenticated', librarian, 'delete from public.books where id=$1', [id]);
    expect((await logs()).map((log) => [log.action, log.entity_id])).toEqual([['create', id], ['archive', id], ['restore', id], ['delete', id]]);
  });

  it('records added copies once per statement, and copy detail and status edits', async () => {
    await as('authenticated', librarian, 'insert into public.book_copies(book_id) select $1 from generate_series(1, 3)', [book]);
    await as('authenticated', librarian, `update public.book_copies set location='R2' where id=$1`, [copy]);
    await as('authenticated', librarian, `update public.book_copies set status='MAINTENANCE' where id=$1`, [copy]);
    const [added, details, status] = await logs();
    expect(added).toMatchObject({ admin_id: librarian, action: 'create', entity_id: null, details: { book_id: book, copiesCount: 3 } });
    expect(added.details.copyIds).toHaveLength(3);
    expect(details).toMatchObject({ action: 'update_copy_details', entity_id: copy, details: { book_id: book, updatedFields: ['location'] } });
    expect(status).toMatchObject({ action: 'update_status', old_value: { status: 'AVAILABLE' }, new_value: { status: 'MAINTENANCE' } });
    expect(await logs()).toHaveLength(3);
  });

  it('records categories, including ones created inside an import, and borrows and reservations changed by hand', async () => {
    const category = (await as('authenticated', librarian, `insert into public.categories(name, slug) values ('Audit', 'audit-cat') returning id`)).rows[0].id;
    await as('authenticated', librarian, 'update public.categories set is_active=false where id=$1', [category]);
    await as('authenticated', librarian, 'delete from public.categories where id=$1', [category]);
    await as('service_role', null, `select public.apply_catalog_spreadsheet('[{"book":{"title":"Spread","author":"S"},"categoryName":"Auto Cat","acquisitions":[null]}]', '[]') as id`);
    await as('authenticated', librarian, `insert into public.borrowing_records(user_id, book_copy_id, due_date) values ($1, $2, now())`, [patron, copy]);
    await as('authenticated', librarian, `insert into public.reservations(user_id, book_id, queue_position) values ($1, $2, 1)`, [patron, book]);
    await as('authenticated', librarian, 'delete from public.reservations where user_id=$1', [patron]);
    const found = (await logs()).map((log) => `${log.entity_type}/${log.action}`);
    expect(found).toEqual(expect.arrayContaining(['category/category_created', 'category/category_archived', 'category/delete',
      'borrowing_record/create', 'reservation/create', 'reservation/delete']));
    expect((await logs()).filter((log) => log.action === 'category_created').map((log) => log.new_value?.name)).toEqual(['Audit', 'Auto Cat']);
    const borrow = (await logs()).find((log) => log.entity_type === 'borrowing_record');
    expect(borrow).toMatchObject({ admin_id: librarian, details: { student_user_id: patron, book_copy_id: copy } });
  });

  it('leaves no entry for a rejected edit, and keeps the entry and the change together', async () => {
    await as('authenticated', patron, `update public.books set title='Hacked' where id=$1`, [book]);
    await expect(as('authenticated', patron, `insert into public.books(title, author) values ('X', 'Y')`)).rejects.toThrow();
    expect(await logs()).toEqual([]);
    await db.exec('begin');
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: 'authenticated', sub: librarian })]);
    await db.exec(`set local role authenticated; update public.books set title='Rolled back'; reset role; rollback`);
    expect(await logs()).toEqual([]);
  });

  it('does not repeat changes the app already records through the service role or its own functions', async () => {
    await as('service_role', null, `update public.books set title='By the server' where id=$1`, [book]);
    await as('service_role', null, `update public.book_copies set status='MAINTENANCE' where id=$1`, [copy]);
    await as('service_role', null, `select public.create_book_with_acquisition('{"title":"T","author":"A"}', 2, '{"method":"DONATED","acquiredOn":"2024-02-29"}') as id`);
    expect(await logs()).toEqual([]);
  });
});

describe('attendance', () => {
  it('records check-in, corrected time and check-out with the staff member and the student', async () => {
    const id = (await as('authenticated', staff, `insert into public.attendance(user_id, check_in_at) values ($1, now() - interval '1 hour') returning id`, [patron])).rows[0].id;
    await as('authenticated', staff, `update public.attendance set check_in_at=now() - interval '30 minutes' where id=$1`, [id]);
    await as('authenticated', staff, 'update public.attendance set check_out_at=now() where id=$1', [id]);
    const found = await logs();
    expect(found.map((log) => log.action)).toEqual(['check_in', 'update_attendance', 'check_out']);
    for (const log of found) expect(log).toMatchObject({ admin_id: staff, entity_type: 'attendance', entity_id: id, details: { student_user_id: patron } });
    expect(found[1].old_value?.check_in_at).not.toBe(found[1].new_value?.check_in_at);
    const [record] = (await db.query<{ student_name: string; actor_name: string }>('select student_name, actor_name from public.audit_log_records')).rows;
    expect(record).toEqual({ student_name: 'Pat', actor_name: 'Staff' });
  });

  it('records the automatic check-out as the system', async () => {
    await db.query(`insert into public.attendance(user_id, check_in_at) values ($1, now() - interval '3 days')`, [patron]);
    await db.exec('select public.auto_checkout_forgotten_attendance()');
    expect((await logs()).map((log) => [log.action, log.admin_id])).toEqual([['check_in', null], ['auto_check_out', null]]);
  });

  it('skips demo data loaded by the server', async () => {
    await as('service_role', null, 'insert into public.attendance(user_id) values ($1)', [patron]);
    expect(await logs()).toEqual([]);
  });
});

describe('automatic jobs', () => {
  it('records overdue marking once, and not the other fields the job touches', async () => {
    await as('service_role', null, `insert into public.borrowing_records(user_id, book_copy_id, borrowed_at, due_date) values ($1, $2, now() - interval '8 days', now() - interval '1 day')`, [patron, copy]);
    for (const set of [`status='OVERDUE'`, `status='OVERDUE'`, 'overdue_notified=true', 'reminder_sent=true']) {
      await as('service_role', null, `update public.borrowing_records set ${set}`);
    }
    expect(await logs()).toEqual([expect.objectContaining({ admin_id: null, action: 'mark_overdue',
      old_value: expect.objectContaining({ status: 'ACTIVE' }), new_value: expect.objectContaining({ status: 'OVERDUE' }) })]);
  });

  it('records an expired hold and the copy passing to the next student', async () => {
    await db.query(`insert into public.reservations(user_id, book_id, copy_id, queue_position, status) values ($1, $2, $3, 1, 'READY'), ($4, $2, null, 2, 'ACTIVE')`, [patron, book, copy, staff]);
    await as('service_role', null, `update public.reservations set status='EXPIRED' where user_id=$1`, [patron]);
    await as('service_role', null, 'select public.release_copy($1) as id', [copy]);
    expect((await logs()).map((log) => [log.action, log.details.student_user_id])).toEqual([['expire', patron], ['hold_ready', staff]]);
  });

  it('records a book the ISBN import creates, fills in and gives a cover, under the person who started it', async () => {
    const job = '00000000-0000-4000-8000-000000000009';
    await db.query(`select public.catalog_import_enqueue($1, $2, 'Batch', '[{"mode":"create","isbn":"9781492040347","requested_copies":1}]')`, [job, librarian]);
    const [item] = (await db.query<{ id: string; lease: string }>('select id, lease from public.catalog_import_claim()')).rows;
    await as('service_role', null, `select public.catalog_import_apply_book($1, $2, '{"title":"Imported","author":"A","description":"About"}') as id`, [item.id, item.lease]);
    await as('service_role', null, `select public.catalog_import_finish($1, $2, 'complete', 'complete', 'complete', null, '[]', 0, 'https://covers.test/a.jpg', null) as id`, [item.id, item.lease]);
    const found = (await logs()).filter((log) => log.entity_type === 'book');
    expect(found.map((log) => log.action).sort()).toEqual(['create', 'update', 'update']);
    expect(found.every((log) => log.admin_id === librarian)).toBe(true);
    const changed = found.filter((log) => log.action === 'update').map((log) => log.details.updatedFields);
    expect(changed).toEqual(expect.arrayContaining([['cover_url'], expect.arrayContaining(['description'])]));
    // The next change in another transaction is not attributed to the import.
    await as('service_role', null, `update public.books set title='Later' where id=$1`, [book]);
    expect((await logs()).filter((log) => log.entity_type === 'book')).toHaveLength(3);
  });
});

describe('accounts and cards', () => {
  it('records a new account as its owner, and its removal', async () => {
    const id = await one(`insert into auth.users(email, raw_user_meta_data) values ('new@alabang.sti.edu.ph', '{"full_name":"New Person"}') returning id`);
    expect(await logs()).toEqual([expect.objectContaining({ admin_id: id, entity_type: 'profile', entity_id: id, action: 'account_created', reason: 'Account Created: New Person' })]);
    await db.query('delete from auth.users where id=$1', [id]);
    expect((await logs()).at(-1)).toMatchObject({ entity_type: 'profile', action: 'delete', new_value: null });
  });

  it('names picture, onboarding and other profile changes made by the user', async () => {
    for (const set of [`avatar_url='https://a.test/1.png'`, 'avatar_url=null', `onboarding_completed=true, phone='0917'`, `phone='0918'`]) {
      await as('authenticated', patron, `update public.profiles set ${set} where id=$1`, [patron]);
    }
    expect((await logs()).map((log) => log.action)).toEqual(['avatar_updated', 'avatar_removed', 'onboarding_completed', 'profile_updated']);
  });

  it('records a card status change by the app, and nothing when the status stays the same', async () => {
    await as('service_role', null, `update public.library_cards set status='SUSPENDED' where user_id=$1`, [patron]);
    await as('service_role', null, 'update public.library_cards set updated_at=now() where user_id=$1', [patron]);
    expect(await logs()).toEqual([expect.objectContaining({ entity_type: 'library_card', action: 'update_card_status', details: { updatedFields: ['status'], student_user_id: patron } })]);
  });
});

describe('safety', () => {
  it('does not let API users call the recorder or choose who an entry is for', async () => {
    for (const role of ['anon', 'authenticated', 'service_role'] as const) {
      await expect(as(role, librarian, 'select public.audit_as($1) as id', [patron])).rejects.toThrow('permission denied');
    }
    await expect(as('authenticated', librarian, `insert into public.audit_logs(entity_type, action) values ('book', 'fake')`)).rejects.toThrow('row-level security');
  });

  it('can run twice, and its rollback stops the entries but keeps the old ones and the ISBN import', async () => {
    await db.exec(MIGRATION);
    await as('authenticated', librarian, `update public.books set title='A' where id=$1`, [book]);
    expect(await logs()).toHaveLength(1);
    await db.exec(sql('rollback/20261202_undo_audit_coverage.sql'));
    await as('authenticated', librarian, `update public.books set title='B' where id=$1`, [book]);
    expect(await logs()).toHaveLength(1);
    const job = '00000000-0000-4000-8000-000000000010';
    await db.query(`select public.catalog_import_enqueue($1, $2, 'Batch', '[{"mode":"create","isbn":"9780262033848","requested_copies":1}]')`, [job, librarian]);
    const [item] = (await db.query<{ id: string; lease: string }>('select id, lease from public.catalog_import_claim()')).rows;
    await db.query(`select public.catalog_import_apply_book($1, $2, '{"title":"Still works","author":"A"}')`, [item.id, item.lease]);
    expect((await logs()).map((log) => log.action)).toEqual(['update', 'create_isbn_import']);
    await db.exec(MIGRATION);
  });
});
