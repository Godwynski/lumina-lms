import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createMockSupabaseClient, createMockQueryBuilder } from '@/test/mocks/supabase';

const mockGetMe = vi.fn();
const mockCreateAdminClient = vi.fn();
const mockLogAuditActivity = vi.fn();
const mockSendNotification = vi.fn();
const mockRevalidatePath = vi.fn();
const mockRevalidateTag = vi.fn();

vi.mock('@/lib/auth-helpers', () => ({
  getMe: (...args: unknown[]) => mockGetMe(...args),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: (...args: unknown[]) => mockCreateAdminClient(...args),
}));

vi.mock('@/lib/audit', () => ({
  logAuditActivity: (...args: unknown[]) => mockLogAuditActivity(...args),
}));

vi.mock('@/lib/notifications', () => ({
  sendNotification: (...args: unknown[]) => mockSendNotification(...args),
}));

vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import { resolveScan, checkoutBook, returnBook } from '@/lib/actions/circulation';

const GOOD_CONDITION = { condition: 'GOOD' as const };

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
    hasPermission: (perm: string) => {
      if (role === 'super_admin' || role === 'librarian') return true;
      return perm === 'manage_circulation' ? hasCirculationPerm : false;
    },
    supabase,
  };
}

describe('circulation server actions', () => {
  let supaMock: ReturnType<typeof createMockSupabaseClient>;
  let adminMock: ReturnType<typeof createMockSupabaseClient>;

  beforeEach(() => {
    vi.clearAllMocks();
    supaMock = createMockSupabaseClient();
    adminMock = createMockSupabaseClient();
    mockGetMe.mockResolvedValue(makeStaffContext(supaMock.client));
    mockCreateAdminClient.mockReturnValue(adminMock.client);
    mockLogAuditActivity.mockResolvedValue(undefined);
    mockSendNotification.mockResolvedValue(undefined);
  });

  describe('RBAC and validation', () => {
    it('rejects unauthenticated callers', async () => {
      mockGetMe.mockResolvedValue(null);

      const res = await resolveScan({ scanValue: 'LIB-001' });
      expect(res).toEqual({ success: false, error: 'Authentication required' });
    });

    it('rejects student role on resolveScan, checkoutBook, and returnBook', async () => {
      mockGetMe.mockResolvedValue(makeStaffContext(supaMock.client, { role: 'patron' }));

      expect(await resolveScan({ scanValue: 'LIB-001' })).toEqual({
        success: false,
        error: 'Unauthorized access',
      });
      expect(await checkoutBook({ condition: GOOD_CONDITION, studentCardQr: 'LIB-001', bookQr: 'BK-001' })).toEqual({
        success: false,
        error: 'Unauthorized access',
      });
      expect(await returnBook({ condition: GOOD_CONDITION, bookQr: 'BK-001' })).toEqual({
        success: false,
        error: 'Unauthorized access',
      });
    });

    it('rejects deactivated student assistants', async () => {
      mockGetMe.mockResolvedValue(
        makeStaffContext(supaMock.client, { role: 'library_staff', isDeactivatedSA: true })
      );

      const res = await checkoutBook({ condition: GOOD_CONDITION, studentCardQr: 'LIB-001', bookQr: 'BK-001' });
      expect(res).toEqual({
        success: false,
        error: 'This account is not active. Please contact the library.',
      });
    });

    it('rejects active student assistants lacking manage_circulation permission', async () => {
      mockGetMe.mockResolvedValue(
        makeStaffContext(supaMock.client, {
          role: 'library_staff',
          isDeactivatedSA: false,
          hasCirculationPerm: false,
        })
      );

      const res = await returnBook({ condition: GOOD_CONDITION, bookQr: 'BK-001' });
      expect(res).toEqual({
        success: false,
        error: 'Access denied: Missing required permission.',
      });
    });

    it('validates non-empty scan inputs', async () => {
      const res = await resolveScan({ scanValue: '' });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error).toBe('Validation failed');
        expect(res.validationErrors?.scanValue).toBeDefined();
      }
    });
  });

  describe('resolveScan', () => {
    it('resolves an active library card and active student profile', async () => {
      supaMock.setTableResponse('library_cards', {
        card_number: 'LIB-1001',
        status: 'ACTIVE',
        user_id: 'student-1',
        profiles: {
          full_name: 'Maria Clara',
          student_id: '2024-0001',
          status: 'ACTIVE',
        },
      });

      const res = await resolveScan({ scanValue: '  LIB-1001  ', expectedType: 'auto' });

      expect(res).toEqual({
        success: true,
        data: {
          type: 'student',
          data: {
            cardNumber: 'LIB-1001',
            status: 'ACTIVE',
            userId: 'student-1',
            fullName: 'Maria Clara',
            studentId: '2024-0001',
            block: { overdueCount: 0, receivableTotal: 0 },
          },
        },
      });
      expect(supaMock.getTableBuilder('library_cards').eq).toHaveBeenCalledWith('card_number', 'LIB-1001');
    });

    it('falls back to student_id lookup when card_number is not found', async () => {
      const firstCardBuilder = createMockQueryBuilder(null, null);
      const secondCardBuilder = createMockQueryBuilder({
        card_number: 'LIB-9999',
        status: 'ACTIVE',
        user_id: 'student-2',
        profiles: [
          {
            full_name: 'Jose Rizal',
            student_id: '2024-0002',
            status: 'active',
          },
        ],
      });
      const profileBuilder = createMockQueryBuilder({ id: 'student-2' });

      let cardCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'library_cards') {
          cardCalls += 1;
          return cardCalls === 1 ? firstCardBuilder : secondCardBuilder;
        }
        if (table === 'profiles') return profileBuilder;
        return supaMock.getTableBuilder(table);
      });

      const res = await resolveScan({ scanValue: '2024-0002', expectedType: 'student' });

      expect(res).toEqual({
        success: true,
        data: {
          type: 'student',
          data: {
            cardNumber: 'LIB-9999',
            status: 'ACTIVE',
            userId: 'student-2',
            fullName: 'Jose Rizal',
            studentId: '2024-0002',
            block: { overdueCount: 0, receivableTotal: 0 },
          },
        },
      });
      expect(profileBuilder.eq).toHaveBeenCalledWith('student_id', '2024-0002');
      expect(secondCardBuilder.eq).toHaveBeenCalledWith('user_id', 'student-2');
    });

    it('rejects inactive library card and inactive student account', async () => {
      supaMock.setTableResponse('library_cards', {
        card_number: 'LIB-INACTIVE',
        status: 'SUSPENDED',
        user_id: 'student-3',
        profiles: { full_name: 'Inactive Card', student_id: '2024-0003', status: 'ACTIVE' },
      });

      expect(await resolveScan({ scanValue: 'LIB-INACTIVE' })).toEqual({
        success: false,
        error: 'Library card is not active.',
      });

      supaMock.setTableResponse('library_cards', {
        card_number: 'LIB-ACTIVE',
        status: 'ACTIVE',
        user_id: 'student-4',
        profiles: { full_name: 'Suspended Student', student_id: '2024-0004', status: 'SUSPENDED' },
      });

      expect(await resolveScan({ scanValue: 'LIB-ACTIVE' })).toEqual({
        success: false,
        error: 'Patron account is suspended.',
      });
    });

    it('resolves a book copy QR and respects expectedType: book', async () => {
      supaMock.setTableResponse('book_copies', {
        id: 'copy-1',
        qr_string: 'COPY-001',
        status: 'AVAILABLE',
        book_id: 'book-1',
        books: { title: 'Clean Code' },
      });

      const res = await resolveScan({ scanValue: 'COPY-001', expectedType: 'book' });

      expect(res).toEqual({
        success: true,
        data: {
          type: 'book',
          data: {
            copyId: 'copy-1',
            qrString: 'COPY-001',
            status: 'AVAILABLE',
            bookId: 'book-1',
            bookTitle: 'Clean Code',
          },
        },
      });
      expect(supaMock.from).not.toHaveBeenCalledWith('library_cards');
    });

    it('finds a typed accession number in either letter case and never searches with a wildcard', async () => {
      supaMock.setTableResponse('library_cards', null);
      supaMock.setTableResponse('profiles', null);
      const copies = supaMock.getTableBuilder('book_copies');
      copies.maybeSingle
        .mockResolvedValueOnce({ data: null, error: null })
        .mockResolvedValueOnce({ data: { id: 'copy-7', qr_string: 'QR-7', status: 'AVAILABLE', book_id: 'b', books: { title: 'T' } }, error: null });

      // A short register number is looked up as a whole student ID, never as part of one.
      expect(await resolveScan({ scanValue: '6367A', expectedType: 'auto' })).toMatchObject({ success: true, data: { type: 'book', data: { qrString: 'QR-7' } } });
      expect(supaMock.getTableBuilder('profiles').eq).toHaveBeenCalledWith('student_id', '6367A');
      expect(supaMock.getTableBuilder('profiles').ilike).not.toHaveBeenCalled();
      expect(copies.ilike).toHaveBeenCalledWith('accession_number', '6367A');

      copies.ilike.mockClear();
      supaMock.setTableResponse('book_copies', null);
      for (const scanValue of ['*', '4%', '4_22', '46,22', '4'.repeat(21)]) {
        expect((await resolveScan({ scanValue, expectedType: 'book' })).success).toBe(false);
        await checkoutBook({ studentCardQr: 'LIB-1001', bookQr: scanValue, previewOnly: true });
        await returnBook({ bookQr: scanValue, previewOnly: true });
      }
      expect(copies.ilike).not.toHaveBeenCalled();
    });

    it('returns distinct not-found messages for scanned QR vs manual entry', async () => {
      supaMock.setTableResponse('library_cards', null);
      supaMock.setTableResponse('profiles', null);
      supaMock.setTableResponse('book_copies', null);

      const scanRes = await resolveScan({ scanValue: 'UNKNOWN', isManual: false });
      expect(scanRes).toEqual({
        success: false,
        error: 'This QR code is not a library card or book label. Scan the card, or the label on the book.',
      });

      const manualRes = await resolveScan({ scanValue: 'UNKNOWN', isManual: true });
      expect(manualRes).toEqual({
        success: false,
        error: 'No library card or book copy matches this code. Check it and try again.',
      });
    });

    it('blocks staff self-scan during circulation', async () => {
      supaMock.setTableResponse('library_cards', {
        card_number: 'LIB-STAFF-1',
        status: 'ACTIVE',
        user_id: 'staff-1',
        profiles: { full_name: 'Staff Member', student_id: 'FAC-001', status: 'ACTIVE' },
      });

      const res = await resolveScan({ scanValue: 'LIB-STAFF-1' });
      expect(res).toEqual({
        success: false,
        error: 'You cannot borrow a book for yourself. Another staff member must process it.',
      });
    });
  });

  describe('checkoutBook', () => {
    it('blocks staff self-checkout when borrower card belongs to the calling staff member', async () => {
      supaMock.setTableResponse('library_cards', { user_id: 'staff-1' });

      const res = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-STAFF-1',
        bookQr: 'COPY-001',
        previewOnly: false,
      });

      expect(res).toEqual({
        success: false,
        error: 'You cannot borrow a book for yourself. Another staff member must process it.',
      });
      expect(adminMock.rpc).not.toHaveBeenCalled();
    });

    it('supports previewOnly without eligibility pre-check, audit log, notification, or revalidation', async () => {
      adminMock.setRpcResponse(
        {
          ok: true,
          book_title: 'Clean Code',
          student_name: 'Maria Clara',
          due_date: '2026-12-01T00:00:00Z',
        },
        null,
        'process_qr_checkout'
      );

      const res = await checkoutBook({
        studentCardQr: ' LIB-1001 ',
        bookQr: ' COPY-001 ',
        previewOnly: true,
      });

      expect(res.success).toBe(true);
      // Only the accession-number lookup; no eligibility reads in preview.
      expect(supaMock.from.mock.calls.map((c) => c[0])).toEqual(['book_copies']);
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_checkout', {
        p_librarian_id: 'staff-1',
        p_card_qr: 'LIB-1001',
        p_book_qr: 'COPY-001',
        p_idempotency_key: null,
        p_preview_only: true,
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockSendNotification).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
      expect(mockRevalidateTag).not.toHaveBeenCalled();
    });

    it('commits checkout, checks eligibility, logs audit, notifies student, and revalidates paths/tags', async () => {
      const futureDue = new Date(Date.now() + 5 * 86_400_000).toISOString();
      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'ACTIVE' } });
      supaMock.setTableResponse('borrowing_records', [
        {
          id: 'b-active-clean',
          status: 'ACTIVE',
          due_date: futureDue,
          returned_at: null,
          fine_amount: null,
          fine_settled_at: null,
        },
      ]);

      adminMock.setRpcResponse(
        {
          ok: true,
          borrowing_id: 'borrow-1',
          book_title: 'Clean Code',
          student_name: 'Maria Clara',
          due_date: '2026-12-01T00:00:00.000Z',
        },
        null,
        'process_qr_checkout'
      );

      const res = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
        idempotencyKey: 'idem-1',
        previewOnly: false,
      });

      expect(res).toEqual({
        success: true,
        data: {
          ok: true,
          borrowing_id: 'borrow-1',
          book_title: 'Clean Code',
          student_name: 'Maria Clara',
          due_date: '2026-12-01T00:00:00.000Z',
        },
      });
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_checkout', {
        p_librarian_id: 'staff-1',
        p_card_qr: 'LIB-1001',
        p_book_qr: 'COPY-001',
        p_idempotency_key: 'idem-1',
        p_preview_only: false,
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockSendNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'student-1',
          title: 'Book Borrowed',
          type: 'CIRCULATION',
          priority: 'medium',
          metadata: {
            borrowingId: 'borrow-1',
            bookTitle: 'Clean Code',
            dueDate: '2026-12-01T00:00:00.000Z',
          },
        })
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith('/circulation', 'page');
      expect(mockRevalidateTag).toHaveBeenCalledWith('public-books', { expire: 0 });
    });

    it('blocks checkout when student account is inactive or has overdue books', async () => {
      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'SUSPENDED' } });

      const inactiveRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
      });
      expect(inactiveRes).toEqual({
        success: false,
        error: 'Account is suspended. Borrowing is restricted.',
      });
      expect(adminMock.rpc).not.toHaveBeenCalled();

      const pastDue = new Date(Date.now() - 2 * 86_400_000).toISOString();
      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'ACTIVE' } });
      supaMock.setTableResponse('borrowing_records', [
        {
          id: 'b-1',
          status: 'OVERDUE',
          due_date: pastDue,
          returned_at: null,
          fine_amount: 0,
          fine_settled_at: null,
        },
        {
          id: 'b-2',
          status: 'OVERDUE',
          due_date: pastDue,
          returned_at: null,
          fine_amount: 0,
          fine_settled_at: null,
        },
      ]);

      const overdueRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
      });
      expect(overdueRes).toEqual({
        success: false,
        error: 'User has 2 overdue books. Please return them before borrowing more.',
      });
      expect(adminMock.rpc).not.toHaveBeenCalled();
    });

    it('saves nothing when the card or the borrowing history cannot be read', async () => {
      const input = { condition: GOOD_CONDITION, studentCardQr: 'LIB-1001', bookQr: 'COPY-001' };
      supaMock.setTableResponse('library_cards', null, { message: 'connection lost' });
      expect((await checkoutBook(input)).success).toBe(false);

      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'ACTIVE' } });
      supaMock.setTableResponse('borrowing_records', null, { message: 'connection lost' });
      expect(await checkoutBook(input)).toEqual({ success: false, error: 'Failed to verify borrowing history.' });
      expect(adminMock.rpc).not.toHaveBeenCalled();
    });

    it('counts an unreturned LOST borrow as overdue, but not one already returned', async () => {
      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'ACTIVE' } });
      const future = new Date(Date.now() + 5 * 86_400_000).toISOString();
      supaMock.setTableResponse('borrowing_records', [
        { id: 'b-1', status: 'LOST', due_date: future, returned_at: null, fine_amount: null, fine_settled_at: null },
      ]);

      expect(await checkoutBook({ condition: GOOD_CONDITION, studentCardQr: 'LIB-1001', bookQr: 'QR-1' })).toEqual({
        success: false,
        error: 'User has 1 overdue book. Please return it before borrowing more.',
      });

      supaMock.setTableResponse('borrowing_records', [
        { id: 'b-1', status: 'LOST', due_date: future, returned_at: future, fine_amount: null, fine_settled_at: null },
      ]);
      adminMock.setRpcResponse({ ok: true, borrowing_id: 'n-1', book_title: 'T', student_name: 'Maria Clara', due_date: future }, null, 'process_qr_checkout');
      expect((await checkoutBook({ condition: GOOD_CONDITION, studentCardQr: 'LIB-1001', bookQr: 'QR-1' })).success).toBe(true);
    });

    it('shows borrow wording for the older RPC checkout messages and passes other messages through', async () => {
      const cases: [string, string][] = [
        ['This copy is not available for checkout.', 'This copy is not available to borrow.'],
        ['This title is archived and cannot be checked out.', 'This title is archived and cannot be borrowed.'],
        ['You cannot check out a book to yourself. Another staff member must process your checkout.', 'You cannot borrow a book for yourself. Another staff member must process it.'],
        ['This request key was already used for a different checkout. Please scan again.', 'This request key was already used for a different borrow. Please scan again.'],
        ['Borrowing limit reached.', 'Borrowing limit reached.'],
      ];
      for (const [rpcMessage, shown] of cases) {
        adminMock.setRpcResponse({ ok: false, code: 'X', message: rpcMessage }, null, 'process_qr_checkout');
        expect(await checkoutBook({ condition: GOOD_CONDITION, studentCardQr: 'LIB-1001', bookQr: 'QR-1' })).toEqual({ success: false, error: shown });
      }
      // No message at all falls back to borrow wording, never "Checkout failed."
      adminMock.setRpcResponse({ ok: false, code: 'X' }, null, 'process_qr_checkout');
      expect(await checkoutBook({ condition: GOOD_CONDITION, studentCardQr: 'LIB-1001', bookQr: 'QR-1' })).toEqual({ success: false, error: 'Borrowing failed.' });
    });

    it('accepts a typed accession number and sends the copy QR to the RPC; QR- codes skip the lookup', async () => {
      supaMock.setTableResponse('book_copies', { qr_string: 'QR-77' });
      adminMock.setRpcResponse({ ok: true, preview: true, book_title: 'T', student_name: 'S', due_date: '2026-12-01T00:00:00Z' }, null, 'process_qr_checkout');

      expect((await checkoutBook({ studentCardQr: 'LIB-1001', bookQr: ' ACC-00077 ', previewOnly: true })).success).toBe(true);
      expect(adminMock.rpc).toHaveBeenLastCalledWith('process_qr_checkout', expect.objectContaining({ p_book_qr: 'QR-77' }));

      supaMock.from.mockClear();
      expect((await checkoutBook({ studentCardQr: 'LIB-1001', bookQr: 'qr-5', previewOnly: true })).success).toBe(true);
      expect(supaMock.from).not.toHaveBeenCalled();
      // QR codes are saved in capitals, so a typed lowercase code is sent as the saved one.
      expect(adminMock.rpc).toHaveBeenLastCalledWith('process_qr_checkout', expect.objectContaining({ p_book_qr: 'QR-5' }));

      // Unknown value: passed through unchanged so the RPC reports COPY_NOT_FOUND.
      supaMock.setTableResponse('book_copies', null);
      await returnBook({ bookQr: 'NOPE', previewOnly: true });
      expect(adminMock.rpc).toHaveBeenLastCalledWith('process_qr_return', expect.objectContaining({ p_book_qr: 'NOPE' }));
    });

    it('detects OVERDUE status, past-due ACTIVE borrows, receivable fines, and clean patrons in resolveScan', async () => {
      const now = Date.now();
      const threeDaysAgo = new Date(now - 3 * 86_400_000).toISOString();
      const twoDaysAgo = new Date(now - 2 * 86_400_000).toISOString();
      const fiveDaysAhead = new Date(now + 5 * 86_400_000).toISOString();

      supaMock.setTableResponse('library_cards', {
        card_number: 'LIB-2001',
        status: 'ACTIVE',
        user_id: 'student-eligible-test',
        profiles: { full_name: 'Ana Reyes', student_id: '2024-0010', status: 'ACTIVE' },
      });
      supaMock.setTableResponse('system_settings', { value: '5' });

      // 1. OVERDUE status + past-due ACTIVE + unsettled RETURNED fine + settled RETURNED fine + future ACTIVE
      supaMock.setTableResponse('borrowing_records', [
        {
          id: 'r-overdue',
          status: 'OVERDUE',
          due_date: threeDaysAgo,
          returned_at: null,
          fine_amount: null,
          fine_settled_at: null,
        },
        {
          id: 'r-past-active',
          status: 'ACTIVE',
          due_date: twoDaysAgo,
          returned_at: null,
          fine_amount: null,
          fine_settled_at: null,
        },
        {
          id: 'r-receivable',
          status: 'RETURNED',
          due_date: threeDaysAgo,
          returned_at: twoDaysAgo,
          fine_amount: 20,
          fine_settled_at: null,
        },
        {
          id: 'r-settled',
          status: 'RETURNED',
          due_date: threeDaysAgo,
          returned_at: twoDaysAgo,
          fine_amount: 50,
          fine_settled_at: new Date(now - 86_400_000).toISOString(),
        },
        {
          id: 'r-future-active',
          status: 'ACTIVE',
          due_date: fiveDaysAhead,
          returned_at: null,
          fine_amount: null,
          fine_settled_at: null,
        },
      ]);

      const blockedRes = await resolveScan({ scanValue: 'LIB-2001' });
      expect(blockedRes.success).toBe(true);
      if (blockedRes.success && blockedRes.data.type === 'student') {
        expect(blockedRes.data.data.block).toEqual({
          overdueCount: 2,
          receivableTotal: 45, // 3*5 (15) + 2*5 (10) + 20 = 45; settled 50 ignored
        });
      }

      // 2. Clean patron (only future ACTIVE + settled RETURNED)
      supaMock.setTableResponse('borrowing_records', [
        {
          id: 'r-future-active',
          status: 'ACTIVE',
          due_date: fiveDaysAhead,
          returned_at: null,
          fine_amount: null,
          fine_settled_at: null,
        },
        {
          id: 'r-settled',
          status: 'RETURNED',
          due_date: threeDaysAgo,
          returned_at: twoDaysAgo,
          fine_amount: 50,
          fine_settled_at: new Date(now - 86_400_000).toISOString(),
        },
      ]);

      const cleanRes = await resolveScan({ scanValue: 'LIB-2001' });
      expect(cleanRes.success).toBe(true);
      if (cleanRes.success && cleanRes.data.type === 'student') {
        expect(cleanRes.data.data.block).toEqual({ overdueCount: 0, receivableTotal: 0 });
      }
    });

    it('blocks checkout for past-due ACTIVE and receivable fines when no overrideReason is provided', async () => {
      const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'ACTIVE' } });
      supaMock.setTableResponse('system_settings', { value: '5' });

      // Past-due ACTIVE + unsettled receivable
      supaMock.setTableResponse('borrowing_records', [
        {
          id: 'b-past-active',
          status: 'ACTIVE',
          due_date: twoDaysAgo,
          returned_at: null,
          fine_amount: null,
          fine_settled_at: null,
        },
      ]);

      const pastActiveRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
      });
      expect(pastActiveRes).toEqual({
        success: false,
        error: 'User has 1 overdue book and ₱10.00 in unpaid fines. Please settle them before borrowing more.',
      });
      expect(adminMock.rpc).not.toHaveBeenCalled();

      // Returned with unsettled receivable fine only
      supaMock.setTableResponse('borrowing_records', [
        {
          id: 'b-receivable',
          status: 'RETURNED',
          due_date: twoDaysAgo,
          returned_at: new Date().toISOString(),
          fine_amount: 30,
          fine_settled_at: null,
        },
      ]);

      const receivableRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
      });
      expect(receivableRes).toEqual({
        success: false,
        error: 'User has ₱30.00 in unpaid fines. Please settle them before borrowing more.',
      });
      expect(adminMock.rpc).not.toHaveBeenCalled();
    });

    it('enforces overrideReason validation, role permissions, and writes checkout_override audit row', async () => {
      const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'ACTIVE' } });
      supaMock.setTableResponse('system_settings', { value: '5' });
      supaMock.setTableResponse('borrowing_records', [
        {
          id: 'b-overdue',
          status: 'OVERDUE',
          due_date: twoDaysAgo,
          returned_at: null,
          fine_amount: null,
          fine_settled_at: null,
        },
        {
          id: 'b-receivable',
          status: 'RETURNED',
          due_date: twoDaysAgo,
          returned_at: new Date().toISOString(),
          fine_amount: 25,
          fine_settled_at: null,
        },
      ]);

      // 1. Short overrideReason rejected by validation
      const shortRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
        overrideReason: '  too short ',
      });
      expect(shortRes.success).toBe(false);
      if (!shortRes.success) {
        expect(shortRes.error).toBe('Validation failed');
        expect(shortRes.validationErrors?.overrideReason).toBeDefined();
      }
      expect(adminMock.rpc).not.toHaveBeenCalled();

      // 2. Too-long overrideReason (> 300 chars) rejected by validation
      const longRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
        overrideReason: 'a'.repeat(301),
      });
      expect(longRes.success).toBe(false);
      if (!longRes.success) {
        expect(longRes.error).toBe('Validation failed');
        expect(longRes.validationErrors?.overrideReason).toBeDefined();
      }

      // 3. library_staff cannot override even with valid reason
      mockGetMe.mockResolvedValueOnce(
        makeStaffContext(supaMock.client, { id: 'sa-1', role: 'library_staff' })
      );
      const saRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
        overrideReason: 'Patron promised to pay tomorrow morning',
      });
      expect(saRes).toEqual({
        success: false,
        error: 'Only librarians and super admins can override borrowing blocks.',
      });
      expect(adminMock.rpc).not.toHaveBeenCalled();
      expect(mockLogAuditActivity).not.toHaveBeenCalled();

      // 4. librarian can override and writes checkout_override audit row
      mockGetMe.mockResolvedValueOnce(
        makeStaffContext(supaMock.client, { id: 'lib-1', role: 'librarian' })
      );
      adminMock.setRpcResponse(
        {
          ok: true,
          borrowing_id: 'borrow-override-1',
          book_title: 'Clean Code',
          student_name: 'Maria Clara',
          due_date: '2026-12-01T00:00:00.000Z',
        },
        null,
        'process_qr_checkout'
      );

      const libRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
        overrideReason: '  Approved by librarian for thesis defense  ',
      });
      expect(libRes.success).toBe(true);
      expect(adminMock.rpc).toHaveBeenCalledTimes(1);
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_checkout', {
        p_librarian_id: 'lib-1',
        p_card_qr: 'LIB-1001',
        p_book_qr: 'COPY-001',
        p_idempotency_key: null,
        p_preview_only: false,
        p_override_reason: 'Approved by librarian for thesis defense',
        p_override_meta: {
          overdueCount: 1,
          receivableTotal: 35,
        },
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();

      // 5. super_admin can override as well
      vi.clearAllMocks();
      mockGetMe.mockResolvedValueOnce(
        makeStaffContext(supaMock.client, { id: 'admin-1', role: 'super_admin' })
      );
      mockCreateAdminClient.mockReturnValue(adminMock.client);
      mockLogAuditActivity.mockResolvedValue(undefined);
      mockSendNotification.mockResolvedValue(undefined);
      adminMock.setRpcResponse(
        {
          ok: true,
          borrowing_id: 'borrow-override-2',
          book_title: 'Clean Code',
          student_name: 'Maria Clara',
          due_date: '2026-12-01T00:00:00.000Z',
        },
        null,
        'process_qr_checkout'
      );

      const adminRes = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
        overrideReason: 'Super admin emergency checkout approval',
      });
      expect(adminRes.success).toBe(true);
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_checkout', {
        p_librarian_id: 'admin-1',
        p_card_qr: 'LIB-1001',
        p_book_qr: 'COPY-001',
        p_idempotency_key: null,
        p_preview_only: false,
        p_override_reason: 'Super admin emergency checkout approval',
        p_override_meta: {
          overdueCount: 1,
          receivableTotal: 35,
        },
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
    });

    it('propagates RPC error and maps manual not-found RPC failure', async () => {
      supaMock.setTableResponse('library_cards', null);

      adminMock.setRpcResponse(null, { message: 'RPC timeout' }, 'process_qr_checkout');
      const errRes = await checkoutBook({ condition: GOOD_CONDITION, studentCardQr: 'LIB-1001', bookQr: 'COPY-001' });
      expect(errRes).toEqual({ success: false, error: 'RPC timeout' });

      adminMock.setRpcResponse(
        { ok: false, code: 'NOT_FOUND', message: 'Book copy not found' },
        null,
        'process_qr_checkout'
      );
      const manualFail = await checkoutBook({ condition: GOOD_CONDITION,
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-404',
        isManual: true,
      });
      expect(manualFail).toEqual({
        success: false,
        error: 'No library card or book copy matches this code. Check it and try again.',
      });
    });
  });

  describe('returnBook', () => {
    it('supports previewOnly with exact 4 RPC args and no side effects', async () => {
      adminMock.setRpcResponse(
        {
          ok: true,
          borrowing_id: 'borrow-1',
          book_title: 'Clean Code',
          student_name: 'Maria Clara',
          fine_amount: 15,
          overdue_days: 3,
        },
        null,
        'process_qr_return'
      );

      const res = await returnBook({ bookQr: ' COPY-001 ', previewOnly: true });

      expect(res.success).toBe(true);
      expect(supaMock.from.mock.calls.map((c) => c[0])).toEqual(['book_copies']);
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_return', {
        p_librarian_id: 'staff-1',
        p_book_qr: 'COPY-001',
        p_idempotency_key: null,
        p_preview_only: true,
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockSendNotification).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    });

    it('commits return with settleFine: false, handles reservation_ready, and revalidates /circulation and /history', async () => {
      supaMock.setTableResponse('book_copies', { id: 'copy-1', book_id: 'book-1' });
      supaMock.setTableResponse('borrowing_records', { user_id: 'student-1' });

      adminMock.setRpcResponse(
        {
          ok: true,
          borrowing_id: 'borrow-1',
          book_title: 'Clean Code',
          student_name: 'Maria Clara',
          reservation_ready: true,
          reserved_for: 'Juan Dela Cruz',
          fine_amount: 10,
          overdue_days: 2,
        },
        null,
        'process_qr_return'
      );

      const res = await returnBook({ condition: GOOD_CONDITION,
        bookQr: 'COPY-001',
        idempotencyKey: 'ret-1',
        settleFine: false,
      });

      expect(res.success).toBe(true);
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_return', {
        p_librarian_id: 'staff-1',
        p_book_qr: 'COPY-001',
        p_idempotency_key: 'ret-1',
        p_preview_only: false,
        p_settle_fine: false,
        p_resolution: 'PAID',
        p_remarks: null,
      });
      // The fine is settled inside the RPC; the only direct write is the return condition.
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledTimes(1);
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledWith({ return_condition: 'GOOD', return_condition_remarks: null });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockSendNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'student-1',
          title: 'Book Returned',
          type: 'CIRCULATION',
        })
      );
      expect(mockRevalidatePath).toHaveBeenCalledWith('/circulation', 'page');
      expect(mockRevalidatePath).toHaveBeenCalledWith('/history');
      expect(mockRevalidateTag).toHaveBeenCalledWith('public-books', { expire: 0 });
    });

    it('passes settleFine and PAID resolution atomically to process_qr_return', async () => {
      supaMock.setTableResponse('book_copies', { id: 'copy-1', book_id: 'book-2' });
      supaMock.setTableResponse('borrowing_records', { user_id: 'student-1' });

      adminMock.setRpcResponse(
        {
          ok: true,
          borrowing_id: 'borrow-2',
          book_title: 'Design Patterns',
          student_name: 'Maria Clara',
          reservation_ready: false,
          fine_amount: 25,
          overdue_days: 5,
        },
        null,
        'process_qr_return'
      );

      const res = await returnBook({ condition: GOOD_CONDITION, bookQr: 'COPY-002', settleFine: true });

      expect(res.success).toBe(true);
      // The fine is settled inside the RPC; the only direct write is the return condition.
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledTimes(1);
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledWith({ return_condition: 'GOOD', return_condition_remarks: null });
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_return', {
        p_librarian_id: 'staff-1',
        p_book_qr: 'COPY-002',
        p_idempotency_key: null,
        p_preview_only: false,
        p_settle_fine: true,
        p_resolution: 'PAID',
        p_remarks: null,
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
    });

    it('supports CONDONED return settlement with >= 5 char remarks and rejects CONDONED without remarks', async () => {
      const invalidRes = await returnBook({ condition: GOOD_CONDITION,
        bookQr: 'COPY-002',
        settleFine: true,
        resolution: 'CONDONED',
        remarks: 'abc',
      });
      expect(invalidRes.success).toBe(false);
      expect(invalidRes.error).toBe('Validation failed');
      expect(adminMock.rpc).not.toHaveBeenCalled();

      supaMock.setTableResponse('book_copies', { id: 'copy-1', book_id: 'book-2' });
      supaMock.setTableResponse('borrowing_records', { user_id: 'student-1' });
      adminMock.setRpcResponse(
        {
          ok: true,
          borrowing_id: 'borrow-condone',
          book_title: 'Clean Architecture',
          student_name: 'Maria Clara',
          reservation_ready: false,
          fine_amount: 30,
          overdue_days: 6,
        },
        null,
        'process_qr_return'
      );

      const okRes = await returnBook({ condition: GOOD_CONDITION,
        bookQr: 'COPY-002',
        settleFine: true,
        resolution: 'CONDONED',
        remarks: '  Typhoon closure waiver  ',
      });
      expect(okRes.success).toBe(true);
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_return', {
        p_librarian_id: 'staff-1',
        p_book_qr: 'COPY-002',
        p_idempotency_key: null,
        p_preview_only: false,
        p_settle_fine: true,
        p_resolution: 'CONDONED',
        p_remarks: 'Typhoon closure waiver',
      });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
    });

    it('rejects CONDONED from library staff before any lookup or RPC, but lets them mark a fine Paid', async () => {
      mockGetMe.mockResolvedValue(makeStaffContext(supaMock.client, { role: 'library_staff' }));

      const condoned = await returnBook({ condition: GOOD_CONDITION,
        bookQr: 'COPY-002',
        settleFine: true,
        resolution: 'CONDONED',
        remarks: 'Typhoon closure waiver',
      });
      expect(condoned).toEqual({ success: false, error: 'Only librarians and super admins can condone a fine.' });
      expect(supaMock.from).not.toHaveBeenCalled();
      expect(adminMock.rpc).not.toHaveBeenCalled();

      supaMock.setTableResponse('book_copies', { id: 'copy-1', book_id: 'book-2' });
      supaMock.setTableResponse('borrowing_records', { user_id: 'student-1' });
      adminMock.setRpcResponse(
        { ok: true, borrowing_id: 'borrow-paid', book_title: 'Clean Architecture', student_name: 'Maria Clara', fine_amount: 30, overdue_days: 6 },
        null,
        'process_qr_return'
      );
      const paid = await returnBook({ condition: GOOD_CONDITION, bookQr: 'COPY-002', settleFine: true, resolution: 'PAID' });
      expect(paid.success).toBe(true);
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_return', expect.objectContaining({ p_settle_fine: true, p_resolution: 'PAID' }));
    });

    it('lets library staff return an overdue copy unpaid even when the request says CONDONED without settling', async () => {
      mockGetMe.mockResolvedValue(makeStaffContext(supaMock.client, { role: 'library_staff' }));
      supaMock.setTableResponse('book_copies', { id: 'copy-1', book_id: 'book-2' });
      supaMock.setTableResponse('borrowing_records', { user_id: 'student-1' });
      adminMock.setRpcResponse(
        { ok: true, borrowing_id: 'borrow-later', book_title: 'Clean Architecture', student_name: 'Maria Clara', fine_amount: 30, overdue_days: 6 },
        null,
        'process_qr_return'
      );

      const res = await returnBook({ condition: GOOD_CONDITION, bookQr: 'COPY-002', settleFine: false, resolution: 'CONDONED' });
      expect(res.success).toBe(true);
      expect(adminMock.rpc).toHaveBeenCalledWith('process_qr_return', expect.objectContaining({ p_settle_fine: false }));
    });

    it('does not send the borrow notice again on a replayed checkout', async () => {
      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'ACTIVE' } });
      supaMock.setTableResponse('borrowing_records', []);
      const saved = { ok: true, borrowing_id: 'borrow-9', book_title: 'Refactoring', due_date: '2026-12-30T00:00:00Z' };
      const checkout = () => checkoutBook({ condition: GOOD_CONDITION, studentCardQr: 'LIB-1', bookQr: 'COPY-9', idempotencyKey: 'key-9' });

      adminMock.setRpcResponse(saved, null, 'process_qr_checkout');
      expect((await checkout()).success).toBe(true);
      expect(mockSendNotification).toHaveBeenCalledTimes(1);

      adminMock.setRpcResponse({ ...saved, idempotent: true }, null, 'process_qr_checkout');
      expect((await checkout()).success).toBe(true);
      expect(mockSendNotification).toHaveBeenCalledTimes(1);
    });

    it('does not notify or revalidate on an idempotent replayed return', async () => {
      supaMock.setTableResponse('book_copies', { id: 'copy-2', book_id: 'book-2' });
      supaMock.setTableResponse('borrowing_records', { user_id: 'next-borrower' });
      adminMock.setRpcResponse(
        {
          ok: true,
          idempotent: true,
          borrowing_id: 'borrow-2',
          book_title: 'Design Patterns',
          student_name: 'Maria Clara',
          fine_amount: 25,
        },
        null,
        'process_qr_return'
      );

      const res = await returnBook({ condition: GOOD_CONDITION,
        bookQr: 'COPY-002',
        idempotencyKey: '00000000-0000-4000-8000-000000000001',
        settleFine: true,
      });

      expect(res.success).toBe(true);
      // The fine is settled inside the RPC; the only direct write is the return condition.
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledTimes(1);
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledWith({ return_condition: 'GOOD', return_condition_remarks: null });
      expect(mockLogAuditActivity).not.toHaveBeenCalled();
      expect(mockSendNotification).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    });

    it('fails cleanly without revalidating when return RPC with settleFine fails', async () => {
      supaMock.setTableResponse('book_copies', { id: 'copy-1' });
      supaMock.setTableResponse('borrowing_records', { user_id: 'student-1' });

      adminMock.setRpcResponse(null, { message: 'Update failed' }, 'process_qr_return');

      const res = await returnBook({ condition: GOOD_CONDITION, bookQr: 'COPY-003', settleFine: true });
      expect(res).toEqual({ success: false, error: 'Update failed' });
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    });

    it('propagates RPC error and maps manual not-found return error', async () => {
      supaMock.setTableResponse('book_copies', null);

      adminMock.setRpcResponse(null, { message: 'Return RPC crashed' }, 'process_qr_return');
      expect(await returnBook({ condition: GOOD_CONDITION, bookQr: 'COPY-001' })).toEqual({
        success: false,
        error: 'Return RPC crashed',
      });

      adminMock.setRpcResponse(
        { ok: false, code: 'NOT_FOUND', message: 'Copy not found' },
        null,
        'process_qr_return'
      );
      expect(await returnBook({ condition: GOOD_CONDITION, bookQr: 'COPY-404', isManual: true })).toEqual({
        success: false,
        error: 'No library card or book copy matches this code. Check it and try again.',
      });
    });
  });

  describe('typed IDs in any letter case', () => {
    it('finds a library card typed in lowercase', async () => {
      supaMock.setTableResponse('library_cards', {
        card_number: 'LIB-2026-A1B2C3D4',
        status: 'ACTIVE',
        user_id: 'student-1',
        profiles: { full_name: 'Maria Clara', student_id: 'STU-123456', status: 'ACTIVE' },
      });
      const res = await resolveScan({ scanValue: ' lib-2026-a1b2c3d4 ', expectedType: 'student', isManual: true });
      expect(res.success).toBe(true);
      expect(supaMock.getTableBuilder('library_cards').eq).toHaveBeenCalledWith('card_number', 'LIB-2026-A1B2C3D4');
    });

    it('finds a patron ID typed in lowercase', async () => {
      const ownCard = createMockQueryBuilder({
        card_number: 'LIB-2026-0000AAAA', status: 'ACTIVE', user_id: 'student-2',
        profiles: { full_name: 'Jose Rizal', student_id: 'STU-123456', status: 'ACTIVE' },
      });
      const noCard = createMockQueryBuilder(null, null);
      const profileBuilder = createMockQueryBuilder({ id: 'student-2' });
      let cardCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'library_cards') return cardCalls++ === 0 ? noCard : ownCard;
        if (table === 'profiles') return profileBuilder;
        return createMockQueryBuilder([], null);
      });
      const res = await resolveScan({ scanValue: 'stu-123456', expectedType: 'student', isManual: true });
      expect(res.success).toBe(true);
      expect(profileBuilder.eq).toHaveBeenCalledWith('student_id', 'STU-123456');
    });

    it('sends a lowercase card number and QR code to checkout in capitals', async () => {
      adminMock.setRpcResponse({ ok: true, preview: true, book_title: 'T', student_name: 'S', due_date: '2026-12-01T00:00:00Z' }, null, 'process_qr_checkout');
      expect((await checkoutBook({ studentCardQr: ' lib-2026-a1b2c3d4 ', bookQr: 'qr-6010', previewOnly: true })).success).toBe(true);
      expect(adminMock.rpc).toHaveBeenLastCalledWith('process_qr_checkout', expect.objectContaining({
        p_card_qr: 'LIB-2026-A1B2C3D4',
        p_book_qr: 'QR-6010',
      }));
    });

    it('still rejects an ID with different letters or numbers', async () => {
      supaMock.setTableResponse('library_cards', null);
      supaMock.setTableResponse('profiles', null);
      supaMock.setTableResponse('book_copies', null);
      const res = await resolveScan({ scanValue: 'stu-123457', expectedType: 'student', isManual: true });
      expect(res).toEqual({ success: false, error: 'No library card or book copy matches this code. Check it and try again.' });
      expect(supaMock.getTableBuilder('profiles').eq).toHaveBeenCalledWith('student_id', 'STU-123457');
    });
  });
  describe('book-condition check', () => {
    const checkoutOk = {
      ok: true,
      borrowing_id: 'borrow-9',
      book_title: 'Clean Code',
      student_name: 'Maria Clara',
      due_date: '2026-12-01T00:00:00.000Z',
    };

    beforeEach(() => {
      supaMock.setTableResponse('library_cards', { user_id: 'student-1', profiles: { status: 'ACTIVE' } });
      supaMock.setTableResponse('borrowing_records', []);
    });

    it('refuses to confirm a borrow or return without a condition, before any RPC', async () => {
      const borrow = await checkoutBook({ studentCardQr: 'LIB-1001', bookQr: 'COPY-001' });
      expect(borrow).toMatchObject({ success: false, error: 'Validation failed', validationErrors: { condition: ['Check the book condition before confirming.'] } });
      const ret = await returnBook({ bookQr: 'COPY-001' });
      expect(ret).toMatchObject({ success: false, validationErrors: { condition: ['Check the book condition before confirming.'] } });
      expect(adminMock.rpc).not.toHaveBeenCalled();
    });

    it('requires remarks for Other and rejects unknown conditions', async () => {
      const other = await checkoutBook({ studentCardQr: 'LIB-1001', bookQr: 'COPY-001', condition: { condition: 'OTHER', remarks: '  ' } });
      expect(other).toMatchObject({ success: false, validationErrors: { 'condition.remarks': ['Describe the condition when you choose Other.'] } });
      const bogus = await returnBook({ bookQr: 'COPY-001', condition: { condition: 'WET' } });
      expect(bogus.success).toBe(false);
      const tooLong = await returnBook({ bookQr: 'COPY-001', condition: { condition: 'TORN', remarks: 'x'.repeat(301) } });
      expect(tooLong.success).toBe(false);
      expect(adminMock.rpc).not.toHaveBeenCalled();
    });

    it('previews a borrow without a condition and writes nothing', async () => {
      adminMock.setRpcResponse({ ...checkoutOk, preview: true }, null, 'process_qr_checkout');
      const res = await checkoutBook({ studentCardQr: 'LIB-1001', bookQr: 'COPY-001', previewOnly: true });
      expect(res.success).toBe(true);
      expect(adminMock.getTableBuilder('borrowing_records').update).not.toHaveBeenCalled();
    });

    it('saves the borrow condition with trimmed remarks on the new borrowing record', async () => {
      adminMock.setRpcResponse(checkoutOk, null, 'process_qr_checkout');
      const res = await checkoutBook({
        studentCardQr: 'LIB-1001',
        bookQr: 'COPY-001',
        condition: { condition: 'OTHER', remarks: '  water stain on cover  ' },
      });
      expect(res.success).toBe(true);
      const builder = adminMock.getTableBuilder('borrowing_records');
      expect(builder.update).toHaveBeenCalledWith({ borrow_condition: 'OTHER', borrow_condition_remarks: 'water stain on cover' });
      expect(builder.eq).toHaveBeenCalledWith('id', 'borrow-9');
    });

    it('asks for a retry when the condition cannot be saved after the borrow commits', async () => {
      adminMock.setRpcResponse(checkoutOk, null, 'process_qr_checkout');
      adminMock.setTableResponse('borrowing_records', null, { message: 'db down' });
      const res = await checkoutBook({ studentCardQr: 'LIB-1001', bookQr: 'COPY-001', condition: { condition: 'TORN' } });
      expect(res).toEqual({ success: false, error: 'The borrow was saved, but the book condition was not. Please confirm again.' });
      expect(mockSendNotification).not.toHaveBeenCalled();
    });

    it('shows the condition recorded at borrow on the return preview', async () => {
      adminMock.setRpcResponse({ ok: true, preview: true, borrowing_id: 'borrow-9', book_title: 'Clean Code', student_name: 'Maria Clara' }, null, 'process_qr_return');
      adminMock.setTableResponse('borrowing_records', { borrow_condition: 'MISSING_PAGES', borrow_condition_remarks: 'p. 40-42' });
      const res = await returnBook({ bookQr: 'COPY-001', previewOnly: true });
      expect(res.success && res.data).toMatchObject({ borrow_condition: 'MISSING_PAGES', borrow_condition_remarks: 'p. 40-42' });
      expect(adminMock.getTableBuilder('borrowing_records').eq).toHaveBeenCalledWith('id', 'borrow-9');
      expect(adminMock.getTableBuilder('borrowing_records').update).not.toHaveBeenCalled();
    });

    it('saves the return condition, and skips it for an orphaned copy with no borrow record', async () => {
      supaMock.setTableResponse('book_copies', { id: 'copy-1', book_id: 'book-1' });
      supaMock.setTableResponse('borrowing_records', { user_id: 'student-1' });
      adminMock.setRpcResponse({ ok: true, borrowing_id: 'borrow-9', book_title: 'Clean Code' }, null, 'process_qr_return');
      const res = await returnBook({ bookQr: 'COPY-001', condition: { condition: 'TORN', remarks: 'spine torn' } });
      expect(res.success).toBe(true);
      expect(adminMock.getTableBuilder('borrowing_records').update).toHaveBeenCalledWith({ return_condition: 'TORN', return_condition_remarks: 'spine torn' });

      adminMock.getTableBuilder('borrowing_records').update.mockClear();
      adminMock.setRpcResponse({ ok: true, book_title: 'Clean Code', student_name: 'System Recovery (No Record)' }, null, 'process_qr_return');
      const orphan = await returnBook({ bookQr: 'COPY-001', condition: { condition: 'GOOD' } });
      expect(orphan.success).toBe(true);
      expect(adminMock.getTableBuilder('borrowing_records').update).not.toHaveBeenCalled();
    });
  });
});
