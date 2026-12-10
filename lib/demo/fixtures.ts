import { createHash } from 'node:crypto';
import { DEMO_ACCOUNTS } from './accounts.ts';
import { DEMO_BOOKS, DEMO_CATEGORIES } from './catalog.ts';

// Builds demo data by replaying library days under the app's own rules: 14-day borrows, 5 books,
// 2 reservations, 3-day holds, PHP 5 per late day, no borrowing with an overdue borrow or unpaid fine.
// The same time always gives the same data, so reports and records agree with each other.

const DAY = 86_400_000;
const MINUTE = 60_000;
const MANILA = 8 * 3_600_000;
export const BORROW_DAYS = 14;
export const MAX_BORROWS = 5;
export const MAX_RESERVATIONS = 2;
export const HOLD_DAYS = 3;
export const FINE_PER_DAY = 5;
const OPEN = 8 * 60;
const CLOSE = 17 * 60;
const HISTORY_DAYS = 100;
const COPY_COUNTS = [2, 3, 2, 3, 4];
const MAINTENANCE_COPIES = [7, 40];

export type DemoPatron = {
  email: string; fullName: string; studentId: string; department: string; patronType: 'student' | 'faculty';
  status: 'ACTIVE' | 'PENDING'; phone: string; address: string; cardNumber: string;
};

function student(number: number, first: string, last: string, department: string, address: string, status: DemoPatron['status'] = 'ACTIVE'): DemoPatron {
  const digits = String(380000 + number * 137);
  return {
    email: `demo.${last.toLowerCase()}.${digits}@alabang.sti.edu.ph`,
    fullName: `${first} ${last}`, studentId: `STU-${digits}`, department, patronType: 'student', status,
    phone: `+63 917 555 ${String(200 + number).padStart(4, '0')}`, address: `${address} (demo)`,
    cardNumber: `DEMO-STU-${100 + number}`,
  };
}

function faculty(number: number, first: string, last: string, department: string): DemoPatron {
  return {
    email: `demo.${first.toLowerCase()}.${last.toLowerCase()}@alabang.sti.edu.ph`,
    fullName: `${first} ${last}`, studentId: `FAC-DEMO.${first.toUpperCase()}.${last.toUpperCase()}`, department,
    patronType: 'faculty', status: 'ACTIVE', phone: `+63 917 555 ${String(400 + number).padStart(4, '0')}`,
    address: 'STI College Alabang, Muntinlupa City (demo)', cardNumber: `DEMO-FAC-${100 + number}`,
  };
}

// Invented people. The `demo.` prefix keeps them apart from real mailboxes.
export const DEMO_PATRONS: DemoPatron[] = [
  student(1, 'Andrea', 'Villanueva', 'BS Information Technology', 'Alabang, Muntinlupa City'),
  student(2, 'Miguel', 'Tolosa', 'BS Information Technology', 'Cupang, Muntinlupa City'),
  student(3, 'Patricia', 'Navarro', 'BS Computer Science', 'Putatan, Muntinlupa City'),
  student(4, 'Joshua', 'Salcedo', 'BS Computer Science', 'San Pedro, Laguna'),
  student(5, 'Camille', 'Ocampo', 'BS Information Systems', 'Las Pinas City'),
  student(6, 'Rafael', 'Dimaculangan', 'BS Information Technology', 'Bayanan, Muntinlupa City'),
  student(7, 'Bianca', 'Estrella', 'BS Business Administration', 'Tunasan, Muntinlupa City'),
  student(8, 'Nathaniel', 'Cordero', 'BS Computer Science', 'Binan, Laguna'),
  student(9, 'Katrina', 'Pascual', 'BS Information Technology', 'Paranaque City'),
  student(10, 'Adrian', 'Lumibao', 'Associate in Computer Technology', 'Poblacion, Muntinlupa City'),
  student(11, 'Trisha', 'Macaraeg', 'BS Computer Science', 'Alabang, Muntinlupa City'),
  student(12, 'Emmanuel', 'Sarmiento', 'BS Hospitality Management', 'Sucat, Muntinlupa City'),
  student(13, 'Janelle', 'Abrenica', 'BS Information Technology', 'Cupang, Muntinlupa City'),
  student(14, 'Vincent', 'Quijano', 'BS Business Administration', 'San Pedro, Laguna'),
  student(15, 'Sofia', 'Magbanua', 'BS Information Technology', 'Putatan, Muntinlupa City'),
  student(16, 'Carlo', 'Fontanilla', 'BS Information Systems', 'Taguig City'),
  faculty(1, 'Leonora', 'Buenaventura', 'BS Information Technology'),
  faculty(2, 'Ernesto', 'Gatdula', 'BS Business Administration'),
  student(17, 'Hannah', 'Velasquez', 'BS Information Technology', 'Alabang, Muntinlupa City', 'PENDING'),
  student(18, 'Gabriel', 'Yumul', 'BS Computer Science', 'Bayanan, Muntinlupa City', 'PENDING'),
];

function fixtureId(kind: string, number: number) {
  const hash = createHash('sha256').update(`lumina-demo-v2:${kind}:${number}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function randomSource(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (time: number) => new Date(time).toISOString();
export const manilaDay = (time: number) => Math.floor((time + MANILA) / DAY);
const isSunday = (day: number) => new Date(day * DAY).getUTCDay() === 0;
const at = (day: number, minutes: number) => day * DAY - MANILA + minutes * MINUTE;
const manilaDate = (time: number) => new Date(time).toLocaleDateString('en-US', { timeZone: 'Asia/Manila' });

type Borrow = {
  id: string; user_id: string; book_copy_id: string; processed_by: string; borrowed_at: string; due_date: string;
  returned_at: string | null; returned_by: string | null; status: 'ACTIVE' | 'OVERDUE' | 'RETURNED';
  fine_amount: number | null; fine_resolution: 'PAID' | 'CONDONED' | null; fine_settled_at: string | null;
  fine_settled_by: string | null; fine_remarks: string | null; reminder_sent: boolean; overdue_notified: boolean; created_at: string;
};
type Reservation = {
  id: string; user_id: string; book_id: string; copy_id: string | null; queue_position: number;
  status: 'ACTIVE' | 'READY' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED';
  reserved_at: string; created_at: string; hold_expires_at: string | null; fulfilled_at: string | null;
};
type Visit = { id: string; user_id: string; check_in_at: string; check_out_at: string | null; notes: string | null; created_at: string };
type Notice = {
  id: string; user_id: string; title: string; content: string; type: string; priority: string; is_read: boolean;
  metadata: Record<string, unknown>; created_at: string; updated_at: string;
};
type AuditLog = {
  id: string; admin_id: string; entity_type: string; entity_id: string; action: string; reason: string;
  details: Record<string, unknown>; old_value: unknown; new_value: unknown; created_at: string;
};
export type DemoIds = {
  /** The demo patron account first, then one id per DEMO_PATRONS entry, in order. */
  patrons: string[];
  librarian: string;
  staff: string;
};

export function buildDemoFixtures(ids: DemoIds, now: Date) {
  if (ids.patrons.length !== DEMO_PATRONS.length + 1) throw new Error('Supply one id per demo patron.');
  const end = now.getTime();
  const today = manilaDay(end);
  const firstDay = today - HISTORY_DAYS;
  const random = randomSource(20261130);
  const demoPatron = ids.patrons[0];
  // One patron returns late and does not pay, another keeps a book too long, so neither list is ever empty.
  const isForgetful = (user: string, time: number) => user === ids.patrons[9] && time > end - 45 * DAY;
  const isDebtor = (user: string, time: number) => user === ids.patrons[5] && time > end - 45 * DAY;
  const nameOf = new Map(ids.patrons.map((id, index) => [id, index ? DEMO_PATRONS[index - 1].fullName : DEMO_ACCOUNTS[3].fullName]));

  const opening = iso(at(firstDay - 40, 9 * 60));
  const categories = DEMO_CATEGORIES.map((category, index) => ({ id: fixtureId('category', index), ...category, created_at: opening }));
  const categoryId = new Map(categories.map((category) => [category.slug, category.id]));
  const books = DEMO_BOOKS.map(({ category, hasCover, ...book }, index) => {
    // Cataloged in batches; the last one lands 20 days ago.
    const batch = Math.floor(index / 18);
    const day = batch < 4 ? firstDay - 40 + batch * 10 : today - 20;
    return {
      id: fixtureId('book', index), ...book, category_id: categoryId.get(category)!,
      cover_url: hasCover ? `https://covers.openlibrary.org/b/isbn/${book.isbn}-L.jpg` : null,
      created_at: iso(at(isSunday(day) ? day - 1 : day, 9 * 60 + index)),
    };
  });
  const copies = books.flatMap((book, index) => Array.from({ length: COPY_COUNTS[index % COPY_COUNTS.length] }, (_, copy) => ({
    id: fixtureId('copy', index * 10 + copy),
    book_id: book.id,
    status: 'AVAILABLE' as 'AVAILABLE' | 'BORROWED' | 'RESERVED' | 'MAINTENANCE',
    condition: ['GOOD', 'GOOD', 'NEW', 'FAIR'][copy],
    created_at: book.created_at,
    acquisition: index % 6 === 5
      ? { method: 'DONATED', acquiredOn: book.created_at.slice(0, 10) }
      : { method: 'PURCHASED', acquiredOn: book.created_at.slice(0, 10), purchasePrice: String(350 + (index * 85) % 1400) },
  })));
  for (const index of MAINTENANCE_COPIES) copies[index].status = 'MAINTENANCE';

  const bookById = new Map(books.map((book) => [book.id, book]));
  const copyById = new Map(copies.map((copy) => [copy.id, copy]));
  const titleOf = (bookId: string) => bookById.get(bookId)!.title;
  const bookOf = (copyId: string) => copyById.get(copyId)!.book_id;
  const freeCopy = (bookId: string) => copies.find((copy) => copy.book_id === bookId && copy.status === 'AVAILABLE');

  const borrows: Borrow[] = [];
  const returnDay = new Map<string, number>();
  const reservations: Reservation[] = [];
  const attendance: Visit[] = [];
  const notifications: Notice[] = [];
  const auditLogs: AuditLog[] = [];

  function notify(user: string, time: number, title: string, content: string, type: string, priority: string, metadata: Record<string, unknown>) {
    if (time < end - 30 * DAY || time > end) return;
    notifications.push({
      id: fixtureId('notification', notifications.length), user_id: user, title, content, type, priority,
      is_read: time < end - 4 * DAY, metadata, created_at: iso(time), updated_at: iso(time),
    });
  }
  function audit(actor: string, time: number, borrow: Borrow, action: 'checkout' | 'return', reason: string, extra: Record<string, unknown> = {}) {
    const checkingOut = action === 'checkout';
    auditLogs.push({
      id: fixtureId('audit', auditLogs.length), admin_id: actor, action, reason,
      entity_type: checkingOut ? 'borrowing_record' : 'book_copy', entity_id: checkingOut ? borrow.id : borrow.book_copy_id,
      details: { student_user_id: borrow.user_id, studentName: nameOf.get(borrow.user_id), bookTitle: titleOf(bookOf(borrow.book_copy_id)), ...extra },
      old_value: checkingOut ? null : { status: 'BORROWED' }, new_value: { status: checkingOut ? 'ACTIVE' : 'RETURNED' }, created_at: iso(time),
    });
  }
  const openBorrows = (user: string) => borrows.filter((borrow) => borrow.user_id === user && !borrow.returned_at);
  const openReservations = (user: string) => reservations.filter((row) => row.user_id === user && (row.status === 'ACTIVE' || row.status === 'READY'));
  const owesFine = (borrow: Borrow) => Boolean(borrow.returned_at && borrow.fine_amount && !borrow.fine_settled_at);
  const isBlocked = (user: string, time: number) => borrows.some((borrow) => borrow.user_id === user
    && (owesFine(borrow) || (!borrow.returned_at && Date.parse(borrow.due_date) < time)));
  const hasTitle = (user: string, bookId: string) => openBorrows(user).some((borrow) => bookOf(borrow.book_copy_id) === bookId)
    || openReservations(user).some((row) => row.book_id === bookId);

  function compressQueue(bookId: string) {
    reservations.filter((row) => row.book_id === bookId && row.status === 'ACTIVE').forEach((row, index) => { row.queue_position = index + 1; });
  }
  function releaseCopy(copyId: string, time: number) {
    const copy = copyById.get(copyId)!;
    const next = reservations.find((row) => row.book_id === copy.book_id && row.status === 'ACTIVE');
    copy.status = next ? 'RESERVED' : 'AVAILABLE';
    if (!next) return;
    const expires = time + HOLD_DAYS * DAY;
    Object.assign(next, { status: 'READY', copy_id: copyId, queue_position: 1, fulfilled_at: iso(time), hold_expires_at: iso(expires) });
    compressQueue(copy.book_id);
    notify(next.user_id, time, 'Reservation Ready for Pickup', `"${titleOf(copy.book_id)}" is ready for pickup. Please claim it by ${manilaDate(expires)}.`,
      'RESERVATION', 'high', { reservationId: next.id, bookId: copy.book_id, holdExpiresAt: iso(expires) });
  }
  function expireHolds(time: number) {
    for (const hold of reservations) {
      if (hold.status !== 'READY' || Date.parse(hold.hold_expires_at!) >= time) continue;
      hold.status = 'EXPIRED';
      notify(hold.user_id, time, 'Reservation Expired', `Your reservation for "${titleOf(hold.book_id)}" has expired as it was not picked up before the hold deadline.`,
        'RESERVATION_EXPIRED', 'low', { bookId: hold.book_id });
      releaseCopy(hold.copy_id!, time);
    }
  }
  function checkout(user: string, copyId: string, time: number, actor: string) {
    copyById.get(copyId)!.status = 'BORROWED';
    const roll = random();
    const keptDays = isForgetful(user, time) ? 60 : isDebtor(user, time) ? BORROW_DAYS + 3 : user === demoPatron ? 4 + Math.floor(random() * 5) : roll < 0.82 ? 4 + Math.floor(random() * 9) : roll < 0.94 ? BORROW_DAYS + 1 + Math.floor(random() * 5) : 40;
    const borrow: Borrow = {
      id: fixtureId('borrow', borrows.length), user_id: user, book_copy_id: copyId, processed_by: actor,
      borrowed_at: iso(time), due_date: iso(time + BORROW_DAYS * DAY), returned_at: null, returned_by: null, status: 'ACTIVE',
      fine_amount: null, fine_resolution: null, fine_settled_at: null, fine_settled_by: null, fine_remarks: null,
      // Always set, so the nightly job never emails these invented addresses.
      reminder_sent: true, overdue_notified: true, created_at: iso(time),
    };
    borrows.push(borrow);
    returnDay.set(borrow.id, manilaDay(time) + keptDays);
    audit(actor, time, borrow, 'checkout', `Recorded borrowing of book '${titleOf(bookOf(copyId))}' by ${nameOf.get(user)}`);
  }
  function settle(borrow: Borrow, time: number, actor: string, resolution: 'PAID' | 'CONDONED') {
    Object.assign(borrow, {
      fine_resolution: resolution, fine_settled_at: iso(time), fine_settled_by: actor,
      fine_remarks: resolution === 'CONDONED' ? 'Excused with a medical certificate' : null,
    });
  }
  function giveBack(borrow: Borrow, time: number, actor: string) {
    const due = Date.parse(borrow.due_date);
    const lateDays = time > due ? Math.max(1, manilaDay(time) - manilaDay(due)) : 0;
    Object.assign(borrow, { status: 'RETURNED', returned_at: iso(time), returned_by: actor, fine_amount: lateDays * FINE_PER_DAY });
    const roll = random();
    if (lateDays && roll < 0.75 && !isDebtor(borrow.user_id, time)) settle(borrow, time, actor, roll < 0.15 || !borrows.some((row) => row.fine_resolution) ? 'CONDONED' : 'PAID');
    const title = titleOf(bookOf(borrow.book_copy_id));
    audit(actor, time, borrow, 'return', `Returned book '${title}' from ${nameOf.get(borrow.user_id)}`,
      { fineAmount: borrow.fine_amount, fineSettled: Boolean(borrow.fine_resolution) });
    notify(borrow.user_id, time, 'Book Returned', `You have successfully returned "${title}". Thank you!`, 'CIRCULATION', 'medium', { bookTitle: title });
    releaseCopy(borrow.book_copy_id, time);
  }
  function reserve(user: string, bookId: string, time: number) {
    const copy = freeCopy(bookId);
    if (copy) copy.status = 'RESERVED';
    reservations.push({
      id: fixtureId('reservation', reservations.length), user_id: user, book_id: bookId, copy_id: copy?.id ?? null, queue_position: 1,
      status: copy ? 'READY' : 'ACTIVE', reserved_at: iso(time), created_at: iso(time),
      hold_expires_at: copy ? iso(time + HOLD_DAYS * DAY) : null, fulfilled_at: null,
    });
    if (!copy) compressQueue(bookId);
  }

  // A few titles are asked for far more often than the rest.
  const demand = books.map((_, index) => 1 / (1 + (index * 37) % books.length));
  const totalDemand = demand.reduce((sum, value) => sum + value, 0);
  function wantedBook(time: number) {
    let roll = random() * totalDemand;
    const book = books.find((_, index) => (roll -= demand[index]) <= 0) ?? books[0];
    return Date.parse(book.created_at) < time ? book.id : books[0].id;
  }

  const activePatrons = ids.patrons.filter((_, index) => index === 0 || DEMO_PATRONS[index - 1].status === 'ACTIVE');
  const lastFullDay = isSunday(today - 1) ? today - 2 : today - 1;
  const weekBefore = isSunday(today - 6) ? today - 7 : today - 6;

  for (let day = firstDay; day <= today; day++) {
    if (isSunday(day)) continue;
    expireHolds(Math.min(at(day, OPEN), end));
    const visits = activePatrons.filter((user) => {
      if (user === demoPatron && day >= weekBefore) return day === weekBefore || day === lastFullDay;
      const errand = openBorrows(user).some((borrow) => returnDay.get(borrow.id)! <= day)
        || openReservations(user).some((row) => row.status === 'READY' && random() < 0.6);
      return errand || random() < (new Date(day * DAY).getUTCDay() === 6 ? 0.15 : 0.35);
    }).map((user) => {
      const roll = random();
      const hour = roll < 0.4 ? 9.5 + random() * 2 : roll < 0.75 ? 12.75 + random() * 2 : 8 + random() * 7.5;
      const start = Math.floor(hour * 60);
      return { user, start, stop: Math.min(start + 40 + Math.floor(random() * 100), CLOSE) };
    }).sort((left, right) => left.start - right.start);

    for (const { user, start, stop } of visits) {
      const arrive = at(day, start);
      const leave = at(day, stop);
      if (arrive + 40 * MINUTE > end) continue;
      const forgot = day < today && random() < 0.04;
      attendance.push({
        id: fixtureId('visit', attendance.length), user_id: user, check_in_at: iso(arrive),
        check_out_at: forgot ? iso(at(day, CLOSE)) : leave > end ? null : iso(leave),
        notes: forgot ? 'No Log Out' : null, created_at: iso(arrive),
      });
      const actor = random() < 0.6 ? ids.staff : ids.librarian;
      let clock = arrive;
      const tick = () => (clock += 3 * MINUTE);

      for (const borrow of borrows.filter((row) => row.user_id === user && owesFine(row))) if (random() < 0.15 && !isDebtor(user, arrive)) settle(borrow, tick(), actor, 'PAID');
      for (const borrow of openBorrows(user).filter((row) => returnDay.get(row.id)! <= day)) giveBack(borrow, tick(), actor);
      if (isBlocked(user, leave)) continue;

      for (const hold of openReservations(user).filter((row) => row.status === 'READY')) {
        if (openBorrows(user).length >= MAX_BORROWS || Date.parse(hold.hold_expires_at!) < clock + 3 * MINUTE) continue;
        hold.status = 'FULFILLED';
        hold.fulfilled_at = iso(tick());
        checkout(user, hold.copy_id!, clock, actor);
      }
      if (user === demoPatron && day === weekBefore) {
        // Returned on the last full day, so the demo patron always has an unread notice.
        const book = books.find((row) => freeCopy(row.id) && !hasTitle(user, row.id))!;
        if (openBorrows(user).length < MAX_BORROWS) checkout(user, freeCopy(book.id)!.id, tick(), actor);
        returnDay.set(openBorrows(user)[0].id, lastFullDay);
        continue;
      }
      if (user === demoPatron && day === lastFullDay) {
        // The demo patron always ends with two borrows and one hold to show.
        const picks = books.filter((book) => freeCopy(book.id) && !hasTitle(user, book.id)).slice(0, 3);
        for (const book of picks.slice(0, Math.max(0, 2 - openBorrows(user).length))) checkout(user, freeCopy(book.id)!.id, tick(), actor);
        if (!openReservations(user).some((row) => row.status === 'READY' && Date.parse(row.hold_expires_at!) > end)) {
          if (openReservations(user).length >= MAX_RESERVATIONS) {
            const drop = openReservations(user).find((row) => row.status === 'ACTIVE');
            if (drop) { drop.status = 'CANCELLED'; compressQueue(drop.book_id); }
          }
          if (openReservations(user).length < MAX_RESERVATIONS) reserve(user, picks[2].id, tick());
        }
        continue;
      }
      const intent = random();
      const bookId = wantedBook(clock);
      if (intent < 0.5 && !hasTitle(user, bookId)) {
        const copy = freeCopy(bookId);
        if (copy && intent < 0.43 && openBorrows(user).length < 4) checkout(user, copy.id, tick(), actor);
        else if (openReservations(user).length < MAX_RESERVATIONS) reserve(user, bookId, tick());
      }
      const waiting = openReservations(user).find((row) => row.status === 'ACTIVE' && Date.parse(row.reserved_at) < arrive - 6 * DAY);
      if (waiting && random() < 0.1) { waiting.status = 'CANCELLED'; compressQueue(waiting.book_id); }
    }
  }
  expireHolds(end);

  for (const borrow of borrows) {
    const due = Date.parse(borrow.due_date);
    if (!borrow.returned_at && due < end) borrow.status = 'OVERDUE';
    const title = titleOf(bookOf(borrow.book_copy_id));
    const stillOut = (time: number) => !borrow.returned_at || Date.parse(borrow.returned_at) > time;
    if (stillOut(due - DAY)) notify(borrow.user_id, due - DAY, 'Reminder: Book Due Soon',
      `Your borrowed book "${title}" is due on ${manilaDate(due)}. Please return it to avoid fines.`, 'DUE_SOON', 'medium', { bookTitle: title, dueDate: borrow.due_date });
    if (stillOut(due + DAY)) notify(borrow.user_id, due + DAY, 'URGENT: Book Overdue',
      `Your borrowed book "${title}" was due on ${manilaDate(due)} and is now 1 day overdue. Please return it immediately to the Main Library circulation desk.`,
      'OVERDUE', 'high', { bookTitle: title, dueDate: borrow.due_date, overdueDays: 1 });
  }
  return { categories, books, copies, borrows, reservations, attendance, notifications, auditLogs };
}
