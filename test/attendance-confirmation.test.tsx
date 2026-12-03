import { act, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { recordAttendanceByCard, getAttendanceHistory } from '@/lib/actions/attendance';
import { AttendanceClient } from '@/app/(authenticated)/attendance/AttendanceClient';
import { attendancePage } from './helpers/attendance';

vi.mock('@/lib/actions/attendance', () => ({
  recordAttendanceByCard: vi.fn(),
  getAttendanceHistory: vi.fn(),
  getAttendanceHistoryPage: vi.fn(async () => attendancePage()),
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: vi.fn(),
  }),
}));
const { scan } = vi.hoisted(() => ({ scan: { onScan: async (_value: string) => {} } }));
vi.mock('@/hooks/use-scan-feedback', () => ({ useScanFeedback: () => ({ playScanCue: vi.fn() }) }));
vi.mock('@/hooks/use-scanner', () => ({
  useScanner: (options: { onScan: (value: string) => Promise<void> }) => { scan.onScan = options.onScan; return ({
    cameraOpen: false, startScanner: vi.fn(), stopCamera: vi.fn(),
    scannerId: 'test-scanner', cameraIssue: null,
  }); },
}));

it('does not register a camera read until the librarian confirms it and passes explicit mode', async () => {
 (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
 vi.mocked(getAttendanceHistory).mockResolvedValue([]);
 vi.mocked(recordAttendanceByCard).mockResolvedValue({
   success: true,
   data: {
     status: 'IN',
     outcome: 'CHECKED_IN',
     userId: 'stu-1',
     userName: 'Student',
     recordedAt: new Date().toISOString(),
     message: 'Welcome',
     description: 'Timed in successfully.',
   },
 });
 const el = document.body.appendChild(document.createElement('div')); const root = createRoot(el); const records = Promise.resolve([]);
 try {
  const history = Promise.resolve(attendancePage());
  await act(async () => root.render(<Suspense><AttendanceClient personalHistoryPromise={records} systemTodayPromise={records} systemHistoryPromise={history} isStaff userId="staff" /></Suspense>));
  await act(async () => el.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!.click());
  await act(async () => scan.onScan('CARD-123'));
  await act(async () => scan.onScan('DIFFERENT-CARD'));
  expect(recordAttendanceByCard).not.toHaveBeenCalled();
  const register = Array.from(document.querySelectorAll('button')).find(button => button.textContent?.includes('Register Check-In'));
  expect(register).toBeDefined();
  await act(async () => { register!.click(); register!.click(); });
  expect(recordAttendanceByCard).toHaveBeenCalledTimes(1);
  expect(recordAttendanceByCard).toHaveBeenCalledWith({ cardNumber: 'CARD-123', mode: 'in', isManual: false });
 } finally { act(() => root.unmount()); el.remove(); }
});
