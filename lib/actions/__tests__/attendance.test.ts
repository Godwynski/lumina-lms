import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { createMockSupabaseClient, createMockQueryBuilder } from '@/test/mocks/supabase';

const mockGetMe = vi.fn();
const mockSendNotification = vi.fn();
const mockRevalidatePath = vi.fn();

vi.mock('@/lib/auth-helpers', () => ({
  getMe: (...args: unknown[]) => mockGetMe(...args),
}));

vi.mock('@/lib/notifications', () => ({
  sendNotification: (...args: unknown[]) => mockSendNotification(...args),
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

import { recordAttendanceByCard, getAttendanceHistoryPage, getMyAttendance } from '@/lib/actions/attendance';

function makeAuthContext(
  supabase: ReturnType<typeof createMockSupabaseClient>['client'],
  overrides: {
    id?: string;
    role?: 'super_admin' | 'librarian' | 'library_staff' | 'patron';
    status?: string;
    isDeactivatedSA?: boolean;
    manageAttendance?: boolean;
  } = {}
) {
  const role = overrides.role ?? 'librarian';
  const id = overrides.id ?? 'staff-1';
  const isDeactivatedSA = overrides.isDeactivatedSA ?? false;
  const status = overrides.status ?? (isDeactivatedSA ? 'DEACTIVATED' : 'ACTIVE');
  const manageAttendance =
    overrides.manageAttendance ?? (role === 'super_admin' || role === 'librarian' || role === 'library_staff');

  return {
    user: { id },
    profile: {
      id,
      role,
      status,
      permissions: { manage_attendance: manageAttendance },
    },
    role,
    isStaff: role !== 'patron' && status === 'ACTIVE',
    isAdmin: role === 'super_admin',
    hasPermission: (perm: string) => {
      if (role === 'patron' || status !== 'ACTIVE') return false;
      if (role === 'super_admin' || role === 'librarian') return true;
      return perm === 'manage_attendance' ? manageAttendance : false;
    },
    supabase,
  };
}

describe('attendance server actions', () => {
  let supaMock: ReturnType<typeof createMockSupabaseClient>;

  beforeEach(() => {
    vi.clearAllMocks();
    supaMock = createMockSupabaseClient();
    mockGetMe.mockResolvedValue(makeAuthContext(supaMock.client));
    mockSendNotification.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('recordAttendanceByCard RBAC & validation', () => {
    it('rejects unauthenticated callers, students, deactivated SAs, and SAs without manage_attendance', async () => {
      mockGetMe.mockResolvedValue(null);
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'in' })).toEqual({
        success: false,
        error: 'Authentication required',
      });

      mockGetMe.mockResolvedValue(makeAuthContext(supaMock.client, { role: 'patron' }));
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'in' })).toEqual({
        success: false,
        error: 'Unauthorized access',
      });

      mockGetMe.mockResolvedValue(
        makeAuthContext(supaMock.client, { role: 'library_staff', isDeactivatedSA: true })
      );
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'out' })).toEqual({
        success: false,
        error: 'This account is not active. Please contact the library.',
      });

      mockGetMe.mockResolvedValue(
        makeAuthContext(supaMock.client, {
          role: 'library_staff',
          isDeactivatedSA: false,
          manageAttendance: false,
        })
      );
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'in' })).toEqual({
        success: false,
        error: 'Access denied: Missing required permission.',
      });
    });

    it('rejects invalid or missing mode', async () => {
      const invalidMode = await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'toggle' });
      expect(invalidMode.success).toBe(false);
      expect(invalidMode.error).toBe('Validation failed');

      const missingMode = await recordAttendanceByCard({ cardNumber: 'LIB-1' });
      expect(missingMode.success).toBe(false);
      expect(missingMode.error).toBe('Validation failed');
    });

    it('allows active student assistant with manage_attendance permission', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-15T03:00:00Z'));

      mockGetMe.mockResolvedValue(
        makeAuthContext(supaMock.client, {
          role: 'library_staff',
          manageAttendance: true,
        })
      );
      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Ana Santos', status: 'ACTIVE' },
      });

      const activeCheck = createMockQueryBuilder(null);
      const insertBuilder = createMockQueryBuilder(null);
      let attCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          attCalls += 1;
          return attCalls === 1 ? activeCheck : insertBuilder;
        }
        return supaMock.getTableBuilder(table);
      });

      const res = await recordAttendanceByCard({ cardNumber: 'LIB-001', mode: 'in' });
      expect(res.success).toBe(true);
      expect(res.data?.status).toBe('IN');
      expect(res.data?.outcome).toBe('CHECKED_IN');
    });
  });

  describe('recordAttendanceByCard typed IDs in any letter case', () => {
    it('checks in a library card typed in lowercase', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-15T03:00:00Z'));
      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Ana Santos', status: 'ACTIVE' },
      });
      const activeCheck = createMockQueryBuilder(null);
      const insertBuilder = createMockQueryBuilder(null);
      let attCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          attCalls += 1;
          return attCalls === 1 ? activeCheck : insertBuilder;
        }
        return supaMock.getTableBuilder(table);
      });

      const res = await recordAttendanceByCard({ cardNumber: ' lib-2026-a1b2c3d4 ', mode: 'in', isManual: true });
      expect(res.success).toBe(true);
      expect(supaMock.getTableBuilder('library_cards').eq).toHaveBeenCalledWith('card_number', 'LIB-2026-A1B2C3D4');
    });

    it('looks up a lowercase patron ID in capitals and still rejects an unknown one', async () => {
      supaMock.setTableResponse('library_cards', null);
      supaMock.setTableResponse('profiles', null);
      const res = await recordAttendanceByCard({ cardNumber: 'stu-999999', mode: 'in', isManual: true });
      expect(res).toEqual({
        success: false,
        error: 'The identifier is not recognized by the system. Please ensure the user has an active account.',
      });
      expect(supaMock.getTableBuilder('profiles').eq).toHaveBeenCalledWith('student_id', 'STU-999999');
    });
  });

  describe('recordAttendanceByCard 5 mode outcomes (QR and manual)', () => {
    it.each([false, true])(
      '1) mode=in, no open record -> checks in (isManual=%s)',
      async (isManual) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-06-15T02:30:00Z'));

        supaMock.setTableResponse('library_cards', {
          user_id: 'patron-1',
          profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
        });

        const activeCheck = createMockQueryBuilder(null);
        const insertBuilder = createMockQueryBuilder(null);
        let attCalls = 0;
        supaMock.from.mockImplementation((table: string) => {
          if (table === 'attendance') {
            attCalls += 1;
            return attCalls === 1 ? activeCheck : insertBuilder;
          }
          return supaMock.getTableBuilder(table);
        });

        const res = await recordAttendanceByCard({
          cardNumber: '  LIB-1001  ',
          mode: 'in',
          isManual,
        });

        expect(supaMock.getTableBuilder('library_cards').eq).toHaveBeenCalledWith('card_number', 'LIB-1001');
        expect(insertBuilder.insert).toHaveBeenCalledWith({
          user_id: 'patron-1',
          check_in_at: '2026-06-15T02:30:00.000Z',
        });
        expect(mockSendNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: 'patron-1',
            title: 'Attendance: Time In',
            type: 'SYSTEM',
          })
        );
        expect(mockRevalidatePath).toHaveBeenCalledWith('/attendance', 'page');
        expect(mockRevalidatePath).toHaveBeenCalledWith('/dashboard', 'page');
        expect(res).toEqual({
          success: true,
          data: {
            status: 'IN',
            outcome: 'CHECKED_IN',
            recordedAt: '2026-06-15T02:30:00.000Z',
            message: 'Welcome, Maria Clara!',
            description: 'Timed in successfully.',
            userName: 'Maria Clara',
            userId: 'patron-1',
          },
        });
      }
    );

    it.each([false, true])(
      '2) mode=in, open record < 60s old (59s boundary) -> overwrites check_in_at with now and returns UPDATED (isManual=%s)',
      async (isManual) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-06-15T05:00:59Z')); // 59s after check-in

        supaMock.setTableResponse('library_cards', {
          user_id: 'patron-1',
          profiles: [{ full_name: 'Maria Clara', status: 'ACTIVE' }],
        });

        const activeCheck = createMockQueryBuilder({
          id: 'att-fresh',
          check_in_at: '2026-06-15T05:00:00Z',
        });
        const updateBuilder = createMockQueryBuilder(null);
        let attCalls = 0;
        supaMock.from.mockImplementation((table: string) => {
          if (table === 'attendance') {
            attCalls += 1;
            return attCalls === 1 ? activeCheck : updateBuilder;
          }
          return supaMock.getTableBuilder(table);
        });

        const res = await recordAttendanceByCard({
          cardNumber: 'LIB-1001',
          mode: 'in',
          isManual,
        });

        expect(updateBuilder.update).toHaveBeenCalledWith({
          check_in_at: '2026-06-15T05:00:59.000Z',
        });
        expect(updateBuilder.eq).toHaveBeenCalledWith('id', 'att-fresh');
        expect(mockSendNotification).not.toHaveBeenCalled();
        expect(mockRevalidatePath).toHaveBeenCalledWith('/attendance', 'page');
        expect(res).toEqual({
          success: true,
          data: {
            status: 'IN',
            outcome: 'UPDATED',
            recordedAt: '2026-06-15T05:00:59.000Z',
            message: 'Check-in updated for Maria Clara.',
            description: 'Check-in time updated.',
            userName: 'Maria Clara',
            userId: 'patron-1',
          },
        });
      }
    );

    it.each([
      { isManual: false, secondsElapsed: 60 },
      { isManual: true, secondsElapsed: 60 },
      { isManual: false, secondsElapsed: 61 },
      { isManual: true, secondsElapsed: 61 },
    ])(
      '3) mode=in, open record >= 60s old (isManual=$isManual, elapsed=$secondsElapsed s) -> returns ALREADY_IN with no write',
      async ({ isManual, secondsElapsed }) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(new Date('2026-06-15T05:00:00Z').getTime() + secondsElapsed * 1000));

        supaMock.setTableResponse('library_cards', {
          user_id: 'patron-1',
          profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
        });

        const activeCheck = createMockQueryBuilder({
          id: 'att-open',
          check_in_at: '2026-06-15T05:00:00Z',
        });
        supaMock.from.mockImplementation((table: string) => {
          if (table === 'attendance') return activeCheck;
          return supaMock.getTableBuilder(table);
        });

        const res = await recordAttendanceByCard({
          cardNumber: 'LIB-1001',
          mode: 'in',
          isManual,
        });

        expect(activeCheck.update).not.toHaveBeenCalled();
        expect(activeCheck.insert).not.toHaveBeenCalled();
        expect(mockSendNotification).not.toHaveBeenCalled();
        expect(mockRevalidatePath).not.toHaveBeenCalled();
        expect(res).toEqual({
          success: true,
          data: {
            status: 'ALREADY_IN',
            outcome: 'ALREADY_IN',
            recordedAt: '2026-06-15T05:00:00Z',
            message: 'You are already checked in',
            description: 'Maria Clara is already checked in.',
            userName: 'Maria Clara',
            userId: 'patron-1',
          },
        });
      }
    );

    it.each([false, true])(
      '4) mode=out, open record -> checks out via student_id or card (isManual=%s)',
      async (isManual) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-06-15T05:00:30Z'));

        supaMock.setTableResponse('library_cards', null);
        supaMock.setTableResponse('profiles', {
          id: 'patron-2',
          full_name: 'Jose Rizal',
          status: 'ACTIVE',
        });

        const activeCheck = createMockQueryBuilder({
          id: 'att-open-1',
          check_in_at: '2026-06-15T05:00:00Z',
        });
        const updateBuilder = createMockQueryBuilder(null);
        let attCalls = 0;
        supaMock.from.mockImplementation((table: string) => {
          if (table === 'attendance') {
            attCalls += 1;
            return attCalls === 1 ? activeCheck : updateBuilder;
          }
          return supaMock.getTableBuilder(table);
        });

        const res = await recordAttendanceByCard({
          cardNumber: '2024-0002',
          mode: 'out',
          isManual,
        });

        expect(supaMock.getTableBuilder('profiles').eq).toHaveBeenCalledWith('student_id', '2024-0002');
        expect(updateBuilder.update).toHaveBeenCalledWith({
          check_out_at: '2026-06-15T05:00:30.000Z',
        });
        expect(updateBuilder.eq).toHaveBeenCalledWith('id', 'att-open-1');
        expect(mockSendNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: 'patron-2',
            title: 'Attendance: Time Out',
          })
        );
        expect(res).toEqual({
          success: true,
          data: {
            status: 'OUT',
            outcome: 'CHECKED_OUT',
            recordedAt: '2026-06-15T05:00:30.000Z',
            message: 'Goodbye, Jose Rizal!',
            description: 'Timed out successfully.',
            userName: 'Jose Rizal',
            userId: 'patron-2',
          },
        });
      }
    );

    it.each([false, true])(
      '5) mode=out, no open record -> returns NOT_CHECKED_IN with no write (isManual=%s)',
      async (isManual) => {
        supaMock.setTableResponse('library_cards', {
          user_id: 'patron-1',
          profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
        });
        const activeNull = createMockQueryBuilder(null);
        supaMock.from.mockImplementation((table: string) => {
          if (table === 'attendance') return activeNull;
          return supaMock.getTableBuilder(table);
        });

        const res = await recordAttendanceByCard({
          cardNumber: 'LIB-1001',
          mode: 'out',
          isManual,
        });

        expect(activeNull.update).not.toHaveBeenCalled();
        expect(activeNull.insert).not.toHaveBeenCalled();
        expect(mockSendNotification).not.toHaveBeenCalled();
        expect(mockRevalidatePath).not.toHaveBeenCalled();
        expect(res).toEqual({
          success: true,
          data: {
            status: 'NOT_CHECKED_IN',
            outcome: 'NOT_CHECKED_IN',
            recordedAt: null,
            message: 'Maria Clara is not currently checked in.',
            description: 'No active check-in session found.',
            userName: 'Maria Clara',
            userId: 'patron-1',
          },
        });
      }
    );

    it('rejects unrecognized identifiers, inactive profiles, and duplicate active session DB errors', async () => {
      supaMock.setTableResponse('library_cards', null);
      supaMock.setTableResponse('profiles', null);

      expect(await recordAttendanceByCard({ cardNumber: 'BAD-QR', mode: 'in', isManual: false })).toEqual({
        success: false,
        error: 'Invalid or inactive library card. Please ensure the card is activated in the system.',
      });
      expect(await recordAttendanceByCard({ cardNumber: 'BAD-ID', mode: 'in', isManual: true })).toEqual({
        success: false,
        error: 'The identifier is not recognized by the system. Please ensure the user has an active account.',
      });

      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-suspended',
        profiles: { full_name: 'Suspended User', status: 'SUSPENDED' },
      });
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-SUSP', mode: 'in' })).toEqual({
        success: false,
        error: 'User account is suspended. Attendance restricted.',
      });

      // Duplicate key 23505 on insert
      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
      });
      const activeNull = createMockQueryBuilder(null);
      const insertDupErr = createMockQueryBuilder(null, { code: '23505', message: 'duplicate key' });
      let calls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          calls += 1;
          return calls === 1 ? activeNull : insertDupErr;
        }
        return supaMock.getTableBuilder(table);
      });

      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'in', isManual: true })).toEqual({
        success: false,
        error: 'An active attendance session is already in progress for this card.',
      });
    });

    it('surfaces database errors during card, profile, active session, recent update, checkout update, and insert', async () => {
      // 1. Card query DB error
      supaMock.setTableResponse('library_cards', null, { message: 'card db down' });
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'in' })).toEqual({
        success: false,
        error: 'Database error while checking library card.',
      });

      // 2. Profile fallback DB error
      supaMock.setTableResponse('library_cards', null, null);
      supaMock.setTableResponse('profiles', null, { message: 'profile db down' });
      expect(await recordAttendanceByCard({ cardNumber: '2024-1', mode: 'in' })).toEqual({
        success: false,
        error: 'Database error while checking student ID.',
      });

      // 3. Active session query DB error
      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
      });
      supaMock.setTableResponse('attendance', null, { message: 'active query error' });
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'in' })).toEqual({
        success: false,
        error: 'Database error while checking active sessions.',
      });

      // 4. Recent (<60s) check-in update DB error
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-15T05:00:30Z'));
      const freshOpen = createMockQueryBuilder({
        id: 'att-fresh',
        check_in_at: '2026-06-15T05:00:00Z',
      });
      const freshUpdateErr = createMockQueryBuilder(null, { message: 'update failed' });
      let freshCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          freshCalls += 1;
          return freshCalls === 1 ? freshOpen : freshUpdateErr;
        }
        return supaMock.getTableBuilder(table);
      });
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'in' })).toEqual({
        success: false,
        error: 'Failed to update Time In.',
      });

      // 5. Time Out update DB error
      const activeOpen = createMockQueryBuilder({
        id: 'att-open',
        check_in_at: '2026-06-15T01:00:00Z',
      });
      const outUpdateErr = createMockQueryBuilder(null, { message: 'update failed' });
      let outCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          outCalls += 1;
          return outCalls === 1 ? activeOpen : outUpdateErr;
        }
        return supaMock.getTableBuilder(table);
      });
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'out', isManual: true })).toEqual({
        success: false,
        error: 'Failed to register Time Out.',
      });

      // 6. Time In generic insert DB error
      const activeNone = createMockQueryBuilder(null);
      const inInsertErr = createMockQueryBuilder(null, { code: '42501', message: 'rls blocked' });
      let inCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          inCalls += 1;
          return inCalls === 1 ? activeNone : inInsertErr;
        }
        return supaMock.getTableBuilder(table);
      });
      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1', mode: 'in', isManual: true })).toEqual({
        success: false,
        error: 'Failed to register Time In.',
      });
    });
  });

  describe('recordAttendanceByCard stale check-in handling (WP10 Part A)', () => {
    it.each([false, true])(
      'yesterday open record + mode=in today (isManual=%s) closes old row as No Log Out at closing time and creates new check-in',
      async (isManual) => {
        vi.useFakeTimers();
        // 2026-06-15 07:30:00 Asia/Manila (before 08:00 cron) = 2026-06-14T23:30:00Z
        vi.setSystemTime(new Date('2026-06-14T23:30:00Z'));

        supaMock.setTableResponse('library_cards', {
          user_id: 'patron-1',
          profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
        });
        supaMock.setTableResponse('system_settings', null); // defaults to 17:00

        // Checked in yesterday 2026-06-14 09:00 Asia/Manila = 2026-06-14T01:00:00Z
        const activeCheck = createMockQueryBuilder({
          id: 'att-yesterday',
          check_in_at: '2026-06-14T01:00:00Z',
        });
        const closeUpdateBuilder = createMockQueryBuilder(null);
        const insertBuilder = createMockQueryBuilder(null);
        let attCalls = 0;
        supaMock.from.mockImplementation((table: string) => {
          if (table === 'attendance') {
            attCalls += 1;
            if (attCalls === 1) return activeCheck;
            if (attCalls === 2) return closeUpdateBuilder;
            return insertBuilder;
          }
          return supaMock.getTableBuilder(table);
        });

        const res = await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'in', isManual });

        // 2026-06-14 17:00 Asia/Manila = 2026-06-14T09:00:00.000Z
        expect(closeUpdateBuilder.update).toHaveBeenCalledWith({
          check_out_at: '2026-06-14T09:00:00.000Z',
          notes: 'No Log Out',
        });
        expect(closeUpdateBuilder.eq).toHaveBeenCalledWith('id', 'att-yesterday');
        expect(insertBuilder.insert).toHaveBeenCalledWith({
          user_id: 'patron-1',
          check_in_at: '2026-06-14T23:30:00.000Z',
        });
        expect(mockSendNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: 'patron-1',
            title: 'Attendance: Time In',
          })
        );
        expect(res).toEqual({
          success: true,
          data: {
            status: 'IN',
            outcome: 'CHECKED_IN',
            recordedAt: '2026-06-14T23:30:00.000Z',
            message: 'Welcome, Maria Clara!',
            description: 'Timed in successfully.',
            userName: 'Maria Clara',
            userId: 'patron-1',
          },
        });
      }
    );

    it('open record from after closing time yesterday never produces check_out_at earlier than check_in_at', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-15T00:00:00Z')); // 2026-06-15 08:00 Manila

      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
      });
      supaMock.setTableResponse('system_settings', { value: '17:00' });

      // Checked in yesterday at 18:30 Manila (10:30Z), which is AFTER 17:00 closing time (09:00Z)
      const activeCheck = createMockQueryBuilder({
        id: 'att-late',
        check_in_at: '2026-06-14T10:30:00.000Z',
      });
      const closeUpdateBuilder = createMockQueryBuilder(null);
      const insertBuilder = createMockQueryBuilder(null);
      let attCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          attCalls += 1;
          if (attCalls === 1) return activeCheck;
          if (attCalls === 2) return closeUpdateBuilder;
          return insertBuilder;
        }
        return supaMock.getTableBuilder(table);
      });

      const res = await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'in', isManual: false });

      expect(closeUpdateBuilder.update).toHaveBeenCalledWith({
        check_out_at: '2026-06-14T10:30:00.000Z',
        notes: 'No Log Out',
      });
      expect(insertBuilder.insert).toHaveBeenCalledWith({
        user_id: 'patron-1',
        check_in_at: '2026-06-15T00:00:00.000Z',
      });
      expect(res.success && res.data.outcome).toBe('CHECKED_IN');
    });

    it('respects custom library_closing_time for stale close and same-day ALREADY_IN checks', async () => {
      vi.useFakeTimers();
      // 2026-06-15 18:00 Asia/Manila = 2026-06-15T10:00:00Z
      vi.setSystemTime(new Date('2026-06-15T10:00:00Z'));

      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
      });
      // Custom closing time 19:30 Manila -> 18:00 Manila is still BEFORE closing
      supaMock.setTableResponse('system_settings', { value: '19:30' });

      const sameDayOpen = createMockQueryBuilder({
        id: 'att-today',
        check_in_at: '2026-06-15T08:00:00Z', // 16:00 Manila (same day, >60s ago)
      });
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') return sameDayOpen;
        return supaMock.getTableBuilder(table);
      });

      const alreadyRes = await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'in', isManual: false });
      expect(alreadyRes).toMatchObject({
        success: true,
        data: { status: 'ALREADY_IN', outcome: 'ALREADY_IN' },
      });
      expect(sameDayOpen.update).not.toHaveBeenCalled();

      // Yesterday open record with custom closing time 19:30 -> closes at 2026-06-14 19:30 Manila (11:30Z)
      const yesterdayOpen = createMockQueryBuilder({
        id: 'att-yday-custom',
        check_in_at: '2026-06-14T02:00:00Z',
      });
      const closeBuilder = createMockQueryBuilder(null);
      const insertBuilder = createMockQueryBuilder(null);
      let attCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          attCalls += 1;
          if (attCalls === 1) return yesterdayOpen;
          if (attCalls === 2) return closeBuilder;
          return insertBuilder;
        }
        return supaMock.getTableBuilder(table);
      });

      const customRes = await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'in', isManual: true });
      expect(closeBuilder.update).toHaveBeenCalledWith({
        check_out_at: '2026-06-14T11:30:00.000Z',
        notes: 'No Log Out',
      });
      expect(customRes.success && customRes.data.outcome).toBe('CHECKED_IN');
    });

    it('keeps a same-day session open after closing: evening check-out closes normally and a repeat scan does not duplicate (P4-ATT-003/006)', async () => {
      vi.useFakeTimers();
      // 2026-06-15 18:00 Manila = 10:00Z, past the 17:00 closing time
      vi.setSystemTime(new Date('2026-06-15T10:00:00Z'));
      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
      });
      supaMock.setTableResponse('system_settings', { value: '17:00' });

      // Checked in at 17:30 Manila (09:30Z). A second "in" scan must not close it and open another row.
      const openEvening = createMockQueryBuilder({ id: 'att-evening', check_in_at: '2026-06-15T09:30:00Z' });
      supaMock.from.mockImplementation((table: string) =>
        table === 'attendance' ? openEvening : supaMock.getTableBuilder(table)
      );
      const again = await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'in', isManual: false });
      expect(again).toMatchObject({ success: true, data: { outcome: 'ALREADY_IN' } });
      expect(openEvening.update).not.toHaveBeenCalled();
      expect(openEvening.insert).not.toHaveBeenCalled();

      // Checking out at 18:00 records the real time, without the No Log Out note.
      const outBuilder = createMockQueryBuilder(null);
      let attCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table !== 'attendance') return supaMock.getTableBuilder(table);
        attCalls += 1;
        return attCalls === 1 ? openEvening : outBuilder;
      });
      const out = await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'out', isManual: false });
      expect(outBuilder.update).toHaveBeenCalledWith({ check_out_at: '2026-06-15T10:00:00.000Z' });
      expect(out).toMatchObject({ success: true, data: { outcome: 'CHECKED_OUT', recordedAt: '2026-06-15T10:00:00.000Z' } });
    });

    it('falls back to 17:00 closing when the setting is invalid when closing a stale record', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-15T01:00:00Z')); // 09:00 Manila next day
      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
      });
      supaMock.setTableResponse('system_settings', { value: 'invalid-time' });

      const yesterdayOpen = createMockQueryBuilder({ id: 'att-y', check_in_at: '2026-06-14T01:00:00Z' });
      const closeBuilder = createMockQueryBuilder(null);
      const insertBuilder = createMockQueryBuilder(null);
      let attCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table !== 'attendance') return supaMock.getTableBuilder(table);
        attCalls += 1;
        return attCalls === 1 ? yesterdayOpen : attCalls === 2 ? closeBuilder : insertBuilder;
      });

      const res = await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'in', isManual: false });
      expect(closeBuilder.update).toHaveBeenCalledWith({
        check_out_at: '2026-06-14T09:00:00.000Z', // 17:00 Manila on the check-in day
        notes: 'No Log Out',
      });
      expect(res.success && res.data.outcome).toBe('CHECKED_IN');
    });

    it.each([false, true])(
      'mode=out on a stale open record (isManual=%s) closes it as No Log Out at closing time (not now) and returns a clear message',
      async (isManual) => {
        vi.useFakeTimers();
        // 2026-06-15 08:30 Manila = 2026-06-15T00:30:00Z
        vi.setSystemTime(new Date('2026-06-15T00:30:00Z'));

        supaMock.setTableResponse('library_cards', {
          user_id: 'patron-1',
          profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
        });
        supaMock.setTableResponse('system_settings', { value: '17:00' });

        const yesterdayOpen = createMockQueryBuilder({
          id: 'att-stale-out',
          check_in_at: '2026-06-14T02:00:00Z', // 10:00 Manila yesterday
        });
        const updateBuilder = createMockQueryBuilder(null);
        let attCalls = 0;
        supaMock.from.mockImplementation((table: string) => {
          if (table === 'attendance') {
            attCalls += 1;
            return attCalls === 1 ? yesterdayOpen : updateBuilder;
          }
          return supaMock.getTableBuilder(table);
        });

        const res = await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'out', isManual });

        expect(updateBuilder.update).toHaveBeenCalledWith({
          check_out_at: '2026-06-14T09:00:00.000Z',
          notes: 'No Log Out',
        });
        expect(updateBuilder.eq).toHaveBeenCalledWith('id', 'att-stale-out');
        expect(res).toEqual({
          success: true,
          data: {
            status: 'OUT',
            outcome: 'CHECKED_OUT',
            recordedAt: '2026-06-14T09:00:00.000Z',
            message: 'Previous check-in for Maria Clara closed as No Log Out.',
            description: 'Closed previous session as No Log Out.',
            userName: 'Maria Clara',
            userId: 'patron-1',
          },
        });
      }
    );

    it('surfaces DB error when closing a stale record in mode=in and aborts new check-in', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-15T00:00:00Z'));

      supaMock.setTableResponse('library_cards', {
        user_id: 'patron-1',
        profiles: { full_name: 'Maria Clara', status: 'ACTIVE' },
      });

      const yesterdayOpen = createMockQueryBuilder({
        id: 'att-err',
        check_in_at: '2026-06-14T01:00:00Z',
      });
      const closeErr = createMockQueryBuilder(null, { message: 'close update failed' });
      let attCalls = 0;
      supaMock.from.mockImplementation((table: string) => {
        if (table === 'attendance') {
          attCalls += 1;
          return attCalls === 1 ? yesterdayOpen : closeErr;
        }
        return supaMock.getTableBuilder(table);
      });

      expect(await recordAttendanceByCard({ cardNumber: 'LIB-1001', mode: 'in' })).toEqual({
        success: false,
        error: 'Failed to close previous attendance session.',
      });
    });
  });

  describe('getAttendanceHistoryPage', () => {
    it('counts matching staff records and fetches only the requested page', async () => {
      const older = { id: 'older', profiles: [{ full_name: 'Maria' }] };
      supaMock.setTableResponse('attendance', [older], null, 301);
      await expect(getAttendanceHistoryPage({ page: 31, search: 'Maria', dateRange: { from: '2024-03-01' } }))
        .resolves.toEqual({ page: 31, pageSize: 10, total: 301, records: [{ ...older, profiles: { full_name: 'Maria' } }] });
      const query = supaMock.getTableBuilder('attendance');
      expect(query.select).toHaveBeenCalledWith(expect.stringContaining('profiles!inner'), { count: 'exact' });
      expect(query.range).toHaveBeenCalledExactlyOnceWith(300, 309);
      expect(query.gte).toHaveBeenCalledWith('check_in_at', '2024-03-01T00:00:00+08:00');
      expect(query.or).toHaveBeenCalledWith('full_name.ilike.%Maria%,student_id.ilike.%Maria%', { referencedTable: 'profiles' });
    });

    it('validates page numbers and enforces attendance permissions before reading', async () => {
      await expect(getAttendanceHistoryPage({ page: 0 })).rejects.toThrow('Invalid attendance page');
      mockGetMe.mockResolvedValue(makeAuthContext(supaMock.client, { role: 'patron' }));
      await expect(getAttendanceHistoryPage({ page: 1 })).rejects.toThrow('Forbidden');
      expect(supaMock.from).not.toHaveBeenCalled();
    });

    it('returns the new last page when records were archived after navigation', async () => {
      const stale = createMockQueryBuilder(null, { code: 'PGRST103' });
      const count = createMockQueryBuilder([{ id: 'probe' }], null, 11);
      const last = createMockQueryBuilder([{ id: 'older' }], null, 11);
      supaMock.from.mockReturnValueOnce(stale).mockReturnValueOnce(count).mockReturnValueOnce(last);
      await expect(getAttendanceHistoryPage({ page: 3 })).resolves.toMatchObject({ page: 2, total: 11, records: [{ id: 'older' }] });
      expect(stale.range).toHaveBeenCalledWith(20, 29);
      expect(last.range).toHaveBeenCalledWith(10, 19);
    });

    it.each([
      ['patron-asc', 'profiles(full_name)', true],
      ['checkin-asc', 'check_in_at', true],
      ['checkout-asc', 'check_out_at', true],
      ['checkout-desc', 'check_out_at', false],
    ] as const)('orders filtered staff records by %s before the page is cut', async (sort, column, ascending) => {
      supaMock.setTableResponse('attendance', []);
      await getAttendanceHistoryPage({ page: 1, search: 'Maria', sort });
      const query = supaMock.getTableBuilder('attendance');
      expect(query.order).toHaveBeenNthCalledWith(1, column, { ascending, nullsFirst: false });
      expect(query.order).toHaveBeenLastCalledWith('id', { ascending: false });
      expect(query.or).toHaveBeenCalledWith('full_name.ilike.%Maria%,student_id.ilike.%Maria%', { referencedTable: 'profiles' });
      expect(query.order.mock.invocationCallOrder.at(-1)).toBeLessThan(query.range.mock.invocationCallOrder[0]);
      expect(query.range).toHaveBeenCalledExactlyOnceWith(0, 9);
    });

    it('sends the patron relationship as a top-level PostgREST sort in a single request', async () => {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json([]));
      const client = createClient('https://attendance.example.invalid', 'test-key', {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch },
      });
      mockGetMe.mockResolvedValue({ ...makeAuthContext(supaMock.client), supabase: client });

      await getAttendanceHistoryPage({ page: 1, sort: 'patron-desc', search: 'Maria' });

      expect(fetch).toHaveBeenCalledTimes(1);
      const url = new URL(String(fetch.mock.calls[0][0]));
      expect(url.searchParams.get('order')).toBe('profiles(full_name).desc.nullslast,id.desc');
      expect(url.searchParams.get('profiles.order')).toBeNull();
      expect(url.searchParams.get('profiles.or')).toBe('(full_name.ilike.%Maria%,student_id.ilike.%Maria%)');
      expect(url.searchParams.get('limit')).toBe('10');
    });

    it('rejects invalid sorts and prevents non-managers from using the staff sort request', async () => {
      await expect(getAttendanceHistoryPage({ page: 1, sort: 'profiles(secret)' })).rejects.toThrow('Invalid attendance sort');
      mockGetMe.mockResolvedValue(makeAuthContext(supaMock.client, { role: 'patron' }));
      await expect(getAttendanceHistoryPage({ page: 1, sort: 'patron-asc' })).rejects.toThrow('Forbidden');
      expect(supaMock.from).not.toHaveBeenCalled();
    });

    it('applies Manila date bounds and patron search before the page is cut', async () => {
      const older = { id: 'older', check_in_at: '2024-03-01T15:59:59.999Z', user_id: 'patron-1', check_out_at: null };
      supaMock.setTableResponse('attendance', [older]);

      expect(await getAttendanceHistoryPage({
        page: 1, search: '2024-0001', dateRange: { from: '2024-03-01', to: '2024-03-01' },
      })).toMatchObject({ records: [older] });

      const query = supaMock.getTableBuilder('attendance');
      expect(query.gte).toHaveBeenCalledWith('check_in_at', '2024-03-01T00:00:00+08:00');
      expect(query.lt).toHaveBeenCalledWith('check_in_at', '2024-03-01T16:00:00.000Z');
      expect(query.or).toHaveBeenCalledWith('full_name.ilike.%2024-0001%,student_id.ilike.%2024-0001%', { referencedTable: 'profiles' });
      expect(query.gte.mock.invocationCallOrder[0]).toBeLessThan(query.range.mock.invocationCallOrder[0]);
      expect(query.lt.mock.invocationCallOrder[0]).toBeLessThan(query.range.mock.invocationCallOrder[0]);
    });

    it('rejects impossible or reversed dates and blocks staff date filters without attendance access', async () => {
      for (const dateRange of [{ from: '2026-02-29' }, { from: '2024-03-02', to: '2024-03-01' }]) {
        await expect(getAttendanceHistoryPage({ page: 1, dateRange })).rejects.toThrow('Invalid date range');
      }
      for (const profile of [
        { role: 'patron' },
        { role: 'library_staff', manageAttendance: false },
        { role: 'library_staff', isDeactivatedSA: true },
      ] as const) {
        mockGetMe.mockResolvedValue(makeAuthContext(supaMock.client, profile));
        await expect(getAttendanceHistoryPage({ page: 1, dateRange: { from: '2024-03-01' } })).rejects.toThrow('Forbidden');
      }
      expect(supaMock.from).not.toHaveBeenCalled();
    });

    it('refuses signed-out callers', async () => {
      mockGetMe.mockResolvedValue(null);
      await expect(getAttendanceHistoryPage({ page: 1 })).rejects.toThrow('Unauthorized');
      await expect(getMyAttendance()).rejects.toThrow('Unauthorized');
    });

    it('filters one-sided date ranges, drops filter syntax from the search and reports database errors', async () => {
      supaMock.setTableResponse('attendance', []);
      await getAttendanceHistoryPage({ page: 1, search: 'Maria,(test)%*', dateRange: { to: '2024-02-29' } });
      const query = supaMock.getTableBuilder('attendance');
      expect(query.gte).not.toHaveBeenCalled();
      expect(query.lt).toHaveBeenCalledWith('check_in_at', '2024-02-29T16:00:00.000Z');
      expect(query.or).toHaveBeenCalledWith(
        'full_name.ilike.%Maria  test%,student_id.ilike.%Maria  test%',
        { referencedTable: 'profiles' },
      );

      supaMock.setTableResponse('attendance', null, { message: 'page query failed' });
      await expect(getAttendanceHistoryPage({ page: 1 })).rejects.toEqual({ message: 'page query failed' });
    });
  });

  describe('getMyAttendance', () => {
    it("reads every batch of the caller's own visits, whatever their role", async () => {
      const first = createMockQueryBuilder(Array.from({ length: 1000 }, (_, i) => ({ id: `visit-${i}` })));
      const second = createMockQueryBuilder([{ id: 'oldest' }]);
      supaMock.from.mockReturnValueOnce(first).mockReturnValueOnce(second);
      for (const role of ['patron', 'library_staff'] as const) {
        mockGetMe.mockResolvedValue(makeAuthContext(supaMock.client, { id: 'me-1', role, manageAttendance: false }));
        if (role === 'library_staff') {
          supaMock.setTableResponse('attendance', [{ id: 'mine' }]);
          expect(await getMyAttendance()).toEqual([{ id: 'mine' }]);
          expect(supaMock.getTableBuilder('attendance').eq).toHaveBeenCalledWith('user_id', 'me-1');
          continue;
        }
        const visits = await getMyAttendance();
        expect(visits).toHaveLength(1001);
        expect(visits.at(-1)?.id).toBe('oldest');
        expect(first.range).toHaveBeenCalledWith(0, 999);
        expect(second.range).toHaveBeenCalledWith(1000, 1999);
        for (const query of [first, second]) expect(query.eq).toHaveBeenCalledWith('user_id', 'me-1');
      }
    });

    it('reports a database error instead of showing an empty history', async () => {
      supaMock.setTableResponse('attendance', null, { message: 'personal query failed' });
      await expect(getMyAttendance()).rejects.toEqual({ message: 'personal query failed' });
    });
  });
});
