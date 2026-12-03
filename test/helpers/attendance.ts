import type { AttendanceHistoryPage, AttendanceRecord } from '@/lib/actions/attendance';

export function attendancePage(records: AttendanceRecord[] = [], page = 1): AttendanceHistoryPage {
  const pageSize = 10;
  return { records: records.slice((page - 1) * pageSize, page * pageSize), total: records.length, page, pageSize };
}
