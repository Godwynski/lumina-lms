import { describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS } from '@/lib/demo/accounts';
import {
  buildDemoFixtures, DEMO_PATRONS, FINE_PER_DAY, HOLD_DAYS, LOAN_DAYS, manilaDay, MAX_LOANS, MAX_RESERVATIONS,
} from '@/lib/demo/fixtures';
import { assertDemoOnly } from '@/lib/demo/load';

const DAY = 86_400_000;
const ids = { patrons: ['paolo', ...DEMO_PATRONS.map((_, index) => `patron-${index}`)], librarian: 'librarian', staff: 'staff' };
const time = (value: string | null) => Date.parse(value!);
const minuteOfDay = (value: string) => new Date(time(value) + 8 * 3_600_000).getUTCHours() * 60 + new Date(time(value)).getUTCMinutes();

// Early morning, midday, evening, a Sunday, a Monday after it, and a year boundary.
const moments = ['2026-11-30T00:10:00Z', '2026-12-02T04:30:00Z', '2026-12-04T06:00:00Z', '2026-12-04T13:00:00Z', '2026-12-06T06:00:00Z', '2026-12-07T01:00:00Z', '2027-01-04T08:00:00Z'];

describe.each(moments)('demo fixtures generated at %s', (moment) => {
  const now = new Date(moment);
  const data = buildDemoFixtures(ids, now);
  const copies = new Map(data.copies.map((copy) => [copy.id, copy]));
  const books = new Map(data.books.map((book) => [book.id, book]));
  const visitsOf = (user: string) => data.attendance.filter((row) => row.user_id === user);
  const duringVisit = (user: string, at: string) => visitsOf(user).some((row) =>
    time(row.check_in_at) <= time(at) && (row.check_out_at === null || time(at) <= time(row.check_out_at)));

  it('has unique ids and gives the same data for the same time', () => {
    expect(buildDemoFixtures(ids, now)).toEqual(data);
    for (const rows of Object.values(data)) expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
  });

  it('gives every title a distinct valid ISBN, a known category, a section and copies', () => {
    const isbns = data.books.map((book) => book.isbn);
    expect(new Set(isbns).size).toBe(isbns.length);
    for (const isbn of isbns) {
      expect(isbn).toMatch(/^97[89]\d{10}$/);
      expect([...isbn].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1), 0) % 10).toBe(0);
    }
    for (const book of data.books) {
      expect(data.categories.some((category) => category.id === book.category_id)).toBe(true);
      expect(book.section && book.author && book.location).toBeTruthy();
      expect(data.copies.filter((copy) => copy.book_id === book.id).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('records nothing in the future and nothing before the copy existed', () => {
    const past = [
      ...data.loans.flatMap((row) => [row.borrowed_at, row.returned_at, row.fine_settled_at]),
      ...data.reservations.flatMap((row) => [row.reserved_at, row.fulfilled_at]),
      ...data.attendance.flatMap((row) => [row.check_in_at, row.check_out_at]),
      ...data.notifications.map((row) => row.created_at), ...data.auditLogs.map((row) => row.created_at),
    ];
    for (const value of past) if (value) expect(time(value)).toBeLessThanOrEqual(now.getTime());
    for (const loan of data.loans) expect(time(copies.get(loan.book_copy_id)!.created_at)).toBeLessThan(time(loan.borrowed_at));
  });

  it('keeps visits inside opening hours, closed on Sundays, one at a time, and tied to circulation', () => {
    for (const row of data.attendance) {
      expect(new Date(manilaDay(time(row.check_in_at)) * DAY).getUTCDay()).not.toBe(0);
      expect(minuteOfDay(row.check_in_at)).toBeGreaterThanOrEqual(8 * 60);
      if (row.check_out_at) {
        expect(time(row.check_out_at)).toBeGreaterThan(time(row.check_in_at));
        expect(minuteOfDay(row.check_out_at)).toBeLessThanOrEqual(17 * 60);
      } else expect(manilaDay(time(row.check_in_at))).toBe(manilaDay(now.getTime()));
    }
    for (const user of ids.patrons) {
      const days = visitsOf(user).map((row) => manilaDay(time(row.check_in_at)));
      expect(new Set(days).size).toBe(days.length);
    }
    for (const loan of data.loans) {
      expect(duringVisit(loan.user_id, loan.borrowed_at)).toBe(true);
      if (loan.returned_at) expect(duringVisit(loan.user_id, loan.returned_at)).toBe(true);
      if (loan.fine_settled_at) expect(duringVisit(loan.user_id, loan.fine_settled_at)).toBe(true);
    }
    for (const row of data.reservations) expect(duringVisit(row.user_id, row.reserved_at)).toBe(true);
  });

  it('follows the loan period, fine rate, borrowing limit and one borrower per copy', () => {
    for (const loan of data.loans) {
      expect(time(loan.due_date) - time(loan.borrowed_at)).toBe(LOAN_DAYS * DAY);
      const late = loan.returned_at !== null && time(loan.returned_at) > time(loan.due_date);
      if (loan.returned_at) {
        expect(loan.status).toBe('RETURNED');
        expect(loan.fine_amount).toBe(late ? Math.max(1, manilaDay(time(loan.returned_at)) - manilaDay(time(loan.due_date))) * FINE_PER_DAY : 0);
      } else {
        expect(loan.status).toBe(time(loan.due_date) < now.getTime() ? 'OVERDUE' : 'ACTIVE');
        expect(loan.fine_amount).toBeNull();
      }
      expect(loan.fine_settled_at === null).toBe(loan.fine_resolution === null);
      if (loan.fine_resolution) expect(late).toBe(true);
      const sameCopy = data.loans.filter((other) => other.book_copy_id === loan.book_copy_id && other !== loan);
      for (const other of sameCopy) {
        expect(time(other.borrowed_at) >= time(loan.returned_at ?? '2100-01-01') || time(loan.borrowed_at) >= time(other.returned_at ?? '2100-01-01')).toBe(true);
      }
      const mine = data.loans.filter((other) => other.user_id === loan.user_id && other !== loan && time(other.borrowed_at) <= time(loan.borrowed_at));
      const heldThen = mine.filter((other) => !other.returned_at || time(other.returned_at) > time(loan.borrowed_at));
      expect(heldThen.length).toBeLessThan(MAX_LOANS);
      expect(heldThen.some((other) => time(other.due_date) < time(loan.borrowed_at))).toBe(false);
      const unpaid = mine.filter((other) => other.returned_at && time(other.returned_at) <= time(loan.borrowed_at) && other.fine_amount
        && (!other.fine_settled_at || time(other.fine_settled_at) > time(loan.borrowed_at)));
      expect(unpaid).toEqual([]);
    }
  });

  it('matches every copy status to its open loan or ready hold', () => {
    for (const copy of data.copies) {
      const out = data.loans.filter((loan) => loan.book_copy_id === copy.id && !loan.returned_at);
      const held = data.reservations.filter((row) => row.copy_id === copy.id && row.status === 'READY');
      expect([out.length, held.length]).toEqual([copy.status === 'BORROWED' ? 1 : 0, copy.status === 'RESERVED' ? 1 : 0]);
    }
    expect(data.copies.filter((copy) => copy.status === 'MAINTENANCE').length).toBe(2);
  });

  it('keeps reservations within limits, with ordered queues and live holds', () => {
    for (const user of ids.patrons) {
      expect(data.reservations.filter((row) => row.user_id === user && ['ACTIVE', 'READY'].includes(row.status)).length).toBeLessThanOrEqual(MAX_RESERVATIONS);
    }
    for (const row of data.reservations) {
      if (row.status === 'READY') {
        expect(copies.get(row.copy_id!)!.book_id).toBe(row.book_id);
        expect(time(row.hold_expires_at)).toBeGreaterThan(now.getTime());
        expect(time(row.hold_expires_at)).toBeLessThanOrEqual(now.getTime() + HOLD_DAYS * DAY);
      }
      if (row.status === 'ACTIVE') {
        expect(data.copies.some((copy) => copy.book_id === row.book_id && copy.status === 'AVAILABLE')).toBe(false);
        expect(row.copy_id).toBeNull();
      }
    }
    for (const bookId of books.keys()) {
      const queue = data.reservations.filter((row) => row.book_id === bookId && row.status === 'ACTIVE').sort((a, b) => time(a.reserved_at) - time(b.reserved_at));
      expect(queue.map((row) => row.queue_position)).toEqual(queue.map((_, index) => index + 1));
    }
  });

  it('logs every checkout and return exactly once, against the same staff member', () => {
    for (const loan of data.loans) {
      const checkout = data.auditLogs.filter((row) => row.action === 'checkout' && row.entity_id === loan.id);
      expect(checkout.map((row) => [row.admin_id, row.created_at])).toEqual([[loan.processed_by, loan.borrowed_at]]);
      if (!loan.returned_at) continue;
      const returned = data.auditLogs.filter((row) => row.action === 'return' && row.entity_id === loan.book_copy_id && row.created_at === loan.returned_at);
      expect(returned.map((row) => row.admin_id)).toEqual([loan.returned_by]);
    }
    expect(data.auditLogs.length).toBe(data.loans.length + data.loans.filter((loan) => loan.returned_at).length);
  });

  it('never triggers real email and leaves pending applicants without activity', () => {
    for (const loan of data.loans) expect([loan.reminder_sent, loan.overdue_notified]).toEqual([true, true]);
    const pending = ids.patrons.filter((_, index) => index > 0 && DEMO_PATRONS[index - 1].status === 'PENDING');
    expect(pending.length).toBe(2);
    for (const rows of [data.loans, data.reservations, data.attendance, data.notifications]) {
      expect(rows.filter((row) => pending.includes(row.user_id))).toEqual([]);
    }
  });

  it('leaves something to show in every part of a demo', () => {
    const paolo = data.loans.filter((loan) => loan.user_id === 'paolo');
    expect(paolo.filter((loan) => loan.status === 'ACTIVE').length).toBeGreaterThanOrEqual(2);
    expect(paolo.filter((loan) => loan.status === 'OVERDUE' || loan.fine_amount)).toEqual([]);
    expect(data.reservations.some((row) => row.user_id === 'paolo' && row.status === 'READY')).toBe(true);
    expect(data.notifications.some((row) => row.user_id === 'paolo' && !row.is_read)).toBe(true);
    expect(data.loans.some((loan) => loan.status === 'OVERDUE')).toBe(true);
    expect(data.loans.some((loan) => loan.fine_amount && !loan.fine_settled_at)).toBe(true);
    expect(data.loans.some((loan) => loan.fine_resolution === 'PAID')).toBe(true);
    expect(data.loans.some((loan) => loan.fine_resolution === 'CONDONED')).toBe(true);
    for (const status of ['READY', 'ACTIVE', 'FULFILLED', 'EXPIRED', 'CANCELLED']) {
      expect(data.reservations.some((row) => row.status === status)).toBe(true);
    }
    expect(data.attendance.length).toBeGreaterThan(400);
  });
});

describe('demo people', () => {
  it('uses unique demo-only identities that never repeat the four demo accounts', () => {
    for (const key of ['email', 'studentId', 'cardNumber', 'fullName', 'phone'] as const) {
      const values = [...DEMO_PATRONS, ...DEMO_ACCOUNTS].map((row) => row[key]);
      expect(new Set(values).size).toBe(values.length);
    }
    expect(() => assertDemoOnly([...DEMO_PATRONS, ...DEMO_ACCOUNTS].map((row) => row.email))).not.toThrow();
  });

  it('refuses a database that holds any account that is not a demo one', () => {
    expect(() => assertDemoOnly(['demo.aquino@alabang.sti.edu.ph', 'cruz.123456@alabang.sti.edu.ph'])).toThrow('1 account(s)');
    expect(() => assertDemoOnly(['demo.x@alabang.sti.edu.ph.evil.test'])).toThrow('1 account(s)');
    expect(() => assertDemoOnly([null])).toThrow('Nothing was changed');
  });

  it('refuses to build with the wrong number of patrons', () => {
    expect(() => buildDemoFixtures({ ...ids, patrons: ['paolo'] }, new Date())).toThrow('one id per demo patron');
  });
});
