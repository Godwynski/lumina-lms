import { buildDemoFixtures, type DemoIds } from './fixtures.ts';

type Row = Record<string, unknown>;
export type DemoStore = {
  clear(table: string): Promise<void>;
  insert(table: string, rows: Row[]): Promise<void>;
  /** Returns the new copy ids in the order given. */
  createCopies(rows: Row[]): Promise<string[]>;
  updateCopies(rows: { id: string; status: string; condition: string; created_at: string }[]): Promise<void>;
};

// Children before parents, so foreign keys never block a delete.
// Accounts, library cards, system settings and UI preferences are kept.
export const CLEARED_TABLES = [
  'audit_logs', 'notifications', 'attendance', 'attendance_archive', 'reservations', 'borrowing_records',
  'borrowing_records_archive', 'checkout_idempotency', 'return_idempotency', 'catalog_import_items',
  'catalog_import_jobs', 'book_copies', 'books', 'categories',
] as const;

/** Stops before any write when the database holds an account, or a register copy, that is not a demo one. */
export function assertDemoOnly(emails: (string | null)[], accessionNumbers: (string | null)[]) {
  // Demo copies are always numbered by the database; a register number means real books.
  const registered = accessionNumbers.filter((number) => number && !/^ACC-\d+$/.test(number));
  if (registered.length) throw new Error(`${registered.length} copies here have library accession numbers. Nothing was changed.`);
  const real = emails.filter((email) => !email || !/^demo\.[^@]+@alabang\.sti\.edu\.ph$/i.test(email));
  if (real.length) throw new Error(`${real.length} account(s) here are not demo accounts. Nothing was changed.`);
}

export async function replaceDemoData(store: DemoStore, ids: DemoIds, now: Date) {
  const data = buildDemoFixtures(ids, now);
  for (const table of CLEARED_TABLES) await store.clear(table);
  await store.insert('categories', data.categories);
  await store.insert('books', data.books);

  // The database numbers copies and records how each was acquired, so it also picks the ids.
  const created = await store.createCopies(data.copies.map(({ book_id, acquisition }) => ({ book_id, acquisition })));
  if (created.length !== data.copies.length) throw new Error('The database did not create every copy.');
  const realId = new Map(data.copies.map((copy, index) => [copy.id, created[index]]));
  await store.updateCopies(data.copies.map(({ id, status, condition, created_at }) => ({ id: realId.get(id)!, status, condition, created_at })));

  await store.insert('borrowing_records', data.borrows.map((row) => ({ ...row, book_copy_id: realId.get(row.book_copy_id) })));
  await store.insert('reservations', data.reservations.map((row) => ({ ...row, copy_id: row.copy_id && realId.get(row.copy_id) })));
  await store.insert('attendance', data.attendance);
  await store.insert('notifications', data.notifications);
  await store.insert('audit_logs', data.auditLogs.map((row) => ({ ...row, entity_id: realId.get(row.entity_id) ?? row.entity_id })));
  return data;
}
