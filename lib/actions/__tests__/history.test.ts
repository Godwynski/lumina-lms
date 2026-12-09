import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createMockSupabaseClient, createMockQueryBuilder } from '@/test/mocks/supabase';

const mockCreateClient = vi.fn();
const mockCreateAdminClient = vi.fn();
const mockGetMe = vi.fn();
const mockLogAuditActivity = vi.fn();
const mockRevalidatePath = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: (...args: unknown[]) => mockCreateClient(...args),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: (...args: unknown[]) => mockCreateAdminClient(...args),
}));

vi.mock('@/lib/auth-helpers', () => ({
  getMe: (...args: unknown[]) => mockGetMe(...args),
}));

vi.mock('@/lib/audit', () => ({
  logAuditActivity: (...args: unknown[]) => mockLogAuditActivity(...args),
}));

vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import { getBorrowingHistory, exportBorrowingHistory, settleBorrowingFine, getUserBorrowingHistory, getBorrowerDetails } from '@/lib/actions/history';

const VALID_RECORD_ID = '11111111-1111-4111-8111-111111111111';

function makeStaffContext(
  supabase: ReturnType<typeof createMockSupabaseClient>['client'],
  overrides: {
    id?: string;
    role?: 'super_admin' | 'librarian' | 'library_staff' | 'patron';
    isDeactivatedSA?: boolean;
    hasCirculationPerm?: boolean;
  } = {}
) {
  const role = overrides.role ?? 'librarian';
  const id = overrides.id ?? 'staff-1';
  const isDeactivatedSA = overrides.isDeactivatedSA ?? false;
  const hasCirculationPerm =
    overrides.hasCirculationPerm ?? (role === 'super_admin' || role === 'librarian' || role === 'library_staff');

  return {
    user: { id },
    profile: { id, role, status: isDeactivatedSA ? 'DEACTIVATED' : 'ACTIVE' },
    role,
    isStaff: role !== 'patron',
    isAdmin: role === 'super_admin',
    isDeactivatedSA,
    hasPermission: (perm: string) => {
      if (role === 'super_admin' || role === 'librarian') return true;
      return perm === 'manage_circulation' ? hasCirculationPerm : false;
    },
    supabase,
  };
}

describe('history server actions', () => {
  let supaMock: ReturnType<typeof createMockSupabaseClient>;
  let adminMock: ReturnType<typeof createMockSupabaseClient>;

  beforeEach(() => {
    vi.clearAllMocks();
    supaMock = createMockSupabaseClient();
    adminMock = createMockSupabaseClient();
    mockCreateClient.mockResolvedValue(supaMock.client);
    mockCreateAdminClient.mockReturnValue(adminMock.client);
    mockGetMe.mockResolvedValue(makeStaffContext(supaMock.client));
    mockLogAuditActivity.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('overdue fine calculation (via getBorrowingHistory and settleBorrowingFine)', () => {
    it('computes overdue days across Asia/Manila calendar day boundaries accurately', async () => {
      vi.useFakeTimers();
      // 2026-06-11T17:00:00Z = 2026-06-12 01:00:00 Asia/Manila
      vi.setSystemTime(new Date('2026-06-11T17:00:00Z'));

      supaMock.setRpcResponse(
        [
          {
            id: 'rec-manila-2d',
            book_copy_id: 'copy-1',
            user_id: 'user-1',
            status: 'OVERDUE',
            borrowed_at: '2026-06-01T00:00:00Z',
            // 2026-06-10T15:00:00Z = 2026-06-10 23:00:00 Asia/Manila -> 2 Manila calendar days overdue (June 10 -> June 12)
            due_date: '2026-06-10T15:00:00Z',
            returned_at: null,
            fine_amount: null,
            total_count: 2,
          },
          {
            id: 'rec-manila-1d',
            book_copy_id: 'copy-2',
            user_id: 'user-1',
            status: 'OVERDUE',
            borrowed_at: '2026-06-01T00:00:00Z',
            // 2026-06-10T16:30:00Z = 2026-06-11 00:30:00 Asia/Manila -> 1 Manila calendar day overdue (June 11 -> June 12)
            due_date: '2026-06-10T16:30:00Z',
            returned_at: null,
            fine_amount: null,
            total_count: 2,
          },
        ],
        null,
        'get_borrowing_history_v2'
      );

      const res = await getBorrowingHistory(null, 1, 10);
      expect(res.records[0].fine_amount).toBe(10); // 2 * 5
      expect(res.records[1].fine_amount).toBe(5); // 1 * 5
    });

    it('returns 0 for non-overdue active records and legacy closed RETURNED records with null fine_amount', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-10T04:00:00Z'));

      supaMock.setRpcResponse(
        [
          {
            id: 'rec-active-ok',
            book_copy_id: 'copy-1',
            user_id: 'user-1',
            status: 'ACTIVE',
            borrowed_at: '2026-06-01T00:00:00Z',
            due_date: '2026-06-15T00:00:00Z',
            returned_at: null,
            fine_amount: null,
            total_count: 2,
          },
          {
            id: 'rec-legacy-returned',
            book_copy_id: 'copy-2',
            user_id: 'user-1',
            status: 'RETURNED',
            borrowed_at: '2026-05-01T00:00:00Z',
            due_date: '2026-05-05T00:00:00Z',
            returned_at: '2026-05-10T00:00:00Z',
            fine_amount: null,
            total_count: 2,
          },
        ],
        null,
        'get_borrowing_history_v2'
      );

      const res = await getBorrowingHistory(null, 1, 10);
      expect(res.records[0].fine_amount).toBe(0);
      expect(res.records[1].fine_amount).toBe(0);
    });

    it('preserves snapshotted fine_amount when non-null', async () => {
      supaMock.setRpcResponse(
        [
          {
            id: 'rec-snap',
            book_copy_id: 'copy-1',
            user_id: 'user-1',
            status: 'RETURNED',
            borrowed_at: '2026-05-01T00:00:00Z',
            due_date: '2026-05-05T00:00:00Z',
            returned_at: '2026-05-09T00:00:00Z',
            fine_amount: '42.5',
            total_count: 1,
          },
        ],
        null,
        'get_borrowing_history_v2'
      );

      const res = await getBorrowingHistory(null, 1, 10);
      expect(res.records[0].fine_amount).toBe(42.5);
    });

    it('treats legacy closed RETURNED records with null fine_amount as 0 even with custom overdue_fine_per_day', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-13T04:00:00Z'));

      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-10T04:00:00Z',
        returned_at: '2026-06-13T04:00:00Z',
        status: 'RETURNED',
        fine_amount: null,
        fine_settled_at: null,
      });
      adminMock.setTableResponse('system_settings', { value: '12.5' });

      const res = await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'settle' });

      expect(res).toEqual({
        success: false,
        error: 'This record has no overdue penalty to settle.',
      });
    });
  });

  describe('getBorrowingHistory', () => {
    it('uses get_borrowing_history_v2 RPC with status filters, sanitized search, and copy_qr mapping', async () => {
      supaMock.setRpcResponse(
        [
          {
            id: 'rec-1',
            book_copy_id: 'copy-1',
            user_id: 'user-1',
            status: 'RETURNED',
            borrowed_at: '2026-06-01T00:00:00Z',
            due_date: '2026-06-08T00:00:00Z',
            returned_at: '2026-06-10T00:00:00Z',
            fine_amount: 10,
            fine_settled_at: '2026-06-10T01:00:00Z',
            fine_resolution: 'PAID',
            fine_remarks: 'Paid at desk',
            fine_settled_by: 'staff-1',
            borrow_condition: 'GOOD',
            return_condition: 'OTHER',
            return_condition_remarks: 'Coffee stain',
            copy_qr: 'QR-BOOK-001',
            total_count: '25',
            book_id: 'book-1',
            book_title: 'Noli Me Tangere',
            book_author: 'Jose Rizal',
            book_cover_url: 'https://example.com/cover.png',
            profile_id: 'user-1',
            profile_name: 'Maria Clara',
            profile_email: 'maria@example.edu',
            profile_student_id: '2024-0001',
          },
        ],
        null,
        'get_borrowing_history_v2'
      );

      for (const status of ['all', 'ACTIVE', 'OVERDUE', 'RETURNED', 'SETTLED'] as const) {
        await getBorrowingHistory('user-1', 2, 15, status, 'Noli (Me),:*\\"');
        expect(supaMock.rpc).toHaveBeenCalledWith('get_borrowing_history_v2', {
          p_user_id: 'user-1',
          p_page: 2,
          p_page_size: 15,
          p_status: status === 'all' ? null : status,
          // Passed as a parameter, so punctuation stays; only the LIKE escape character is escaped.
          p_search: 'Noli (Me),:*\\\\"',
        });
      }

      const result = await getBorrowingHistory('user-1', 1, 10, 'SETTLED');
      expect(result.totalCount).toBe(25);
      expect(result.records).toEqual([
        {
          id: 'rec-1',
          book_copy_id: 'copy-1',
          user_id: 'user-1',
          status: 'RETURNED',
          borrowed_at: '2026-06-01T00:00:00Z',
          due_date: '2026-06-08T00:00:00Z',
          returned_at: '2026-06-10T00:00:00Z',
          copy_qr: 'QR-BOOK-001',
          fine_amount: 10,
          fine_settled_at: '2026-06-10T01:00:00Z',
          fine_resolution: 'PAID',
          fine_remarks: 'Paid at desk',
          fine_settled_by: 'staff-1',
          // Recorded conditions pass through; a missing remark comes back as null.
          borrow_condition: 'GOOD',
          borrow_condition_remarks: null,
          return_condition: 'OTHER',
          return_condition_remarks: 'Coffee stain',
          books: {
            id: 'book-1',
            title: 'Noli Me Tangere',
            author: 'Jose Rizal',
            cover_url: 'https://example.com/cover.png',
          },
          profiles: {
            id: 'user-1',
            full_name: 'Maria Clara',
            email: 'maria@example.edu',
            student_id: '2024-0001',
          },
        },
      ]);
    });

    it('returns empty records and 0 totalCount when RPC returns empty array', async () => {
      supaMock.setRpcResponse([], null, 'get_borrowing_history_v2');
      const result = await getBorrowingHistory(null, 1, 10, 'all');
      expect(result).toEqual({ records: [], totalCount: 0 });
    });

    it('falls back to direct query when RPC returns an error, filtering status and computing fines', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-12T04:00:00Z')); // June 12 Manila

      supaMock.setRpcResponse(null, { message: 'function get_borrowing_history_v2 does not exist' }, 'get_borrowing_history_v2');
      supaMock.setTableResponse('profiles', [{ id: 'student-1' }]);
      supaMock.setTableResponse('books', [{ id: 'book-1' }]);
      supaMock.setTableResponse('book_copies', [{ id: 'copy-1' }]);
      supaMock.setTableResponse(
        'borrowing_records',
        [
          {
            id: 'rec-fallback-1',
            book_copy_id: 'copy-1',
            user_id: 'student-1',
            status: 'OVERDUE',
            borrowed_at: '2026-06-01T00:00:00Z',
            due_date: '2026-06-10T04:00:00Z', // 2 days overdue -> 10
            returned_at: null,
            fine_amount: null,
            fine_settled_at: null,
            book_copies: {
              qr_string: 'QR-FB-1',
              books: { id: 'book-1', title: 'El Filibusterismo', author: 'Jose Rizal', cover_url: null },
            },
            profiles: {
              id: 'student-1',
              full_name: 'Crisostomo Ibarra',
              email: 'ibarra@example.edu',
              student_id: '2024-0009',
            },
          },
        ],
        null,
        1
      );

      const result = await getBorrowingHistory(null, 1, 10, 'overdue', 'Ibarra');
      const borrowBuilder = supaMock.getTableBuilder('borrowing_records');

      expect(borrowBuilder.or).toHaveBeenCalledWith(expect.stringMatching(/status\.eq\.OVERDUE.*due_date\.lt\..*status\.eq\.RETURNED/));
      expect(borrowBuilder.or).toHaveBeenCalledWith('user_id.in.(student-1),book_copy_id.in.(copy-1)');
      expect(borrowBuilder.range).toHaveBeenCalledWith(0, 9);
      expect(result.totalCount).toBe(1);
      expect(result.records[0].copy_qr).toBe('QR-FB-1');
      expect(result.records[0].fine_amount).toBe(10);
      expect(result.records[0].books?.title).toBe('El Filibusterismo');
    });

    it('uses impossible uuid filter in fallback search when neither profiles nor books match', async () => {
      supaMock.setRpcResponse(null, { message: 'rpc failed' }, 'get_borrowing_history_v2');
      supaMock.setTableResponse('profiles', []);
      supaMock.setTableResponse('books', []);
      supaMock.setTableResponse('borrowing_records', [], null, 0);

      const res = await getBorrowingHistory(null, 1, 10, 'all', 'nonexistent');
      expect(supaMock.getTableBuilder('borrowing_records').eq).toHaveBeenCalledWith(
        'id',
        '00000000-0000-0000-0000-000000000000'
      );
      expect(res).toEqual({ records: [], totalCount: 0 });
    });

    it('asks for a narrower search when the fallback would match more than 200 copies', async () => {
      supaMock.setRpcResponse(null, { message: 'rpc failed' }, 'get_borrowing_history_v2');
      supaMock.setTableResponse('profiles', []);
      supaMock.setTableResponse('books', [{ id: 'b' }]);
      supaMock.setTableResponse('borrowing_records', [], null, 0);
      const copies = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `c${i}` }));
      supaMock.setTableResponse('book_copies', copies(200));
      expect(await getBorrowingHistory(null, 1, 10, 'all', 'the')).toEqual({ records: [], totalCount: 0 });
      supaMock.setTableResponse('book_copies', copies(201));
      await expect(getBorrowingHistory(null, 1, 10, 'all', 'the')).rejects.toThrow('Too many matches');
    });

    it('uses referencedTable search in fallback when userId is provided', async () => {
      supaMock.setRpcResponse(null, { message: 'rpc failed' }, 'get_borrowing_history_v2');
      supaMock.setTableResponse('borrowing_records', [], null, 0);

      await getBorrowingHistory('student-1', 1, 10, 'ACTIVE', 'Rizal*');
      const borrowBuilder = supaMock.getTableBuilder('borrowing_records');
      expect(borrowBuilder.eq).toHaveBeenCalledWith('user_id', 'student-1');
      expect(borrowBuilder.or).toHaveBeenCalledWith(
        'title.ilike.%Rizal_%,author.ilike.%Rizal_%',
        { referencedTable: 'book_copies.books' }
      );
    });

    it('propagates AbortError from RPC and DB errors from fallback', async () => {
      const abortErr = new DOMException('The operation was aborted', 'AbortError');
      supaMock.rpc.mockRejectedValueOnce(abortErr);

      await expect(getBorrowingHistory(null, 1, 10)).rejects.toThrow();
      expect(supaMock.from).not.toHaveBeenCalled();

      supaMock.setRpcResponse(null, { message: 'rpc failed' }, 'get_borrowing_history_v2');
      supaMock.setTableResponse('borrowing_records', null, { message: 'DB connection lost' }, null);

      await expect(getBorrowingHistory(null, 1, 10)).rejects.toEqual({ message: 'DB connection lost' });
    });
  });

  describe('settleBorrowingFine', () => {
    it('rejects unauthorized roles, deactivated SA, and invalid UUID', async () => {
      mockGetMe.mockResolvedValue(null);
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID })).toEqual({
        success: false,
        error: 'Authentication required',
      });

      mockGetMe.mockResolvedValue(makeStaffContext(supaMock.client, { role: 'patron' }));
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID })).toEqual({
        success: false,
        error: 'Unauthorized access',
      });

      mockGetMe.mockResolvedValue(
        makeStaffContext(supaMock.client, { role: 'library_staff', isDeactivatedSA: true })
      );
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID })).toEqual({
        success: false,
        error: 'Access denied: Staff account is currently deactivated.',
      });

      mockGetMe.mockResolvedValue(makeStaffContext(supaMock.client));
      const invalidUuidRes = await settleBorrowingFine({ recordId: 'not-a-uuid' });
      expect(invalidUuidRes.success).toBe(false);
      expect(invalidUuidRes.error).toBe('Validation failed');
    });

    it('rejects missing record, already settled record, and zero-fine record', async () => {
      adminMock.setTableResponse('borrowing_records', null);
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID })).toEqual({
        success: false,
        error: 'Borrowing record not found.',
      });

      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: '2026-06-05T00:00:00Z',
        status: 'RETURNED',
        fine_amount: 20,
        fine_settled_at: '2026-06-05T01:00:00Z',
      });
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID })).toEqual({
        success: false,
        error: 'Overdue penalty is already settled.',
      });

      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-10T00:00:00Z',
        returned_at: '2026-06-05T00:00:00Z',
        status: 'RETURNED',
        fine_amount: 0,
        fine_settled_at: null,
      });
      adminMock.setTableResponse('system_settings', { value: '5' });
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID })).toEqual({
        success: false,
        error: 'This record has no overdue penalty to settle.',
      });
    });

    it('mode settle: rejects unreturned book and settles returned late record with snapshotted fine', async () => {
      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: null,
        status: 'OVERDUE',
        fine_amount: null,
        fine_settled_at: null,
      });

      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'settle' })).toEqual({
        success: false,
        error: 'Book must be returned before settling the penalty.',
      });

      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: '2026-06-05T00:00:00Z',
        status: 'RETURNED',
        fine_amount: 35,
        fine_settled_at: null,
      });
      adminMock.setTableResponse('system_settings', { value: '5' });

      const res = await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'settle' });

      expect(res.success).toBe(true);
      expect(res.data).toEqual({
        id: VALID_RECORD_ID,
        fine_amount: 35,
        fine_settled_at: expect.any(String),
        fine_resolution: 'PAID',
        fine_remarks: null,
        fine_settled_by: 'staff-1',
      });
      const borrowBuilder = adminMock.getTableBuilder('borrowing_records');
      expect(borrowBuilder.update).toHaveBeenCalledWith(
        expect.objectContaining({
          fine_amount: 35,
          fine_settled_at: expect.any(String),
          fine_resolution: 'PAID',
          fine_remarks: null,
          fine_settled_by: 'staff-1',
          updated_at: expect.any(String),
        })
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith('/history');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/circulation');
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
    });

    it('mode return_and_settle: looks up QR, calls process_qr_return, settles fine, and handles missing copy or RPC error', async () => {
      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: null,
        status: 'OVERDUE',
        fine_amount: null,
        fine_settled_at: null,
      });

      // REQ008: no return without the book-condition check, and nothing is touched.
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'return_and_settle' })).toEqual({
        success: false,
        error: 'Check the book condition before confirming the return.',
      });
      expect(adminMock.rpc).not.toHaveBeenCalledWith('process_qr_return', expect.anything());
      // "Other" without a description is rejected by validation.
      const vague = await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'return_and_settle', condition: { condition: 'OTHER', remarks: ' ' } });
      expect(vague.success).toBe(false);
      expect(adminMock.rpc).not.toHaveBeenCalledWith('process_qr_return', expect.anything());

      const good = { condition: 'GOOD' as const };
      // Copy not found
      adminMock.setTableResponse('book_copies', null);
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'return_and_settle', condition: good })).toEqual({
        success: false,
        error: 'Book copy QR code not found.',
      });

      // RPC error
      adminMock.setTableResponse('book_copies', { qr_string: 'QR-COPY-1' });
      adminMock.setRpcResponse(null, { message: 'RPC failure' }, 'process_qr_return');
      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'return_and_settle', condition: good })).toEqual({
        success: false,
        error: 'RPC failure',
      });

      // Success
      adminMock.setRpcResponse(
        { ok: true, returned_at: '2026-06-06T00:00:00Z', fine_amount: 25 },
        null,
        'process_qr_return'
      );
      adminMock.setTableResponse('system_settings', { value: '5' });

      const res = await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'return_and_settle', condition: good });

      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_return', {
        p_librarian_id: 'staff-1',
        p_book_qr: 'QR-COPY-1',
        p_idempotency_key: null,
        p_preview_only: false,
      });
      expect(res.success).toBe(true);
      expect(res.data).toEqual({
        id: VALID_RECORD_ID,
        fine_amount: 25,
        fine_settled_at: expect.any(String),
        fine_resolution: 'PAID',
        fine_remarks: null,
        fine_settled_by: 'staff-1',
      });
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledWith(
        expect.objectContaining({
          fine_amount: 25,
          fine_settled_at: expect.any(String),
          fine_resolution: 'PAID',
          fine_settled_by: 'staff-1',
        })
      );
      // The return condition is saved on the record before the fine is settled.
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledWith({
        return_condition: 'GOOD',
        return_condition_remarks: null,
      });
      expect(mockRevalidatePath).toHaveBeenCalledWith('/history');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/circulation');
    });

    it('mode settle on a returned book does not need or write a condition', async () => {
      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: '2026-06-05T00:00:00Z',
        status: 'RETURNED',
        fine_amount: 20,
        fine_settled_at: null,
      });
      const res = await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'settle' });
      expect(res.success).toBe(true);
      expect(adminMock.rpc).not.toHaveBeenCalledWith('process_qr_return', expect.anything());
      expect(adminMock.getTableBuilder('borrowing_records').update).not.toHaveBeenCalledWith(
        expect.objectContaining({ return_condition: expect.anything() })
      );
    });

    it('mode return_only: rejects already returned, calls process_qr_return, saves only the return condition, and returns fine_settled_at: null', async () => {
      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: '2026-06-05T00:00:00Z',
        status: 'RETURNED',
        fine_amount: 20,
        fine_settled_at: null,
      });

      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'return_only' })).toEqual({
        success: false,
        error: 'Book is already returned.',
      });

      const selectBuilder = createMockQueryBuilder({
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: null,
        status: 'OVERDUE',
        fine_amount: null,
        fine_settled_at: null,
      });
      adminMock.from.mockImplementation((table: string) => {
        if (table === 'borrowing_records') return selectBuilder;
        return adminMock.getTableBuilder(table);
      });
      adminMock.setTableResponse('book_copies', { qr_string: 'QR-COPY-2' });
      adminMock.setRpcResponse(
        { ok: true, returned_at: '2026-06-06T00:00:00Z', fine_amount: 30 },
        null,
        'process_qr_return'
      );

      expect(await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'return_only' })).toEqual({
        success: false,
        error: 'Check the book condition before confirming the return.',
      });

      const res = await settleBorrowingFine({
        recordId: VALID_RECORD_ID,
        mode: 'return_only',
        condition: { condition: 'TORN', remarks: '  spine split  ' },
      });

      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_return', {
        p_librarian_id: 'staff-1',
        p_book_qr: 'QR-COPY-2',
        p_idempotency_key: null,
        p_preview_only: false,
      });
      expect(res).toEqual({
        success: true,
        data: {
          id: VALID_RECORD_ID,
          fine_amount: 30,
          fine_settled_at: null,
        },
      });
      // Only the condition is written: the fine stays receivable.
      expect(selectBuilder.update).toHaveBeenCalledTimes(1);
      expect(selectBuilder.update).toHaveBeenCalledWith({ return_condition: 'TORN', return_condition_remarks: 'spine split' });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockRevalidatePath).toHaveBeenCalledWith('/history');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/circulation');
    });

    it('supports CONDONED resolution with >= 5 char remarks and rejects missing/short/overlong remarks and missing circulation permission', async () => {
      // Condoned without remarks or < 5 non-whitespace chars rejected before DB lookup
      const noRemarks = await settleBorrowingFine({
        recordId: VALID_RECORD_ID,
        mode: 'settle',
        resolution: 'CONDONED',
      });
      expect(noRemarks.success).toBe(false);
      if (!noRemarks.success) {
        expect(noRemarks.error).toBe('Validation failed');
        expect(noRemarks.validationErrors?.remarks).toBeDefined();
      }

      const shortRemarks = await settleBorrowingFine({
        recordId: VALID_RECORD_ID,
        mode: 'settle',
        resolution: 'CONDONED',
        remarks: '  ok  ',
      });
      expect(shortRemarks.success).toBe(false);
      expect(shortRemarks.error).toBe('Validation failed');

      const tooLong = await settleBorrowingFine({
        recordId: VALID_RECORD_ID,
        mode: 'settle',
        resolution: 'PAID',
        remarks: 'x'.repeat(501),
      });
      expect(tooLong.success).toBe(false);
      expect(tooLong.error).toBe('Validation failed');

      // SA without manage_circulation denied
      mockGetMe.mockResolvedValueOnce(
        makeStaffContext(supaMock.client, { role: 'library_staff', hasCirculationPerm: false })
      );
      expect(
        await settleBorrowingFine({
          recordId: VALID_RECORD_ID,
          mode: 'settle',
          resolution: 'CONDONED',
          remarks: 'Valid waiver reason',
        })
      ).toEqual({
        success: false,
        error: 'Access denied: Missing required permission.',
      });

      // Valid CONDONED settlement
      adminMock.setTableResponse('borrowing_records', {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: '2026-06-05T00:00:00Z',
        status: 'RETURNED',
        fine_amount: 40,
        fine_settled_at: null,
      });
      adminMock.setTableResponse('system_settings', { value: '5' });

      const condonedRes = await settleBorrowingFine({
        recordId: VALID_RECORD_ID,
        mode: 'settle',
        resolution: 'CONDONED',
        remarks: '  Medical emergency excused by dean  ',
      });
      expect(condonedRes.success).toBe(true);
      expect(condonedRes.data).toEqual({
        id: VALID_RECORD_ID,
        fine_amount: 40,
        fine_settled_at: expect.any(String),
        fine_resolution: 'CONDONED',
        fine_remarks: 'Medical emergency excused by dean',
        fine_settled_by: 'staff-1',
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
    });

    it('lets only librarians and super admins condone; library staff can still mark a fine paid', async () => {
      const returnedLate = {
        id: VALID_RECORD_ID,
        book_copy_id: 'copy-1',
        due_date: '2026-06-01T00:00:00Z',
        returned_at: '2026-06-05T00:00:00Z',
        status: 'RETURNED',
        fine_amount: 40,
        fine_settled_at: null,
      };
      adminMock.setTableResponse('borrowing_records', returnedLate);
      adminMock.setTableResponse('system_settings', { value: '5' });

      // Library staff with circulation permission: condoning is refused before any lookup
      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { role: 'library_staff' }));
      const staffCondone = await settleBorrowingFine({
        recordId: VALID_RECORD_ID,
        mode: 'settle',
        resolution: 'CONDONED',
        remarks: 'Valid waiver reason',
      });
      expect(staffCondone.success).toBe(false);
      expect(staffCondone.error).toBe('Only librarians and super admins can condone a fine.');

      // Library staff can still record an in-person payment
      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { role: 'library_staff' }));
      const staffPaid = await settleBorrowingFine({ recordId: VALID_RECORD_ID, mode: 'settle', resolution: 'PAID' });
      expect(staffPaid.success).toBe(true);
      expect((staffPaid.data as { fine_resolution?: string } | undefined)?.fine_resolution).toBe('PAID');

      // Super admin may condone
      adminMock.setTableResponse('borrowing_records', returnedLate);
      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { role: 'super_admin' }));
      const saCondone = await settleBorrowingFine({
        recordId: VALID_RECORD_ID,
        mode: 'settle',
        resolution: 'CONDONED',
        remarks: 'Waived by the head librarian',
      });
      expect(saCondone.success).toBe(true);
      expect((saCondone.data as { fine_resolution?: string } | undefined)?.fine_resolution).toBe('CONDONED');
    });
  });

  describe('sort', () => {
    it('passes allowlisted p_sort and drops unknown values', async () => {
      supaMock.setRpcResponse([], null, 'get_borrowing_history_v2');
      await getBorrowingHistory(null, 1, 10, 'all', undefined, undefined, undefined, 'title_desc');
      expect(supaMock.rpc).toHaveBeenLastCalledWith('get_borrowing_history_v2', expect.objectContaining({ p_sort: 'title_desc' }));

      await getBorrowingHistory(null, 1, 10, 'all', undefined, undefined, undefined, 'id; drop');
      const params = supaMock.rpc.mock.calls.at(-1)?.[1] as Record<string, unknown>;
      expect(params).not.toHaveProperty('p_sort');
    });

    it('keeps date sorting on fallback and fails explicitly when a joined sort is unavailable', async () => {
      supaMock.setRpcResponse(null, { message: 'rpc failed' }, 'get_borrowing_history_v2');
      supaMock.setTableResponse('borrowing_records', [], null, 0);
      await getBorrowingHistory('stu-1', 2, 10, 'all', undefined, undefined, undefined, 'due_asc');
      const builder = supaMock.getTableBuilder('borrowing_records');
      expect(builder.order).toHaveBeenCalledWith('due_date', { ascending: true });
      expect(builder.range).toHaveBeenCalledWith(10, 19);
      await expect(getBorrowingHistory('stu-1', 1, 10, 'all', undefined, undefined, undefined, 'title_asc'))
        .rejects.toThrow('Unable to apply the selected borrowing history sort');
      expect(builder.range).toHaveBeenCalledTimes(1);
    });
  });

  describe('resolutionFilter & exportBorrowingHistory', () => {
    it('passes p_resolution to RPC and applies fine_resolution filter in fallback', async () => {
      supaMock.setRpcResponse([], null, 'get_borrowing_history_v2');
      await getBorrowingHistory(null, 1, 10, 'SETTLED', undefined, undefined, 'condoned');
      expect(supaMock.rpc).toHaveBeenCalledWith('get_borrowing_history_v2', {
        p_user_id: null,
        p_page: 1,
        p_page_size: 10,
        p_status: 'SETTLED',
        p_search: null,
        p_resolution: 'CONDONED',
      });

      supaMock.setRpcResponse(null, { message: 'rpc failed' }, 'get_borrowing_history_v2');
      supaMock.setTableResponse('borrowing_records', [], null, 0);
      await getBorrowingHistory('stu-1', 1, 10, 'SETTLED', undefined, undefined, 'paid');
      const borrowBuilder = supaMock.getTableBuilder('borrowing_records');
      expect(borrowBuilder.not).toHaveBeenCalledWith('fine_settled_at', 'is', null);
      expect(borrowBuilder.eq).toHaveBeenCalledWith('fine_resolution', 'PAID');
    });

    it('enforces patron scoping on exportBorrowingHistory and paginates all filtered pages for staff', async () => {
      // Patron requesting scope='logs' is forced to their own userId
      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { id: 'stu-42', role: 'patron' }));
      supaMock.setRpcResponse([], null, 'get_borrowing_history_v2');
      await exportBorrowingHistory({ status: 'SETTLED', resolution: 'PAID', scope: 'logs' });
      expect(supaMock.rpc).toHaveBeenCalledWith('get_borrowing_history_v2', {
        p_user_id: 'stu-42',
        p_page: 1,
        p_page_size: 1000,
        p_status: 'SETTLED',
        p_search: null,
        p_resolution: 'PAID',
      });

      // Staff requesting scope='logs' fetches multiple pages when totalCount > 1000
      supaMock.rpc
        .mockResolvedValueOnce({
          data: [{ id: 'r1', book_copy_id: 'c1', user_id: 'u1', status: 'OVERDUE', borrowed_at: '2026-01-01', due_date: '2026-01-02', returned_at: null, fine_amount: 10, total_count: 1001 }],
          error: null,
        })
        .mockResolvedValueOnce({
          data: [{ id: 'r2', book_copy_id: 'c2', user_id: 'u2', status: 'OVERDUE', borrowed_at: '2026-01-01', due_date: '2026-01-02', returned_at: null, fine_amount: 20, total_count: 1001 }],
          error: null,
        });
      const expRes = await exportBorrowingHistory({ status: 'OVERDUE', scope: 'logs' });
      expect(expRes.success).toBe(true);
      if (expRes.success) {
        expect(expRes.data.records.map((r) => r.id)).toEqual(['r1', 'r2']);
        expect(expRes.data.totalCount).toBe(1001);
      }
      expect(supaMock.rpc).toHaveBeenLastCalledWith('get_borrowing_history_v2', expect.objectContaining({ p_page: 2 }));
    });
  });

  describe('getUserBorrowingHistory (WP5 #9)', () => {
    it('passes a permitted sort to the paginated history RPC', async () => {
      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { id: 'lib-1', role: 'librarian' }));
      supaMock.setRpcResponse([], null, 'get_borrowing_history_v2');
      const result = await getUserBorrowingHistory({ userId: 'patron-1', page: 2, sort: 'due_desc' });
      expect(result.success).toBe(true);
      expect(supaMock.rpc).toHaveBeenCalledWith('get_borrowing_history_v2', expect.objectContaining({
        p_user_id: 'patron-1', p_page: 2, p_sort: 'due_desc',
      }));
    });

    it('rejects unsupported borrower history sorts before querying', async () => {
      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { id: 'lib-1', role: 'librarian' }));
      const result = await getUserBorrowingHistory({ userId: 'patron-1', sort: 'patron_asc' as 'title_asc' });
      expect(result.success).toBe(false);
      expect(supaMock.rpc).not.toHaveBeenCalled();
    });

    it('allows librarian and super_admin and denies library_staff and student', async () => {
      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { id: 'sa-1', role: 'library_staff' }));
      expect(await getUserBorrowingHistory({ userId: 'patron-1', page: 1 })).toEqual({
        success: false,
        error: 'Unauthorized access',
      });

      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { id: 'stu-1', role: 'patron' }));
      expect(await getUserBorrowingHistory({ userId: 'patron-1', page: 1 })).toEqual({
        success: false,
        error: 'Unauthorized access',
      });

      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { id: 'lib-1', role: 'librarian' }));
      supaMock.setRpcResponse(
        [
          {
            id: 'rec-1',
            book_copy_id: 'copy-1',
            user_id: 'patron-1',
            status: 'RETURNED',
            borrowed_at: '2026-10-01T00:00:00Z',
            due_date: '2026-10-15T00:00:00Z',
            returned_at: '2026-10-18T00:00:00Z',
            fine_amount: 15,
            fine_settled_at: '2026-10-18T01:00:00Z',
            fine_resolution: 'PAID',
            book_id: 'book-1',
            book_title: 'Clean Code',
            book_author: 'Robert Martin',
            total_count: 1,
          },
        ],
        null,
        'get_borrowing_history_v2'
      );

      const libRes = await getUserBorrowingHistory({ userId: 'patron-1', page: 2, pageSize: 10 });
      expect(libRes.success).toBe(true);
      if (libRes.success) {
        expect(libRes.data.totalCount).toBe(1);
        expect(libRes.data.records[0].books?.title).toBe('Clean Code');
        expect(libRes.data.records[0].fine_resolution).toBe('PAID');
      }
      expect(supaMock.rpc).toHaveBeenCalledWith('get_borrowing_history_v2', {
        p_user_id: 'patron-1',
        p_page: 2,
        p_page_size: 10,
        p_status: null,
        p_search: null,
      });
    });
  });

  describe('getBorrowerDetails (P4-HIS-002)', () => {
    const BORROWER = '22222222-2222-4222-8222-222222222222';

    it('returns contact fields, card number and a borrowing summary for circulation staff', async () => {
      const past = new Date(Date.now() - 3 * 864e5).toISOString();
      const future = new Date(Date.now() + 3 * 864e5).toISOString();
      supaMock.setTableResponse('profiles', { phone: '0917', department: 'BSIT' });
      supaMock.setTableResponse('library_cards', { card_number: 'LIB-001' });
      supaMock.setTableResponse('borrowing_records', [
        { status: 'ACTIVE', due_date: future, returned_at: null, fine_amount: null, fine_settled_at: null },
        { status: 'OVERDUE', due_date: past, returned_at: null, fine_amount: 15, fine_settled_at: null },
        { status: 'RETURNED', due_date: past, returned_at: past, fine_amount: 10, fine_settled_at: null },
      ]);

      const res = await getBorrowerDetails({ userId: BORROWER });
      expect(res).toEqual({
        success: true,
        data: { phone: '0917', department: 'BSIT', cardNumber: 'LIB-001', activeBorrows: 2, overdueBorrows: 1, unpaidFines: 25 },
      });
      expect(supaMock.getTableBuilder('borrowing_records').eq).toHaveBeenCalledWith('user_id', BORROWER);
    });

    it('rejects patrons and staff without circulation permission, and invalid ids', async () => {
      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { role: 'patron' }));
      expect((await getBorrowerDetails({ userId: BORROWER })).success).toBe(false);

      mockGetMe.mockResolvedValueOnce(makeStaffContext(supaMock.client, { role: 'library_staff', hasCirculationPerm: false }));
      expect((await getBorrowerDetails({ userId: BORROWER })).success).toBe(false);

      expect((await getBorrowerDetails({ userId: 'not-a-uuid' })).success).toBe(false);
    });
  });
});
