import * as React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  renderClient,
  cleanupClients,
  clickElement,
  typeIntoInput,
  submitForm,
  pressKey,
} from './helpers/render';
import { attendancePage } from './helpers/attendance';
import { liveSocket, withLive } from './helpers/realtime';

// --- External boundary mocks ---
const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
const mockRouterRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterReplace,
    refresh: mockRouterRefresh,
  }),
  useSearchParams: () => new URLSearchParams(''),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
    info: vi.fn(),
  },
}));

const mockRecordAttendanceByCard = vi.fn();
const mockGetAttendanceHistoryPage = vi.fn((_options: { page: number }) => Promise.resolve(attendancePage()));
vi.mock('@/lib/actions/attendance', () => ({
  recordAttendanceByCard: (...args: unknown[]) => mockRecordAttendanceByCard(...args),
  getAttendanceHistoryPage: (options: { page: number }) => mockGetAttendanceHistoryPage(options),
}));

const mockXlsxWriteFile = vi.fn();
const mockXlsxJsonToSheet = vi.fn((_rows?: unknown[]) => ({}));
vi.mock('xlsx', () => ({
  utils: {
    json_to_sheet: (rows: unknown[]) => mockXlsxJsonToSheet(rows),
    book_new: () => ({}),
    book_append_sheet: vi.fn(),
  },
  writeFile: (...args: unknown[]) => mockXlsxWriteFile(...args),
}));

const mockGetBookAvailabilityStatus = vi.fn();
vi.mock('@/lib/actions/reservations', () => ({
  getBookAvailabilityStatus: (...args: unknown[]) => mockGetBookAvailabilityStatus(...args),
}));

const mockCreateClient = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => mockCreateClient(),
}));

import { PersonalAttendance } from '@/app/(authenticated)/attendance/PersonalAttendance';
import { StaffAttendance } from '@/app/(authenticated)/attendance/StaffAttendance';
import type { AttendanceRecord } from '@/lib/actions/attendance';
import { PolicyField } from '@/components/admin/policies/PolicyField';
import { TooltipProvider } from '@/components/ui/tooltip';
import { LuminaTable, type LuminaColumn } from '@/components/common/LuminaTable';
import { StatusBadge } from '@/components/common/StatusBadge';
import { RoleBadge, ROLE_LABELS, getRoleLabel } from '@/components/common/RoleBadge';
import { CompactPagination } from '@/components/ui/compact-pagination';
import { NotificationItem } from '@/components/notifications/NotificationItem';
import { FieldGroup } from '@/components/common/FieldGroup';
import { Input } from '@/components/ui/input';
import { ReserveTitleButton, type ReservationInfo } from '@/components/common/ReserveTitleButton';
import { CategoryDialog } from '@/components/admin/categories/CategoryDialog';
import { CancelReservationDialog } from '@/components/catalog/CancelReservationDialog';

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((btn) =>
    btn.textContent?.toLowerCase().includes(text.toLowerCase()) ||
    btn.getAttribute('aria-label')?.toLowerCase() === text.toLowerCase()
  ) as HTMLButtonElement | undefined;
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

describe('Admin, Catalog & Attendance UI Components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateClient.mockReturnValue({
      channel: vi.fn().mockReturnValue({
        on: vi.fn().mockReturnThis(),
        subscribe: vi.fn().mockReturnThis(),
      }),
      removeChannel: vi.fn(),
    });
  });

  afterEach(() => {
    cleanupClients();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('Attendance screens', () => {
    function makeAttendance(overrides: Partial<AttendanceRecord> = {}): AttendanceRecord {
      return {
        id: 'att-1',
        user_id: 'stu-1',
        check_in_at: '2026-11-14T08:30:00Z',
        check_out_at: null,
        profiles: { full_name: 'Maria Clara', student_id: '2024-0001' },
        ...overrides,
      };
    }

    const renderStaffAttendance = (records: AttendanceRecord[] = [makeAttendance()]) =>
      renderClient(<StaffAttendance initialHistory={attendancePage(records)} />);

    async function chooseManualMode(root: ParentNode, label: string) {
      const trigger = root.querySelector('button[aria-label="Change attendance action"]')!;
      await pressKey(trigger, 'Enter');
      const items = [...document.body.querySelectorAll('[role="menuitemradio"]')];
      const item = items.find((entry) => entry.textContent === label);
      expect(item).toBeInTheDocument();
      await clickElement(item);
      await vi.waitFor(() => {
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        expect(document.activeElement).toBe(root.querySelector('#attendance-card-id'));
      });
    }

    it('uses a split action to choose check-out without submitting and records the active mode on form submit', async () => {
      const { container } = await renderStaffAttendance();

      const cardInput = container.querySelector('#attendance-card-id') as HTMLInputElement;
      expect(cardInput).toBeInTheDocument();
      const label = container.querySelector('label[for="attendance-card-id"]');
      expect(label).toHaveTextContent('Card or patron ID');
      expect(findButtonByText(container, 'Scan QR')).toBeEnabled();
      expect(findButtonByText(container, 'Date range')).toHaveAttribute('aria-expanded', 'false');
      const submit = cardInput.form?.querySelector('button[type="submit"]');
      expect(submit).toHaveTextContent(/^Check in$/);
      expect(submit).toHaveClass('bg-primary');
      expect(submit).toBeDisabled();
      const menuTrigger = container.querySelector('button[aria-label="Change attendance action"]');
      expect(menuTrigger).toBeEnabled();
      expect(menuTrigger).toHaveAttribute('type', 'button');

      await chooseManualMode(container, 'Check out');
      expect(submit).toHaveTextContent(/^Check out$/);
      expect(submit).toBeDisabled();
      await typeIntoInput(cardInput, 'LIB-1001');
      await chooseManualMode(container, 'Check in');
      await chooseManualMode(container, 'Check out');
      expect(submit).toBeEnabled();
      expect(cardInput.value).toBe('LIB-1001');
      expect(mockRecordAttendanceByCard).not.toHaveBeenCalled();

      const updatedRecord = makeAttendance({
        id: 'att-2',
        check_out_at: '2026-11-14T10:00:00Z',
      });
      mockRecordAttendanceByCard.mockResolvedValueOnce({
        success: true,
        data: {
          status: 'OUT',
          outcome: 'CHECKED_OUT',
          userId: 'stu-1',
          recordedAt: '2026-11-14T10:00:00Z',
          message: 'Checked out Maria Clara',
          description: 'Checked out successfully.',
          userName: 'Maria Clara',
        },
      });
      mockGetAttendanceHistoryPage.mockResolvedValue(attendancePage([updatedRecord]));

      await submitForm(cardInput.closest('form'));

      expect(mockRecordAttendanceByCard).toHaveBeenCalledWith({
        cardNumber: 'LIB-1001',
        mode: 'out',
        isManual: true,
      });
      expect(mockToastSuccess).not.toHaveBeenCalled();
      expect(container.querySelector('[aria-label="Attendance controls"] [role="status"]')).toHaveTextContent('Checked out Maria Clara');
      expect(cardInput.value).toBe('');
    });

    it('leaves a rejected manual entry in place and shows the reason in the recording section', async () => {
      const { container } = await renderStaffAttendance();
      await clickElement(findButtonByText(container, 'Enter ID'));
      const entry = container.querySelector<HTMLInputElement>('#attendance-card-id')!;
      await typeIntoInput(entry, 'INVALID-CARD');
      mockRecordAttendanceByCard.mockResolvedValueOnce({ success: false, error: 'Card not found.' });
      await submitForm(entry.form);
      expect(container.querySelector('[aria-label="Attendance controls"] [role="alert"]')).toHaveTextContent('Card not found.');
      expect(entry).toHaveValue('INVALID-CARD');
      expect(mockToastError).not.toHaveBeenCalled();
    });

    it('keeps an error banner until it is dismissed with ×, and clears it when the ID is edited', async () => {
      const { container } = await renderStaffAttendance();
      await clickElement(findButtonByText(container, 'Enter ID'));
      const entry = container.querySelector<HTMLInputElement>('#attendance-card-id')!;
      const alert = () => container.querySelector('[aria-label="Attendance controls"] [role="alert"]');

      await typeIntoInput(entry, 'INVALID-CARD');
      mockRecordAttendanceByCard.mockResolvedValueOnce({ success: false, error: 'Card not found.' });
      await submitForm(entry.form);
      await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
      expect(alert()).toHaveTextContent('Card not found.');
      await clickElement(alert()!.querySelector('button[aria-label="Dismiss message"]'));
      expect(alert()).toBeNull();

      mockRecordAttendanceByCard.mockResolvedValueOnce({ success: false, error: 'Card not found.' });
      await submitForm(entry.form);
      expect(alert()).toHaveTextContent('Card not found.');
      await typeIntoInput(entry, 'INVALID-CARD-2');
      expect(alert()).toBeNull();
    });

    it('hides a success banner after 4 seconds and offers no dismiss button on it', async () => {
      const { container } = await renderStaffAttendance();
      await clickElement(findButtonByText(container, 'Enter ID'));
      const entry = container.querySelector<HTMLInputElement>('#attendance-card-id')!;
      await typeIntoInput(entry, 'LIB-1001');
      mockRecordAttendanceByCard.mockResolvedValueOnce({
        success: true,
        data: { status: 'IN', outcome: 'CHECKED_IN', userId: 'stu-7', userName: 'Ana Cruz', recordedAt: '2026-11-14T09:00:00Z', message: 'Checked in Ana Cruz', description: 'Timed in successfully.' },
      });
      vi.useFakeTimers();
      try {
        await submitForm(entry.form);
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        const status = () => container.querySelector('[aria-label="Attendance controls"] [role="status"]');
        expect(status()).toHaveTextContent('Checked in Ana Cruz');
        expect(status()!.querySelector('button')).toBeNull();
        await act(async () => { await vi.advanceTimersByTimeAsync(3900); });
        expect(status()).toHaveTextContent('Checked in Ana Cruz');
        await act(async () => { await vi.advanceTimersByTimeAsync(200); });
        expect(status()).toBeNull();
      } finally {
        vi.useRealTimers();
      }
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    it('labels an updated check-in in the inline banner', async () => {
      const { container } = await renderStaffAttendance();
      await clickElement(findButtonByText(container, 'Enter ID'));
      const entry = container.querySelector<HTMLInputElement>('#attendance-card-id')!;
      await typeIntoInput(entry, 'LIB-1001');
      mockRecordAttendanceByCard.mockResolvedValueOnce({
        success: true,
        data: { status: 'IN', outcome: 'UPDATED', userId: 'stu-7', userName: 'Ana Cruz', recordedAt: '2026-11-14T09:00:00Z', message: 'Checked in Ana Cruz', description: 'Updated.' },
      });
      await submitForm(entry.form);
      expect(container.querySelector('[aria-label="Attendance controls"] [role="status"]')).toHaveTextContent('Check-in updated · Checked in Ana Cruz');
    });

    it('on camera failure shows the reason to everyone, with Retry camera', async () => {
      const { container } = await renderStaffAttendance();
      await clickElement(findButtonByText(container, 'Scan QR'));
      const dialog = () => document.querySelector('[role="dialog"]')!;
      await vi.waitFor(() => expect(dialog().querySelector('[role="alert"]')).toHaveTextContent('Camera unavailable'));
      expect(dialog().querySelector('[role="alert"]')).toBeVisible();
      expect(dialog().querySelector('[role="alert"]')).not.toHaveClass('sr-only');
      expect(findButtonByText(dialog(), 'Enter ID instead')).toBeFalsy();
      expect(findButtonByText(dialog(), 'Retry camera')).toBeTruthy();
      expect(mockRecordAttendanceByCard).not.toHaveBeenCalled();
    });

    it('is ready for the next ID after an entry, unless the desk moved on to something else', async () => {
      mockRecordAttendanceByCard.mockResolvedValue({ success: true, data: { status: 'IN', message: 'Welcome, Maria Clara!', userId: 'stu-1', userName: 'Maria Clara' } });
      const { container } = await renderStaffAttendance();
      const field = container.querySelector('#attendance-card-id') as HTMLInputElement;
      const enter = async (id: string) => {
        await typeIntoInput(field, id);
        // The button that was pressed is disabled while it records, which drops the focus.
        (document.activeElement as HTMLElement).blur();
        await submitForm(field.form!);
        expect(container).toHaveTextContent('Welcome, Maria Clara!');
        expect(field).toHaveValue('');
      };
      await enter('LIB-1001');
      expect(document.activeElement).toBe(field);

      // A refused ID stays, ready to be corrected
      mockRecordAttendanceByCard.mockResolvedValueOnce({ success: false, error: 'Not recognized.' });
      await typeIntoInput(field, 'LIB-9');
      field.blur();
      await submitForm(field.form!);
      expect(container.querySelector('[role="alert"]')).toHaveTextContent('Not recognized.');
      expect(field).toHaveValue('LIB-9');
      expect(document.activeElement).toBe(field);

      const search = container.querySelector('input[type="search"]') as HTMLInputElement;
      let finish = (_: unknown) => {};
      mockRecordAttendanceByCard.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
      await typeIntoInput(field, 'LIB-1002');
      await submitForm(field.form!);
      search.focus();
      await act(async () => finish({ success: true, data: { status: 'OUT', message: 'Goodbye!', userId: 'stu-2', userName: 'Jose' } }));
      expect(container).toHaveTextContent('Goodbye!');
      expect(document.activeElement).toBe(search);
    });

    it('keeps the toolbar compact and switches between manual entry and filters without losing a draft', async () => {
      const { container } = await renderStaffAttendance();
      const disclosure = findButtonByText(container, 'Enter ID')!;
      const camera = findButtonByText(container, 'Scan QR')!;
      expect(disclosure).toHaveAttribute('aria-expanded', 'false');
      const form = container.querySelector('form[aria-label="Log attendance"]')!;
      expect(disclosure).toHaveAttribute('aria-controls', form.id);
      const field = form.querySelector('input')!;
      const toolbar = container.querySelector('[aria-label="Attendance controls"]')!;
      const filterToggle = findButtonByText(toolbar, 'Date range')!;
      const dates = toolbar.querySelector('form[aria-label="Date range"]')!;
      const sort = toolbar.querySelector('select[aria-label="Sort by"]')!;
      expect(toolbar.querySelectorAll('h2')).toHaveLength(0);
      expect(dates).not.toBeVisible();
      expect(sort).not.toBeVisible();
      await clickElement(disclosure);
      expect(disclosure).toHaveAttribute('aria-expanded', 'true');
      expect(document.activeElement).toBe(field);
      await typeIntoInput(field, 'LIB-1001');
      await clickElement(filterToggle);
      expect(disclosure).toHaveAttribute('aria-expanded', 'false');
      expect(filterToggle).toHaveAttribute('aria-expanded', 'true');
      expect(dates).toBeVisible();
      expect(sort).toBeVisible();
      expect(camera).toBeEnabled();
      const search = toolbar.querySelector('input[type="search"]');
      expect(search).toHaveAttribute('placeholder', 'Search logs');
      expect(camera.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await clickElement(disclosure);
      expect(filterToggle).toHaveAttribute('aria-expanded', 'false');
      expect(dates).not.toBeVisible();
      expect(field).toHaveValue('LIB-1001');
      expect(mockRecordAttendanceByCard).not.toHaveBeenCalled();
    });

    it('shows ALREADY_IN warning and disables Check-In for that person until they check out', async () => {
      const { container } = await renderStaffAttendance();
      const cardInput = container.querySelector('#attendance-card-id') as HTMLInputElement;
      const form = cardInput.closest('form')!;
      const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement;

      mockRecordAttendanceByCard.mockResolvedValueOnce({
        success: true,
        data: {
          status: 'ALREADY_IN',
          outcome: 'ALREADY_IN',
          userId: 'stu-1',
          userName: 'Maria Clara',
          recordedAt: '2026-11-14T08:30:00Z',
          message: 'You are already checked in',
          description: 'Maria Clara is already checked in.',
        },
      });

      await typeIntoInput(cardInput, 'LIB-1001');
      await submitForm(form);

      const alert = container.querySelector('[role="alert"]');
      expect(alert).toBeInTheDocument();
      expect(alert).toHaveTextContent('You are already checked in');
      expect(mockToastError).not.toHaveBeenCalled();
      // Check-In is disabled for Maria Clara
      expect(submitBtn).toBeDisabled();

      // Typing a different patron's ID re-enables Check-In for that other person
      await typeIntoInput(cardInput, 'LIB-2002');
      expect(submitBtn).not.toBeDisabled();

      // Re-typing Maria Clara's ID disables Check-In again until checkout
      await typeIntoInput(cardInput, 'LIB-1001');
      expect(submitBtn).toBeDisabled();

      // Switching to Check-Out enables submission so staff can check Maria Clara out
      await clickElement(findButtonByText(alert!, 'Switch to Check-Out'));
      expect(submitBtn).not.toBeDisabled();
      expect(submitBtn).toHaveTextContent(/^Check out$/);

      mockRecordAttendanceByCard.mockResolvedValueOnce({
        success: true,
        data: {
          status: 'OUT',
          outcome: 'CHECKED_OUT',
          userId: 'stu-1',
          userName: 'Maria Clara',
          recordedAt: '2026-11-14T10:00:00Z',
          message: 'Goodbye, Maria Clara!',
          description: 'Timed out successfully.',
        },
      });
      mockGetAttendanceHistoryPage.mockResolvedValue(attendancePage([
        makeAttendance({ check_out_at: '2026-11-14T10:00:00Z' }),
      ]));
      await submitForm(form);

      // Warning cleared and Check-In for LIB-1001 is no longer blocked
      expect(container.querySelector('[role="alert"]')).not.toBeInTheDocument();
      await chooseManualMode(container, 'Check in');
      await typeIntoInput(cardInput, 'LIB-1001');
      expect(submitBtn).not.toBeDisabled();
    });

    it('lets someone check in again once they check out at another desk, and keeps the others blocked', async () => {
      mockCreateClient.mockReturnValue(liveSocket);
      const { container } = await renderClient(withLive(<StaffAttendance initialHistory={attendancePage()} />));
      const cardInput = container.querySelector<HTMLInputElement>('#attendance-card-id')!;
      const submit = cardInput.form!.querySelector('button[type="submit"]')!;
      const warning = () => container.querySelector('[aria-label="Attendance controls"] [role="alert"]');
      const alreadyIn = async (userId: string, userName: string, id: string) => {
        mockRecordAttendanceByCard.mockResolvedValueOnce({
          success: true,
          data: { status: 'ALREADY_IN', outcome: 'ALREADY_IN', userId, userName, recordedAt: '2026-11-14T08:30:00Z', message: 'You are already checked in', description: '' },
        });
        await typeIntoInput(cardInput, id);
        await submitForm(cardInput.form);
      };
      await alreadyIn('stu-1', 'Maria Clara', 'LIB-1001');
      await alreadyIn('stu-2', 'Jose Rizal', 'LIB-2002');
      expect(warning()).toHaveTextContent('Jose Rizal must check out');
      // The same card in another letter case is the same person.
      await typeIntoInput(cardInput, ' lib-1001 ');
      expect(submit).toBeDisabled();

      await liveSocket.send('lumina:staff', 'attendance', 'UPDATE', [{ id: 'att-9', status: null, user_id: 'stu-2' }]);
      expect(warning()).toHaveTextContent('Maria Clara must check out');
      expect(submit).toBeDisabled();
      await typeIntoInput(cardInput, 'LIB-2002');
      expect(submit).toBeEnabled();

      await liveSocket.send('lumina:staff', 'attendance', 'UPDATE', [{ id: 'att-1', status: null, user_id: 'stu-1' }]);
      expect(warning()).toBeNull();
      await typeIntoInput(cardInput, 'LIB-1001');
      expect(submit).toBeEnabled();
    });

    it('keeps attendance status and search in the logs while report actions live in Analytics', async () => {
      const autoClosedRecord = makeAttendance({
        id: 'att-auto',
        check_in_at: '2026-11-13T09:00:00Z',
        check_out_at: '2026-11-13T17:00:00Z',
        notes: 'No Log Out',
      });
      const normalRecord = makeAttendance({
        id: 'att-normal',
        check_in_at: '2026-11-14T08:00:00Z',
        check_out_at: '2026-11-14T11:00:00Z',
        notes: null,
      });

      const { container } = await renderStaffAttendance([autoClosedRecord, normalRecord]);
      expect(container).toHaveTextContent('No Log Out');

      expect(container.querySelector('[aria-label="Search attendance by patron name or ID"]')).toBeInTheDocument();
      expect(findButtonByText(container, 'Export (.xlsx)')).toBeUndefined();
      expect(container.querySelector('[aria-label="Attendance log actions"]')).toBeNull();
    });

    it('shows the Manila date, both times and checkout status together in a stacked log', async () => {
      const record = makeAttendance({ check_in_at: '2026-11-13T16:30:00Z', check_out_at: '2026-11-13T17:45:00Z', notes: 'No Log Out' });
      const { container } = await renderStaffAttendance([record]);
      const log = container.querySelector('article')!;
      expect(log).toHaveTextContent('Maria Clara');
      expect(log).toHaveTextContent('2024-0001');
      expect(log).toHaveTextContent('Nov 14, 2026');
      expect(log).toHaveTextContent(/Check in\s*12:30 AM/);
      expect(log).toHaveTextContent(/Check out\s*01:45 AM/);
      expect(log).toHaveTextContent('No Log Out');
    });

    it('opens Gate Attendance Scanner modal and restores focus to trigger on Escape', async () => {
      const { container } = await renderStaffAttendance();

      const trigger = findButtonByText(container, 'Scan QR')!;
      expect(trigger).toBeDefined();
      // DialogContent checks getClientRects().length before restoring focus; simulate visible geometry in jsdom
      trigger.getClientRects = () =>
        [{ width: 100, height: 32, top: 0, left: 0, right: 100, bottom: 32 }] as unknown as DOMRectList;

      await act(async () => {
        trigger.focus();
      });
      await clickElement(trigger);

      const dialog = document.body.querySelector('[role="dialog"]');
      expect(dialog).toBeInTheDocument();
      expect(document.body).toHaveTextContent('Gate Attendance Scanner');
      const scannerMode = dialog?.querySelector('[aria-label="Scanner attendance mode"]')!;
      expect(scannerMode).toHaveClass('mx-auto', 'sm:w-fit');
      const scannerOut = findButtonByText(scannerMode, 'Check-Out')!;
      await clickElement(scannerOut);
      expect(scannerOut).toHaveAttribute('aria-pressed', 'true');
      expect(scannerOut).toHaveClass('text-primary');
      expect(scannerOut).toHaveTextContent(/^Check-Out$/);

      await pressKey(dialog, 'Escape');
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(document.body.querySelector('[role="dialog"]')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(trigger);
      expect(container.querySelector('form[aria-label="Log attendance"] button[type="submit"]')).toHaveTextContent(/^Check out$/);
    });

    it('opens all history by default and applies or clears dates from a disclosure', async () => {
      const open = makeAttendance({ id: 'open', check_in_at: '2026-11-13T16:00:00Z' });
      const closed = makeAttendance({ id: 'closed', check_in_at: '2026-11-14T02:00:00Z', check_out_at: '2026-11-14T03:00:00Z' });
      const older = makeAttendance({ id: 'older', check_in_at: '2026-11-12T05:00:00Z', profiles: { full_name: 'Earlier Patron' } });
      const archive = makeAttendance({ id: 'archive', check_in_at: '2024-03-01T05:00:00Z', profiles: { full_name: 'Matching Patron' } });
      const all = [open, closed, older];
      const { container } = await renderStaffAttendance(all);
      expect(container).not.toHaveTextContent('closed today');
      expect(findButtonByText(container, 'Today')).toBeUndefined();
      expect(findButtonByText(container, 'All History')).toBeUndefined();
      expect(container.querySelector('tbody')).toHaveTextContent('Earlier Patron');
      const filters = container.querySelector('[aria-label="Attendance controls"]')!;
      const toggle = findButtonByText(filters, 'Date range')!;
      const search = filters.querySelector<HTMLInputElement>('input[type="search"]')!;
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await clickElement(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const [from, to] = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
      expect(from).toBeVisible();
      await typeIntoInput(from, '2024-03-02');
      await typeIntoInput(to, '2024-03-01');
      await submitForm(from.form!);
      expect(container.querySelector('[role="alert"]')).toHaveTextContent('To date on or after the From date');
      expect(mockGetAttendanceHistoryPage).not.toHaveBeenCalled();
      expect(container.querySelector('tbody')).toHaveTextContent('Earlier Patron');

      await typeIntoInput(from, '2024-03-01');
      mockGetAttendanceHistoryPage.mockResolvedValueOnce(attendancePage([archive]));
      await submitForm(from.form!);
      await vi.waitFor(() => expect(container.querySelector('tbody')).toHaveTextContent('Matching Patron'));
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveAccessibleName('Date range: Mar 1, 2024');
      expect(from).not.toBeVisible();
      expect(document.activeElement).toBe(toggle);
      expect(mockGetAttendanceHistoryPage).toHaveBeenLastCalledWith({ page: 1, dateRange: { from: '2024-03-01', to: '2024-03-01' } });

      vi.useFakeTimers();
      mockGetAttendanceHistoryPage.mockResolvedValueOnce(attendancePage());
      await typeIntoInput(search, 'Earlier Patron');
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(mockGetAttendanceHistoryPage).toHaveBeenLastCalledWith({
        page: 1, search: 'Earlier Patron', dateRange: { from: '2024-03-01', to: '2024-03-01' },
      });
      expect(container).toHaveTextContent('No logs found');
      expect(container).toHaveTextContent('No visits match your search or dates.');
      expect(container).not.toHaveTextContent('Matching Patron');
      mockGetAttendanceHistoryPage.mockResolvedValueOnce(attendancePage([older]));
      await clickElement(toggle);
      expect(filters.querySelector('form[aria-label="Date range"]')).toHaveTextContent('Mar 1, 2024');
      await clickElement(findButtonByText(filters, 'Clear dates'));
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(container.querySelector('tbody')).toHaveTextContent('Earlier Patron');
      expect(toggle).toHaveTextContent('Date range');
      expect(document.activeElement).toBe(toggle);
      expect(search).toHaveValue('Earlier Patron');
    });

    it('starts an empty log with what will appear, and mentions dates only when some are set', async () => {
      const staff = await renderStaffAttendance([]);
      expect(staff.container).toHaveTextContent('No visits yet');
      expect(staff.container).toHaveTextContent('Visits will appear here after a patron checks in.');
      expect(staff.container).not.toHaveTextContent('match your search');

      const patron = await renderClient(<PersonalAttendance records={[]} />);
      expect(patron.container).toHaveTextContent('Your library visits will appear here after you check in.');
      await typeIntoInput(patron.container.querySelector<HTMLInputElement>('input[type="date"]')!, '2026-11-01');
      expect(patron.container).toHaveTextContent('No logs found');
      expect(patron.container).toHaveTextContent('No visits match your search or dates.');
      await clickElement(findButtonByText(patron.container, 'Clear dates'));
      expect(patron.container).toHaveTextContent('No visits yet');
    });

    it('retries a failed date lookup and discards draft changes on Escape', async () => {
      const record = makeAttendance();
      const { container } = await renderStaffAttendance([record]);
      const toggle = findButtonByText(container, 'Date range')!;
      await clickElement(toggle);
      const from = container.querySelector<HTMLInputElement>('input[type="date"]')!;
      await typeIntoInput(from, '2026-11-13');
      await pressKey(from, 'Escape');
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(document.activeElement).toBe(toggle);
      await clickElement(toggle);
      expect(from).toHaveValue('');
      await typeIntoInput(from, '2026-11-14');
      mockGetAttendanceHistoryPage.mockRejectedValueOnce(new Error('Network failure'));
      await submitForm(from.form!);
      await vi.waitFor(() => expect(container.querySelector('[role="alert"]:not([hidden])')).toHaveTextContent("Couldn't load attendance records"));
      mockGetAttendanceHistoryPage.mockResolvedValueOnce(attendancePage([record]));
      await clickElement(findButtonByText(container, 'Retry'));
      await vi.waitFor(() => expect(container.querySelector('tbody')).toHaveTextContent('Maria Clara'));
      expect(findButtonByText(container, 'Retry')).toBeUndefined();
      expect(mockGetAttendanceHistoryPage).toHaveBeenLastCalledWith({ page: 1, dateRange: { from: '2026-11-14' } });
    });

    it('keeps staff search and dates, resets pagination, and requests a newly sorted database window', async () => {
      const initial = Array.from({ length: 12 }, (_, index) => makeAttendance({ id: `attendance-${index}` }));
      const oldest = makeAttendance({ id: 'older', profiles: { full_name: 'Oldest matching patron' } });
      const { container } = await renderStaffAttendance(initial);
      const filters = container.querySelector('[aria-label="Attendance controls"]')!;
      expect(mockGetAttendanceHistoryPage).not.toHaveBeenCalled();

      vi.useFakeTimers();
      mockGetAttendanceHistoryPage.mockImplementation(async ({ page }) => attendancePage(initial, page));
      await typeIntoInput(filters.querySelector<HTMLInputElement>('input[type="search"]'), 'match');
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      await clickElement(findButtonByText(filters, 'Date range'));
      const from = filters.querySelector<HTMLInputElement>('input[type="date"]')!;
      await typeIntoInput(from, '2025-01-01');
      await submitForm(from.form!);
      await clickElement(container.querySelector('[aria-label="Next page"]'));
      expect(container.querySelector('[aria-label="Page 2 of 2"]')).toBeInTheDocument();
      mockGetAttendanceHistoryPage.mockClear();
      const pending = Promise.withResolvers<ReturnType<typeof attendancePage>>();
      mockGetAttendanceHistoryPage.mockReturnValueOnce(pending.promise);
      await clickElement(container.querySelector('th button[aria-label="Sort by Check Out"]'));
      expect(mockGetAttendanceHistoryPage).toHaveBeenCalledExactlyOnceWith({
        page: 1, search: 'match', sort: 'checkout-desc', dateRange: { from: '2025-01-01' },
      });
      expect(container.querySelector('[aria-busy="true"] tbody tr')).toHaveTextContent('Maria Clara');
      await act(async () => { pending.resolve(attendancePage([oldest, ...initial])); });
      expect(container.querySelector('tbody tr')).toHaveTextContent('Oldest matching patron');
      expect(container.querySelector('[aria-label="Page 1 of 2"]')).toBeInTheDocument();
      expect(container.querySelector('th[aria-sort="descending"]')).toHaveTextContent('Check Out');
    });

    it('renders personal student view with All-Time History and Still in library badge', async () => {
      const handle = await renderClient(<PersonalAttendance records={[makeAttendance({ check_out_at: null })]} />);

      expect(handle.container).toHaveTextContent('All-Time History');
      expect(handle.container).toHaveTextContent('Still in library');
      expect(handle.container.querySelector('#attendance-card-id')).not.toBeInTheDocument();
      expect(findButtonByText(handle.container, 'Enter ID')).toBeUndefined();
      expect(findButtonByText(handle.container, 'Scan QR')).toBeUndefined();
      expect(findButtonByText(handle.container, 'Date range')).toBeUndefined();
    });

    it('filters the personal history by a Manila date range and clears it (P2-ATT-002)', async () => {
      const handle = await renderClient(<PersonalAttendance records={[
        makeAttendance({ id: 'new', check_in_at: '2026-11-14T08:30:00Z', check_out_at: '2026-11-14T09:30:00Z' }),
        makeAttendance({ id: 'old', check_in_at: '2024-03-01T00:30:00Z', check_out_at: '2024-03-01T03:45:00Z' }),
      ]} />);

      const [fromInput, toInput] = Array.from(handle.container.querySelectorAll<HTMLInputElement>('input[type="date"]'));
      const rowCount = () => handle.container.querySelectorAll('tbody tr').length;
      expect(fromInput).toHaveAccessibleName('From');
      expect(toInput).toHaveAccessibleName('To');
      expect(fromInput).toHaveClass('sm:w-40');
      expect(toInput).toHaveClass('sm:w-40');
      expect(fromInput.closest('.app-toolbar-row')).toHaveClass('sm:items-end');
      expect(handle.container.querySelector('.app-toolbar-row p')).toHaveClass('sm:h-11');
      expect(handle.container.querySelector('.record-table-head th[aria-sort]')).toHaveTextContent('Check In');
      expect(rowCount()).toBe(2);

      await typeIntoInput(fromInput, '2024-03-01');
      await typeIntoInput(toInput, '2024-03-01');
      expect(handle.container).toHaveTextContent('Filtered History');
      expect(rowCount()).toBe(1);
      expect(handle.container).toHaveTextContent('Mar 01, 2024');

      await clickElement(findButtonByText(handle.container, 'Clear dates'));
      expect(handle.container).toHaveTextContent('All-Time History');
      expect(rowCount()).toBe(2);
    });

    it('orders the full personal date result before slicing and keeps open sessions last both ways', async () => {
      const { container } = await renderClient(<PersonalAttendance records={[
        ...Array.from({ length: 11 }, (_, index) => {
          const day = String(12 - index).padStart(2, '0');
          return makeAttendance({ id: day, check_in_at: `2026-11-${day}T00:00:00Z`, check_out_at: `2026-11-${day}T02:00:00Z` });
        }),
        makeAttendance({ id: 'open', check_in_at: '2026-11-01T00:00:00Z' }),
        makeAttendance({ id: 'outside-filter', check_in_at: '2024-03-01T00:30:00Z', check_out_at: '2024-03-01T01:30:00Z' }),
      ]} />);
      await typeIntoInput(container.querySelector<HTMLInputElement>('input[type="date"]'), '2026-11-01');
      await clickElement(container.querySelector('[aria-label="Next page"]'));
      expect(container.querySelector('[aria-label="Page 2 of 2"]')).toBeInTheDocument();

      const sort = container.querySelector<HTMLSelectElement>('select[aria-label="Sort by"]')!;
      await act(async () => {
        sort.value = 'checkout-asc';
        sort.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(container.querySelector('tbody tr')).toHaveTextContent('Nov 02, 2026');
      expect(container.querySelector('th[aria-sort="ascending"]')).toHaveTextContent('Check Out');
      expect(container.querySelector('[aria-label="Page 1 of 2"]')).toBeInTheDocument();
      expect(container.querySelector('tbody')).not.toHaveTextContent('Still in library');

      await clickElement(container.querySelector('th[aria-sort="ascending"] button'));
      expect(container.querySelector('tbody tr')).toHaveTextContent('Nov 12, 2026');
      expect(container.querySelector('th[aria-sort="descending"]')).toHaveTextContent('Check Out');
      expect(container.querySelector('tbody')).not.toHaveTextContent('Still in library');
      await clickElement(container.querySelector('[aria-label="Next page"]'));
      expect(Array.from(container.querySelectorAll('tbody tr')).at(-1)).toHaveTextContent('Still in library');
      expect(mockGetAttendanceHistoryPage).not.toHaveBeenCalled();
    });
  });

  describe('PolicyField', () => {
    it('displays PHP / Day unit for overdue_fine_per_day and validates numeric bounds', async () => {
      const onChange = vi.fn();
      const onInvalidChange = vi.fn();

      const handle = await renderClient(
        <TooltipProvider>
          <PolicyField
            policyKey="overdue_fine_per_day"
            value="5"
            initialValue="5"
            onChange={onChange}
            onInvalidChange={onInvalidChange}
            disabled={false}
          />
        </TooltipProvider>
      );

      expect(handle.container).toHaveTextContent('Daily Overdue Fine');
      expect(handle.container).toHaveTextContent('PHP / Day');

      // The fine is fixed at 5 PHP: it is shown as text with a "Fixed" tag, with no input box to type into.
      expect(handle.container.querySelector('input')).toBeNull();
      const shown = handle.container.querySelector('output') as HTMLOutputElement;
      expect(shown).toHaveAttribute('aria-label', 'Daily Overdue Fine (php / day)');
      expect(shown.labels?.[0]).toHaveTextContent('Daily Overdue Fine');
      expect(shown).toHaveTextContent('5');
      expect(shown.parentElement).toHaveTextContent('PHP / Day');
      expect(shown.parentElement).toHaveTextContent('Fixed');
      expect(onChange).not.toHaveBeenCalled();
      expect(handle.container).toHaveTextContent('A fixed penalty of 5 PHP for each calendar day a borrowed book is overdue. The rate is set by the school and cannot be changed here.');
    });

    it('shows borrowing durations, book limit, hold window, and active holds as fixed text with no input element', async () => {
      const handle = await renderClient(
        <TooltipProvider>
          <PolicyField policyKey="borrow_period_days" value="5" initialValue="5" onChange={vi.fn()} disabled={false} />
          <PolicyField policyKey="nonfiction_borrow_period_days" value="3" initialValue="3" onChange={vi.fn()} disabled={false} />
          <PolicyField policyKey="max_borrow_limit" value="2" initialValue="2" onChange={vi.fn()} disabled={false} />
          <PolicyField policyKey="hold_expiry_days" value="3" initialValue="3" onChange={vi.fn()} disabled={false} />
          <PolicyField policyKey="max_reservations_per_student" value="2" initialValue="2" onChange={vi.fn()} disabled={false} />
        </TooltipProvider>
      );
      expect(handle.container.querySelector('input')).toBeNull();
      const fiction = handle.container.querySelector('output[aria-label="Borrowing Duration (Fiction) (days)"]');
      const nonfiction = handle.container.querySelector('output[aria-label="Borrowing Duration (Non-fiction) (days)"]');
      const books = handle.container.querySelector('output[aria-label="Maximum Books Allowed (books)"]');
      const holdWindow = handle.container.querySelector('output[aria-label="Pickup Hold Window (days)"]') as HTMLOutputElement;
      const activeHolds = handle.container.querySelector('output[aria-label="Maximum Active Holds (books)"]') as HTMLOutputElement;
      expect(fiction).toHaveTextContent('5');
      expect(nonfiction).toHaveTextContent('3');
      expect(books).toHaveTextContent('2');
      expect(holdWindow).toHaveTextContent('3');
      expect(holdWindow.parentElement).toHaveTextContent('Days');
      expect(holdWindow.parentElement).toHaveTextContent('Fixed');
      expect(activeHolds).toHaveTextContent('2');
      expect(activeHolds.parentElement).toHaveTextContent('Books');
      expect(activeHolds.parentElement).toHaveTextContent('Fixed');
      expect(handle.container).toHaveTextContent('Days a non-fiction title can be kept');
      expect(handle.container).toHaveTextContent('Set by the school and cannot be changed here.');
      expect(handle.container.querySelectorAll('output')).toHaveLength(5);
    });

    it('still lets an editable number (Due Date Reminder Timing) be typed within 1-7, snapping past the maximum', async () => {
      const onChange = vi.fn();
      const onInvalidChange = vi.fn();
      const handle = await renderClient(
        <TooltipProvider>
          <PolicyField policyKey="due_soon_reminder_days" value="1" initialValue="1" onChange={onChange}
            onInvalidChange={onInvalidChange} disabled={false} />
        </TooltipProvider>
      );
      expect(handle.container.querySelector('output')).toBeNull();
      const input = handle.container.querySelector('input') as HTMLInputElement;
      expect(input.readOnly).toBe(false);

      await typeIntoInput(input, '4');
      expect(onInvalidChange).toHaveBeenLastCalledWith(false);
      expect(onChange).toHaveBeenLastCalledWith('4');

      await typeIntoInput(input, '999');
      expect(input.value).toBe('7');
      expect(onChange).toHaveBeenLastCalledWith('7');
      expect(handle.container.querySelector('[role="alert"]')).toBeNull();

      await typeIntoInput(input, '');
      expect(onInvalidChange).toHaveBeenLastCalledWith(true);
      expect(handle.container.querySelector('[role="alert"]')).toHaveTextContent('Enter a value.');
    });

    it('displays Days/Books units and Modified badge when value differs from initialValue', async () => {
      const handle = await renderClient(
        <TooltipProvider>
          <PolicyField
            policyKey="due_soon_reminder_days"
            value="3"
            initialValue="1"
            onChange={vi.fn()}
            disabled={false}
          />
        </TooltipProvider>
      );
      expect(handle.container).toHaveTextContent('Days');
      expect(handle.container).toHaveTextContent('Modified');

      await handle.rerender(
        <TooltipProvider>
          <PolicyField
            policyKey="max_reservations_per_student"
            value="2"
            initialValue="2"
            onChange={vi.fn()}
            disabled={false}
          />
        </TooltipProvider>
      );
      expect(handle.container).toHaveTextContent('Books');
      expect(handle.container).toHaveTextContent('Fixed');
      expect(handle.container.querySelector('input')).toBeNull();
      expect(handle.container).not.toHaveTextContent('Modified');
    });

    it('renders time input for library_closing_time and rejects an impossible time with a plain message', async () => {
      const onChange = vi.fn();
      const onInvalidChange = vi.fn();

      const handle = await renderClient(
        <TooltipProvider>
          <PolicyField
            policyKey="library_closing_time"
            value="17:00"
            initialValue="17:00"
            onChange={onChange}
            onInvalidChange={onInvalidChange}
            disabled={false}
          />
        </TooltipProvider>
      );

      expect(handle.container).toHaveTextContent('Library Closing Time');
      // The picker shows the device's own clock format (e.g. 5:00 PM), so the text never claims 24-hour.
      expect(handle.container).not.toHaveTextContent('24-hour');
      expect(handle.container).not.toHaveTextContent('HH:MM');
      const input = handle.container.querySelector('input') as HTMLInputElement;
      expect(input).toHaveAttribute('type', 'time');
      expect(input).toHaveAttribute('aria-label', 'Library Closing Time');

      await typeIntoInput(input, '19:30');
      expect(onInvalidChange).toHaveBeenLastCalledWith(false);
      expect(onChange).toHaveBeenLastCalledWith('19:30');
      expect(handle.container.querySelector('[role="alert"]')).toBeNull();

      await typeIntoInput(input, '25:00');
      expect(onInvalidChange).toHaveBeenLastCalledWith(true);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(handle.container.querySelector('[role="alert"]')).toHaveTextContent(
        // jsdom empties an impossible time input value, as browsers do, so either message may show.
        /^(Enter a valid time, e\.g\. 5:00 PM\.|Enter a closing time\.)$/
      );
      expect(handle.container.querySelector('[role="alert"]')).not.toHaveTextContent('HH:MM');

      await typeIntoInput(input, '');
      expect(onInvalidChange).toHaveBeenLastCalledWith(true);
      expect(handle.container.querySelector('[role="alert"]')).toHaveTextContent('Enter a closing time.');
    });
  });

  describe('Common & Catalog Components', () => {
    it('LuminaTable renders rows, handles click & keyboard Enter, and renders empty state action', async () => {
      interface Row {
        id: string;
        name: string;
      }
      const columns: LuminaColumn<Row>[] = [{ header: 'Name', accessor: 'name' }];
      const onRowClick = vi.fn();
      const onClear = vi.fn();

      const handle = await renderClient(
        <LuminaTable
          data={[{ id: '1', name: 'Clean Code' }]}
          columns={columns}
          onRowClick={onRowClick}
        />
      );

      const desktopRow = handle.container.querySelector('tbody tr');
      expect(desktopRow).toHaveTextContent('Clean Code');
      await clickElement(desktopRow);
      await pressKey(desktopRow, 'Enter');
      expect(onRowClick).toHaveBeenCalledTimes(2);
      expect(onRowClick).toHaveBeenCalledWith({ id: '1', name: 'Clean Code' });

      await handle.rerender(
        <LuminaTable
          data={[]}
          columns={columns}
          emptyState={{
            title: 'No books',
            description: 'Nothing here',
            action: { label: 'Reset', onClick: onClear },
          }}
        />
      );
      expect(handle.container).toHaveTextContent('No books');
      await clickElement(findButtonByText(handle.container, 'Reset'));
      expect(onClear).toHaveBeenCalledTimes(1);
    });

    it('StatusBadge shows an active account as good and an active borrow as still out; RoleBadge names each role', async () => {
      const { container } = await renderClient(
        <div>
          <StatusBadge status="ACTIVE" />
          <StatusBadge status="SUSPENDED" />
          <StatusBadge status="GRADUATED" />
          <StatusBadge status="ACTIVE" borrow />
          <StatusBadge status="OVERDUE" borrow />
          <RoleBadge role="super_admin" />
          <RoleBadge role="admin" />
          <RoleBadge role="librarian" />
          <RoleBadge role="library_staff" />
          <RoleBadge role="patron" />
          <RoleBadge role="guest" />
        </div>
      );

      const badges = [...container.querySelectorAll('span')].slice(0, 5);
      expect(badges.map((badge) => [badge.textContent, [...badge.classList].find((name) => name.startsWith('status-'))])).toEqual([
        ['Active', 'status-success'],
        ['Suspended', 'status-danger'],
        ['Graduated', 'status-neutral'],
        ['Active', 'status-neutral'],
        ['Overdue', 'status-danger'],
      ]);
      expect(container).toHaveTextContent('Super Admin');
      expect(container).toHaveTextContent('Administrator');
      expect(container).toHaveTextContent('Librarian');
      expect(container).toHaveTextContent('Library Staff');
      expect(container).toHaveTextContent('Patron');
      expect(container).toHaveTextContent('guest');
      expect(ROLE_LABELS.patron).toBe('Patron');
      expect(ROLE_LABELS.library_staff).toBe('Library Staff');
      expect(getRoleLabel('library_staff')).toBe('Library Staff');
      expect(getRoleLabel('patron')).toBe('Patron');
    });

    it('CompactPagination displays range and triggers onPageChange with boundary disabled states', async () => {
      const onPageChange = vi.fn();
      const handle = await renderClient(
        <CompactPagination page={1} totalItems={25} pageSize={10} onPageChange={onPageChange} />
      );

      expect(handle.container).toHaveTextContent('Showing 1-10 of 25');
      const prevBtn = handle.container.querySelector('button[aria-label="Previous page"]') as HTMLButtonElement;
      const nextBtn = handle.container.querySelector('button[aria-label="Next page"]') as HTMLButtonElement;
      expect(prevBtn).toBeDisabled();
      expect(nextBtn).not.toBeDisabled();

      await clickElement(nextBtn);
      expect(onPageChange).toHaveBeenCalledWith(2);

      await handle.rerender(
        <CompactPagination page={3} totalItems={25} pageSize={10} onPageChange={onPageChange} />
      );
      expect(handle.container).toHaveTextContent('Showing 21-25 of 25');
      expect(handle.container.querySelector('button[aria-label="Next page"]')).toBeDisabled();
    });

    it('NotificationItem marks read and routes on click, or delegates to onOpen when supplied', async () => {
      const onMarkRead = vi.fn();
      const onOpen = vi.fn();
      const notification = {
        id: 'notif-1',
        user_id: 'u-1',
        title: 'Overdue Notice',
        content: 'Please return your book.',
        type: 'OVERDUE' as const,
        priority: 'high' as const,
        is_read: false,
        metadata: {},
        created_at: new Date().toISOString(),
      };

      const handle = await renderClient(
        <NotificationItem notification={notification} onMarkRead={onMarkRead} />
      );

      expect(handle.container).toHaveTextContent('Unread: Overdue Notice');
      const markBtn = handle.container.querySelector('button[aria-label=\'Mark "Overdue Notice" as read\']');
      await clickElement(markBtn);
      expect(onMarkRead).toHaveBeenCalledWith('notif-1');
      expect(mockRouterPush).not.toHaveBeenCalled();

      const rowBtn = findButtonByText(handle.container, 'Overdue Notice');
      await clickElement(rowBtn);
      expect(onMarkRead).toHaveBeenCalledTimes(2);
      expect(mockRouterPush).toHaveBeenCalledWith('/history');

      await handle.rerender(
        <NotificationItem notification={notification} onMarkRead={onMarkRead} onOpen={onOpen} />
      );
      await clickElement(findButtonByText(handle.container, 'Overdue Notice'));
      expect(onOpen).toHaveBeenCalledWith(notification);
    });

    it('FieldGroup links Label htmlFor with Input via FieldControlIdContext', async () => {
      const { container } = await renderClient(
        <FieldGroup label="Library Card Number">
          <Input placeholder="Enter card" />
        </FieldGroup>
      );

      const label = container.querySelector('label');
      const input = container.querySelector('input');
      expect(label?.getAttribute('for')).toBeTruthy();
      expect(input?.getAttribute('id')).toBe(label?.getAttribute('for'));
    });

    it('Input stops the mouse wheel from changing a focused number field but leaves other inputs alone', async () => {
      const onWheel = vi.fn();
      const { container } = await renderClient(
        <div>
          <Input type="number" aria-label="Days" defaultValue="5" onWheel={onWheel} />
          <Input type="text" aria-label="Name" defaultValue="Ana" />
        </div>
      );
      const [days, name] = Array.from(container.querySelectorAll('input'));

      // Wheel over a focused number field: it loses focus, so the browser scrolls the page instead of stepping the value.
      days.focus();
      expect(document.activeElement).toBe(days);
      await act(async () => { days.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 })); });
      expect(document.activeElement).not.toBe(days);
      expect(days.value).toBe('5');
      expect(onWheel).toHaveBeenCalledTimes(1);

      // Wheel over an unfocused number field does nothing to focus elsewhere.
      name.focus();
      await act(async () => { days.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 })); });
      expect(document.activeElement).toBe(name);
      expect(onWheel).toHaveBeenCalledTimes(2);

      // A text field keeps focus on wheel.
      await act(async () => { name.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 })); });
      expect(document.activeElement).toBe(name);
    });

    it('ReserveTitleButton reports the pickup hold it got and refreshes the counts on the page', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, status: 'READY', hold_expires_at: '2026-12-01T00:00:00Z' }),
      });
      vi.stubGlobal('fetch', fetchMock);
      mockRouterRefresh.mockClear();
      function Parent() {
        const [reservation, setReservation] = React.useState<ReservationInfo>();
        return <ReserveTitleButton bookId="book-1" isAvailable reservation={reservation} onReserveSuccess={setReservation} />;
      }
      const handle = await renderClient(<Parent />);
      await clickElement(findButtonByText(handle.container, 'Reserve for Pickup'));

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/circulation/reservations',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ bookId: 'book-1' }) })
      );
      expect(mockToastSuccess).toHaveBeenCalledWith('Reserved! Your copy is ready for pickup. Pick it up by Dec 1.');
      expect(handle.container).toHaveTextContent('Ready (until Dec 1)');
      expect(mockRouterRefresh).toHaveBeenCalledOnce();

      await handle.rerender(<ReserveTitleButton bookId="book-2" isAvailable={false} reservation={{ status: 'ACTIVE', queuePosition: 3 }} />);
      expect(findButtonByText(handle.container, 'Your Queue #3')).toBeDisabled();
    });

    it('CategoryDialog auto-generates slug for new categories and validates submission', async () => {
      const onSave = vi.fn();
      function DialogHarness() {
        const [formData, setFormData] = React.useState({
          name: '',
          slug: '',
          description: '',
        });
        return (
          <TooltipProvider>
            <CategoryDialog
              isOpen={true}
              onOpenChange={vi.fn()}
              editingId={null}
              formData={formData}
              setFormData={setFormData}
              onSave={onSave}
              loading={false}
            />
          </TooltipProvider>
        );
      }

      await renderClient(<DialogHarness />);

      const nameInput = document.body.querySelector('#name') as HTMLInputElement;
      const slugInput = document.body.querySelector('#slug') as HTMLInputElement;
      const saveBtn = findButtonByText(document.body, 'Add Category')!;
      expect(saveBtn).toBeDisabled();

      await typeIntoInput(nameInput, 'Computer Science');
      expect(slugInput.value).toBe('computer-science');
      expect(saveBtn).not.toBeDisabled();

      await clickElement(saveBtn);
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    it('CancelReservationDialog shows hold warning when isReady and invokes onConfirmCancel', async () => {
      const onConfirmCancel = vi.fn();
      await renderClient(
        <CancelReservationDialog
          open={true}
          onOpenChange={vi.fn()}
          bookTitle="Domain-Driven Design"
          isCancelling={false}
          onConfirmCancel={onConfirmCancel}
          isReady={true}
        />
      );

      expect(document.body).toHaveTextContent('Cancel Reservation?');
      expect(document.body).toHaveTextContent('currently held for you');
      expect(document.body).toHaveTextContent('Domain-Driven Design');

      await clickElement(findButtonByText(document.body, 'Yes, Cancel'));
      expect(onConfirmCancel).toHaveBeenCalledTimes(1);
    });
  });
});
