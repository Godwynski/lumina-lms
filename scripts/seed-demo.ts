// Replaces the demo database's catalog and activity with a consistent set.
//   npx ts-node -T scripts/seed-demo.ts <supabase-host>            checks the target and backs it up, changes nothing
//   npx ts-node -T scripts/seed-demo.ts <supabase-host> --replace  also deletes the old data and loads the new set
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. DEMO_PASSWORD (12+ characters) is only
// needed when one of the four demo accounts does not exist yet; existing passwords are never changed.
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import { DEMO_ACCOUNTS } from '../lib/demo/accounts.ts';
import { DEMO_PATRONS } from '../lib/demo/fixtures.ts';
import { assertDemoOnly, CLEARED_TABLES, replaceDemoData, type DemoStore } from '../lib/demo/load.ts';
import { clearTable } from './db-guard.ts';

config({ path: '.env.local', quiet: true });

const BATCH = 100;
const JOINED_AT = new Date(Date.now() - 120 * 86_400_000).toISOString();

async function readAll(db: SupabaseClient, table: string) {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select('*').order(table === 'book_copy_lifecycle' ? 'copy_id' : 'id').range(from, from + 999);
    if (error) throw new Error(`Backup of ${table} failed: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

function supabaseStore(db: SupabaseClient): DemoStore {
  const fail = (what: string, error: { message: string } | null) => { if (error) throw new Error(`${what}: ${error.message}`); };
  return {
    clear: (table) => clearTable(db, table),
    async insert(table, rows) {
      for (let index = 0; index < rows.length; index += BATCH) fail(table, (await db.from(table).insert(rows.slice(index, index + BATCH))).error);
      console.info(`${table}: ${rows.length}`);
    },
    async createCopies(rows) {
      const { data, error } = await db.rpc('create_book_copy_batch', { p_copies: rows });
      fail('book_copies', error);
      return (data as { id: string }[]).map((row) => row.id);
    },
    async updateCopies(rows) {
      const groups = new Map<string, string[]>();
      for (const { id, ...patch } of rows) {
        const key = JSON.stringify(patch);
        groups.set(key, [...(groups.get(key) ?? []), id]);
      }
      for (const [patch, ids] of groups) fail('book_copies', (await db.from('book_copies').update(JSON.parse(patch)).in('id', ids)).error);
      console.info(`book_copies: ${rows.length}`);
    },
  };
}

async function seedDemo() {
  const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, DEMO_PASSWORD: password } = process.env;
  const expectedHost = process.argv[2];
  if (!url || !key || !expectedHost || new URL(url).hostname !== expectedHost) throw new Error('Supply the exact target host and its service key.');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const profiles = await readAll(db, 'profiles') as { id: string; email: string | null }[];
  const copies = await readAll(db, 'book_copies') as { accession_number: string | null }[];
  assertDemoOnly(profiles.map((row) => row.email), copies.map((row) => row.accession_number));
  const idOf = new Map(profiles.map((row) => [row.email, row.id]));
  if (DEMO_ACCOUNTS.some((row) => !idOf.has(row.email)) && (!password || password.length < 12)) {
    throw new Error('A demo account is missing. Supply DEMO_PASSWORD of at least 12 characters to create it.');
  }

  const backup: Record<string, unknown> = {};
  for (const table of [...CLEARED_TABLES, 'book_copy_lifecycle', 'profiles', 'library_cards']) backup[table] = await readAll(db, table);
  await mkdir('backups', { recursive: true });
  const file = `backups/demo-before-reseed-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  await writeFile(file, JSON.stringify(backup));
  console.info(`Backup: ${file}`);
  for (const [table, rows] of Object.entries(backup)) console.info(`  ${table}: ${(rows as unknown[]).length}`);
  if (!process.argv.includes('--replace')) {
    console.info('Nothing was changed. Add --replace to delete these rows (accounts are kept) and load the new set.');
    return;
  }

  const account = async (email: string, fullName: string, newPassword: string) => {
    const existing = idOf.get(email);
    if (existing) return existing;
    const { data, error } = await db.auth.admin.createUser({ email, password: newPassword, email_confirm: true, user_metadata: { full_name: fullName } });
    if (error) throw error;
    return data.user.id;
  };
  const setUp = async (id: string, profile: Record<string, unknown>, card: Record<string, unknown>) => {
    const { error } = await db.from('profiles').update(profile).eq('id', id).select('id').single();
    if (error) throw error;
    const { error: cardError } = await db.from('library_cards').upsert({ user_id: id, ...card }, { onConflict: 'user_id' });
    if (cardError) throw cardError;
  };

  const staffIds: string[] = [];
  for (const row of DEMO_ACCOUNTS) {
    const id = await account(row.email, row.fullName, password ?? '');
    await setUp(id, {
      full_name: row.fullName, role: row.role, student_id: row.studentId, department: row.department, phone: row.phone, address: row.address,
      status: 'ACTIVE', onboarding_completed: true, created_at: JOINED_AT,
      // Permissions an admin already changed on an existing account stay as they are.
      ...(idOf.has(row.email) ? {} : { permissions: row.permissions }),
      patron_type: row.studentId.startsWith('FAC-') ? 'faculty' : 'student',
    }, { card_number: row.cardNumber, status: 'ACTIVE', issued_at: JOINED_AT, expires_at: '2099-12-31T00:00:00Z' });
    staffIds.push(id);
  }
  // One at a time: two new accounts must never hold the same generated ID.
  const patronIds: string[] = [];
  for (const row of DEMO_PATRONS) {
    const id = await account(row.email, row.fullName, randomBytes(32).toString('hex'));
    const pending = row.status === 'PENDING';
    await setUp(id, {
      full_name: row.fullName, role: 'patron', student_id: row.studentId, department: row.department, phone: row.phone, address: row.address,
      permissions: DEMO_ACCOUNTS[3].permissions, status: row.status, onboarding_completed: true, patron_type: row.patronType,
      ...(pending ? {} : { created_at: JOINED_AT }),
    }, { card_number: row.cardNumber, status: row.status, expires_at: '2099-12-31T00:00:00Z', ...(pending ? {} : { issued_at: JOINED_AT }) });
    patronIds.push(id);
  }
  const keep = new Set([...staffIds, ...patronIds]);
  const [, librarian, staff, patron] = staffIds;
  await replaceDemoData(supabaseStore(db), { patrons: [patron, ...patronIds], librarian, staff }, new Date());
  for (const row of profiles.filter((profile) => !keep.has(profile.id))) {
    const { error } = await db.auth.admin.deleteUser(row.id);
    if (error) throw error;
    console.info('Removed an old demo account.');
  }
  console.info(`Ready: four demo roles and ${patronIds.length} other patrons.`);
}

seedDemo().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
