import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderClient } from './helpers/render';
import DigitalCard from '@/components/library/DigitalCard';
import { ActivitySection } from '@/components/dashboard/ActivitySection';
import { PersonalInfoForm } from '@/components/settings/profile/PersonalInfoForm';
import { NotificationDetailsDialog } from '@/components/notifications/NotificationDetailsDialog';
import { NotificationItem } from '@/components/notifications/NotificationItem';
import { historyColumns } from '@/app/(authenticated)/history/history-columns';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

afterEach(() => { document.body.innerHTML = ''; });

const name = 'Maria Concepcion Guadalupe de los Santos-Villavicencio III';
const program = 'BS Tourism and International Hospitality Management';
const card = { fullName: name, studentId: '2026-1', cardNumber: 'LIB-2026-819F1017', department: program, status: 'active' as const };
const byText = (root: ParentNode, text: string) =>
  [...root.querySelectorAll<HTMLElement>('p,span,dd,h2')].find((el) => el.textContent === text)!;

describe('library card on small screens', () => {
  it('shows name, program and card number uncut, sized by the card and not the window', async () => {
    const { container } = await renderClient(<DigitalCard {...card} />);
    for (const value of [name, program]) {
      expect(byText(container, value).className).toContain('break-words');
      expect(byText(container, value).className).not.toMatch(/truncate|line-clamp/);
    }
    const number = byText(container, card.cardNumber);
    expect(number.className).not.toContain('break-all');
    // Every browser may wrap it after a dash, so it never runs past the card's edge.
    expect(number.innerHTML).toBe('LIB-<wbr>2026-<wbr>819F1017');
    expect(container.firstElementChild!.className).toContain('[container-type:inline-size]');
    expect(container.innerHTML).not.toMatch(/text-\[(7|8|9|10)px\]/);
  });

  it('keeps the fixed 560x353 export copy as it was', async () => {
    const { container } = await renderClient(<DigitalCard {...card} exportMode cardId="x" />);
    const node = container.querySelector<HTMLElement>('#x')!;
    expect(node.style.width).toBe('560px');
    expect(node.style.height).toBe('353px');
    expect(node.className).toContain('overflow-hidden');
    expect(byText(container, name).className).toContain('line-clamp-2');
    expect(byText(container, card.cardNumber).className).toContain('break-all');
    expect(container.innerHTML).not.toContain('@container');
  });
});

describe('dashboard activity', () => {
  const book = { id: 'b1', title: 'A very long title that needs a second line', cover_url: null };

  it('lets titles take two lines and opens a reserved book from its title', async () => {
    const onOpenBook = vi.fn();
    const { container } = await renderClient(
      <ActivitySection
        activeBorrows={[{ id: 'r1', status: 'ACTIVE', due_date: '2999-01-01', books: book } as never]}
        reservations={[{ id: 'h1', status: 'READY', queue_position: 1, books: book } as never]}
        attendanceLogs={[]}
        onOpenBook={onOpenBook}
        onCancelReservation={vi.fn()}
        isPending={false}
      />,
    );
    const titles = [...container.querySelectorAll('p')].filter((p) => p.textContent === book.title);
    expect(titles).toHaveLength(2);
    titles.forEach((title) => expect(title.className).toContain('line-clamp-2'));
    // Its button is stretched over the whole card, so the title itself needs no minimum size.
    const open = titles[1].querySelector('button')!;
    expect(open).toHaveAccessibleName(`Open details for ${book.title}`);
    expect(open).toHaveClass('after:absolute', 'after:inset-0');
    await act(async () => open.click());
    expect(onOpenBook).toHaveBeenCalledWith('b1');
  });
});

describe('profile email', () => {
  const props = { role: 'patron', addressValue: '', phoneValue: '', departmentValue: '' };
  const profile = { full_name: 'A', student_id: '1', status: 'ACTIVE' };

  it('breaks a long email only before the @', async () => {
    const { container } = await renderClient(<PersonalInfoForm {...props} initialProfile={{ ...profile, email: 'demo.someone@school.edu' }} />);
    const dd = [...container.querySelectorAll('dd')].find((el) => el.textContent === 'demo.someone@school.edu')!;
    expect(dd.querySelector('wbr')).not.toBeNull();
    expect(dd.className).not.toContain('break-all');
  });

  it('says so when there is no email', async () => {
    const { container } = await renderClient(<PersonalInfoForm {...props} initialProfile={{ ...profile, email: null }} />);
    expect(container.textContent).toContain('No Email');
  });
});

describe('notification details', () => {
  it('starts the title at the left, like the message below it', async () => {
    const onClose = vi.fn();
    const notification = { id: 'n1', type: 'SYSTEM', title: 'Library closes early', content: 'At 3 PM.', is_read: true, created_at: '2026-12-01T00:00:00Z' };
    await renderClient(<NotificationDetailsDialog notification={notification as never} onClose={onClose} />);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('[data-slot="dialog-header"]')!.className).toContain('text-left');
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Close')!.click());
    expect(onClose).toHaveBeenCalled();
  });
});

describe('notification row', () => {
  it.each(['compact', 'full'] as const)('lets the %s title shrink and wrap, and still opens', async (variant) => {
    const onOpen = vi.fn();
    const notification = { id: 'n1', type: 'SYSTEM', title: 'Reservation Ready for Pickup', content: 'c', is_read: true, created_at: new Date().toISOString() };
    const { container } = await renderClient(
      <NotificationItem notification={notification as never} variant={variant} onOpen={onOpen} onMarkRead={vi.fn()} />,
    );
    const title = container.querySelector('h2')!;
    expect(title.className).toContain('min-w-0');
    expect(title.className).toContain('break-words');
    await act(async () => title.querySelector('button')!.click());
    expect(onOpen).toHaveBeenCalledWith(notification);
  });
});

describe('borrowing history cells', () => {
  const columns = historyColumns({
    isPrivileged: false, isSettlementsTab: false, hidePenalty: false, settlingId: null,
    sortDirection: () => undefined, toggleSort: vi.fn(), onOpenBook: vi.fn(), onOpenBorrower: vi.fn(), onSettle: vi.fn(),
  });
  const record = {
    id: '1', status: 'RETURNED', borrowed_at: '2026-12-01T00:00:00Z', due_date: '2026-12-15T00:00:00Z',
    returned_at: '2026-12-10T00:00:00Z', books: { id: 'b', title: 'Long title', author: 'Long author', cover_url: null },
  };
  const cell = (header: string) => <>{(columns.find((c) => c.header === header)!.accessor as (r: unknown) => React.ReactNode)(record)}</>;

  it('lets dates wrap inside their column', async () => {
    for (const header of ['Borrowed', 'Timeline']) {
      const { container } = await renderClient(cell(header));
      expect(container.textContent).toMatch(/Dec/);
      expect(container.innerHTML).not.toContain('whitespace-nowrap');
    }
  });

  const staffColumns = (isSettlementsTab: boolean) => historyColumns({
    isPrivileged: true, isSettlementsTab, hidePenalty: false, settlingId: null,
    sortDirection: () => undefined, toggleSort: vi.fn(), onOpenBook: vi.fn(), onOpenBorrower: vi.fn(), onSettle: vi.fn(),
  });
  const staffCell = (header: string, extra: object, isSettlementsTab = false) =>
    <>{(staffColumns(isSettlementsTab).find((c) => c.header === header)!.accessor as (r: unknown) => React.ReactNode)({ ...record, ...extra })}</>;

  it('wraps a name-like ID after its dots and never changes the ID', async () => {
    const { container } = await renderClient(staffCell('Borrower', { profiles: { full_name: 'Ernesto Gatdula', student_id: 'FAC.ERNESTO.GATDULA' } }));
    const id = [...container.querySelectorAll('span')].find((el) => el.textContent === 'FAC.ERNESTO.GATDULA')!;
    expect(id.querySelectorAll('wbr')).toHaveLength(2);
    expect(id.innerHTML).toBe('FAC.<wbr>ERNESTO.<wbr>GATDULA');
  });

  it.each([
    [{ student_id: 'STU-1', full_name: 'A' }, 'STU-1'],
    [{ student_id: null, email: 'ana.reyes@x.ph', full_name: 'A' }, 'ana.reyes'],
    [{ student_id: null, email: null, full_name: 'A' }, 'No ID'],
  ])('falls back to the email name, then "No ID" (%j)', async (profiles, shown) => {
    const { container } = await renderClient(staffCell('Borrower', { profiles }));
    expect(container.querySelector('div > span')!.textContent).toBe(shown);
  });

  it('shows settlement remarks over several lines, not cut after one', async () => {
    const fine_remarks = 'Excused with a medical certificate signed by the school nurse';
    const { container } = await renderClient(staffCell('Remarks', { fine_remarks }, true));
    const remark = byText(container, fine_remarks);
    expect(remark.className).toContain('line-clamp-4');
    expect(remark.className).not.toContain('truncate');
    const empty = await renderClient(staffCell('Remarks', { fine_remarks: null }, true));
    expect(empty.container.textContent).toBe('—');
  });

  it('gives the book title and author two lines', async () => {
    const { container } = await renderClient(cell('Resource'));
    expect(byText(container, 'Long title').className).toContain('line-clamp-2');
    expect(byText(container, 'Long author').className).toContain('line-clamp-2');
  });
});
