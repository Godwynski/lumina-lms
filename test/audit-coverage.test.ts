// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockSupabaseClient, type MockSupabaseClientHelper } from './mocks/supabase';

// lib/audit runs for real; only the database, sign-in and mail boundaries are replaced.
const h = vi.hoisted(() => ({
  server: null as unknown as MockSupabaseClientHelper,
  admin: null as unknown as MockSupabaseClientHelper,
  getMe: vi.fn(), sendMail: vi.fn(), maintenance: vi.fn(), bulk: vi.fn(), fetchImage: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => h.server.client }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => h.admin.client }));
vi.mock('@/lib/supabase/safe', () => ({ createSafeClient: () => h.server.client }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); } }));
vi.mock('next/server', async () => ({
  ...(await vi.importActual<typeof import('next/server')>('next/server')),
  after: (callback: () => unknown) => Promise.resolve(callback()), connection: async () => undefined,
}));
vi.mock('@/lib/auth-helpers', async () => ({
  ...(await vi.importActual<typeof import('@/lib/auth-helpers')>('@/lib/auth-helpers')),
  getMe: h.getMe,
  assertRole: async () => { const me = await h.getMe(); if (me?.role !== 'librarian') throw new Error('Forbidden'); return me; },
}));
vi.mock('@/lib/notifications', () => ({ runMaintenanceTasks: h.maintenance, sendBulkNotifications: h.bulk, sendNotification: vi.fn() }));
vi.mock('@/lib/mail', () => ({ sendTestEmail: h.sendMail, sendOverdueEmail: h.sendMail, sendDueSoonEmail: h.sendMail }));
vi.mock('@/lib/library-card-assets.server', () => ({ ensureStaticLibraryCardAssets: async () => ({ studentId: '1', qrUrl: 'q', profileUrl: 'p' }) }));
vi.mock('@/lib/catalog-import-scheduler', () => ({ scheduleCatalogImport: vi.fn() }));
vi.mock('@/lib/fetch-image', () => ({ fetchImage: h.fetchImage }));

import { GET as callback } from '@/app/(auth)/callback/route';
import { GET as confirm } from '@/app/(auth)/confirm/route';
import { POST as bulk } from '@/app/api/notifications/bulk/route';
import { POST as maintenance } from '@/app/api/notifications/maintenance/route';
import { POST as testEmail } from '@/app/api/test-email/route';
import { POST as refreshCard } from '@/app/api/my-card/assets-refresh/route';
import { POST as importJobs } from '@/app/api/catalog/import-jobs/route';
import { GET as covers } from '@/app/api/catalog/export/covers/route';
import { GET as archive } from '@/app/api/admin/archive/route';
import { getBooksForExport, getCopyRecordsForExport, lookupAndImportISBN } from '@/lib/actions/catalog/import-export';
import { exportBorrowingHistory } from '@/lib/actions/history';
import { recordSignOut } from '@/lib/actions/sign-out';
import { createSafeAction } from '@/lib/actions/action-utils';
import { failedSignInLimiter } from '@/lib/audit-auth';
import { auditLogQuery } from '@/lib/audit-log-query';

const as = (role: string, status = 'ACTIVE') => h.getMe.mockResolvedValue({
  user: { id: 'user-1', email: 'a@b.test', user_metadata: {} }, role, supabase: h.server.client,
  profile: { id: 'user-1', role, status, email: 'a@b.test', full_name: 'A' },
  isStaff: role !== 'patron', isDeactivatedSA: false, hasPermission: () => true,
});
const entries = () => h.admin.getTableBuilder('audit_logs').insert.mock.calls.map(([row]) => row);
const post = (body: unknown) => new Request('http://localhost/api', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  h.server = createMockSupabaseClient();
  h.admin = createMockSupabaseClient();
  h.admin.setRpcResponse(null, null);
  failedSignInLimiter.reset();
  as('super_admin');
});

describe('signing in and out', () => {
  beforeEach(() => {
    h.server.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1', user_metadata: {} } }, error: null });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  const link = (query: string, ip = '10.0.0.1') => new NextRequest(`http://localhost/x?${query}`, { headers: { 'x-forwarded-for': ip } });

  it('records a Microsoft sign-in and an email-link sign-in', async () => {
    h.server.auth.exchangeCodeForSession = vi.fn().mockResolvedValue({ error: null });
    h.server.auth.verifyOtp = vi.fn().mockResolvedValue({ data: { user: { id: 'user-2' } }, error: null });
    await callback(link('code=abc'));
    await expect(confirm(link('token_hash=t&type=email'))).rejects.toThrow('NEXT_REDIRECT');
    expect(entries()).toEqual([
      expect.objectContaining({ admin_id: 'user-1', entity_type: 'profile', entity_id: 'user-1', action: 'login', details: { method: 'microsoft' } }),
      expect.objectContaining({ admin_id: 'user-2', entity_id: 'user-2', action: 'login', details: { method: 'email link' } }),
    ]);
  });

  it('records failed sign-ins without an account, once per attempt, and stops a flood from one address', async () => {
    h.server.auth.exchangeCodeForSession = vi.fn().mockResolvedValue({ error: { message: 'bad code' } });
    h.server.auth.verifyOtp = vi.fn().mockResolvedValue({ data: { user: null }, error: { message: 'expired' } });
    await callback(link('code=abc'));
    await callback(link('error_description=Denied'));
    await expect(confirm(link('token_hash=t&type=email'))).rejects.toThrow('NEXT_REDIRECT:/error');
    expect(entries().map((row) => [row.admin_id, row.entity_id, row.action, row.reason])).toEqual([
      [null, null, 'login_failed', 'Failed sign-in: bad code'],
      [null, null, 'login_failed', 'Failed sign-in: Denied'],
      [null, null, 'login_failed', 'Failed sign-in: expired'],
    ]);
    for (let i = 0; i < 20; i++) await callback(link('error=flood'));
    expect(entries()).toHaveLength(10);
    await callback(link('error=other', '10.0.0.2'));
    expect(entries()).toHaveLength(11);
    await callback(link('')); // no sign-in was attempted
    expect(entries()).toHaveLength(11);
  });

  it('records a sign-out, and nothing for a visitor', async () => {
    await recordSignOut();
    h.getMe.mockResolvedValue(null);
    await recordSignOut();
    expect(entries()).toEqual([expect.objectContaining({ admin_id: 'user-1', entity_id: 'user-1', action: 'logout' })]);
  });
});

describe('announcements, emails and manual jobs', () => {
  it('records what was sent and to whom, only when it was sent', async () => {
    h.server.setRpcResponse(12, null, 'send_bulk_notifications_by_target');
    await bulk(post({ target: 'students', title: 'Closed', content: 'On Friday' }));
    const id = '00000000-0000-4000-8000-000000000001';
    h.bulk.mockResolvedValueOnce({ success: true });
    await bulk(post({ userIds: [id], title: 'Hello', content: 'There' }));
    h.bulk.mockResolvedValueOnce({ success: false, error: 'down' });
    h.server.setRpcResponse(0, null, 'send_bulk_notifications_by_target');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await bulk(post({ userIds: [id], title: 'Hello', content: 'There' }))).status).toBe(500);
    expect((await bulk(post({ target: 'students', title: 'Closed', content: 'x' }))).status).toBe(400);
    as('patron');
    expect((await bulk(post({ target: 'students', title: 'Closed', content: 'x' }))).status).toBe(403);
    expect(entries()).toEqual([
      expect.objectContaining({ action: 'announcement_sent', details: { target: 'students', title: 'Closed', content: 'On Friday', count: 12 } }),
      expect.objectContaining({ action: 'announcement_sent', details: { userIds: [id], title: 'Hello', content: 'There', count: 1 } }),
    ]);
  });

  it('records test emails that were sent, manual maintenance, and a new card QR', async () => {
    h.sendMail.mockResolvedValueOnce({ success: true, messageId: 'm' }).mockResolvedValueOnce({ success: false, error: 'no' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await testEmail(post({ email: 'x@y.test', type: 'test' }));
    await testEmail(post({ email: 'x@y.test', type: 'test' }));
    h.maintenance.mockResolvedValueOnce({ overdue: 2 }).mockRejectedValueOnce(new Error('down'));
    await maintenance(post({}));
    await maintenance(post({}));
    as('patron');
    await refreshCard(post({}));
    expect(entries().map((row) => [row.action, row.details])).toEqual([
      ['test_email_sent', { to: 'x@y.test', type: 'test' }],
      ['maintenance_run', { results: { overdue: 2 } }],
      ['regenerate_card_qr', { student_user_id: 'user-1' }],
    ]);
  });

  it('records starting and retrying an ISBN import, not a failed start', async () => {
    const jobId = '00000000-0000-4000-8000-000000000002';
    await importJobs(post({ isbns: ['9780132350884', '9780132350884'], requestId: jobId }));
    await importJobs(post({ retryJobId: jobId }));
    h.server.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    await lookupAndImportISBN('9780132350884');
    h.admin.setRpcResponse(null, { message: 'down' });
    expect(await lookupAndImportISBN('9780132350884')).toMatchObject({ success: false });
    expect(entries().map((row) => [row.action, row.admin_id, row.details.isbns ?? row.details.jobId])).toEqual([
      ['isbn_import_started', 'user-1', ['9780132350884']],
      ['isbn_import_retried', 'user-1', jobId],
      ['isbn_import_started', 'user-1', ['9780132350884']],
    ]);
  });
});

describe('exports', () => {
  it('records the catalog, copy records, history, covers and archive backup, with the number of rows', async () => {
    as('librarian');
    h.server.setTableResponse('books', [{ id: 'b', title: 'T', cover_url: 'https://c.test/a.jpg', isbn: '1' }]);
    h.admin.setTableResponse('book_copies', [{ accession_number: '1', books: null, book_copy_lifecycle: null }]);
    h.fetchImage.mockResolvedValue({ buffer: Buffer.from('x'), contentType: 'image/png' });
    await getBooksForExport({ section: 'Reference' });
    await getCopyRecordsForExport();
    h.server.setRpcResponse([], null);
    expect((await exportBorrowingHistory({ scope: 'logs' })).success).toBe(true);
    expect((await covers(new Request('http://localhost'))).status).toBe(200);
    as('super_admin');
    h.server.setTableResponse('borrowing_records', []);
    h.server.setTableResponse('attendance', []);
    expect((await archive(new Request('http://localhost?before=2020-01-01'))).status).toBe(200);
    expect((await archive(new Request('http://localhost?before=2020-01-01&preview=true'))).status).toBe(200);
    expect(entries().map((row) => [row.action, row.details.rows])).toEqual([
      ['export_catalog', 1], ['export_copies', 1], ['export_history', 0], ['export_covers', 1], ['export_archive_backup', 0],
    ]);
    expect(entries()[0].details.filters).toEqual({ section: 'Reference' });
    expect(entries()[2].details.scope).toBe('logs');
  });

  it('records nothing for an export that is refused or fails', async () => {
    as('librarian');
    h.server.setTableResponse('books', null, { message: 'down' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(getBooksForExport()).rejects.toThrow('down');
    as('patron');
    await expect(getBooksForExport()).rejects.toThrow('Unauthorized');
    await expect(getCopyRecordsForExport()).rejects.toThrow('Forbidden');
    expect((await covers(new Request('http://localhost'))).status).toBe(403);
    expect(entries()).toEqual([]);
  });

  it('finds exports and sign-outs from the audit log filters', () => {
    const builder = h.server.getTableBuilder('audit_log_records');
    auditLogQuery(h.server.client as never, new URLSearchParams('actionType=export'));
    expect(builder.or).toHaveBeenLastCalledWith('action.ilike.export%,action.eq.report_generated');
    auditLogQuery(h.server.client as never, new URLSearchParams('actionType=login'));
    expect(builder.or).toHaveBeenLastCalledWith(expect.stringContaining('action.eq.logout'));
  });
});

describe('createSafeAction audit entries', () => {
  const run = (result: unknown) => createSafeAction(null, async () => result as never, { auditAction: 'cancel', auditEntity: 'reservation' })(undefined);

  it('saves an empty id, never a word the uuid column would reject', async () => {
    await run([{ success: true }, { reason: 'x' }]);
    await run([null, { reason: 'x' }]);
    await run({ id: 'id-1' });
    await run([{ id: 'id-1' }, { entityId: 'id-2', action: 'other' }]);
    expect(entries().map((row) => [row.entity_id, row.action])).toEqual([[null, 'cancel'], [null, 'cancel'], ['id-1', 'cancel'], ['id-2', 'other']]);
  });

  it('leaves out an entry the database already wrote', async () => {
    expect(await run([{ id: 'id-1' }, { recorded: true }])).toEqual({ success: true, data: { id: 'id-1' } });
    expect(entries()).toEqual([]);
  });
});
