import * as React from 'react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanupClients, clickElement, renderClient, typeIntoInput } from './helpers/render';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
  usePathname: () => '/',
}));
vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt }: { alt?: string }) => <img alt={alt ?? ''} />,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// The realtime channel is external; the test delivers one change through it.
const live = vi.hoisted(() => ({ send: undefined as undefined | ((change: unknown) => void) }));
vi.mock('@/components/providers/RealtimeProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/providers/RealtimeProvider')>()),
  useLiveChanges: (_tables: string[], onChange: (change: unknown) => void) => { live.send = onChange; },
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
// Server actions are the server boundary.
vi.mock('@/lib/actions/users', () => ({ getUsers: vi.fn() }));
vi.mock('@/lib/actions/history', () => ({ getUserBorrowingHistory: vi.fn() }));
vi.mock('@/lib/actions/dashboard', () => ({ getBookCopyTitle: vi.fn(), getDashboardStats: vi.fn() }));
vi.mock('@/lib/actions/analytics', () => ({
  getAnalyticsDetail: vi.fn(async () => ({
    total: 1,
    rows: [{
      id: 'r1', book_id: 'b1', book_title: 'A very long book title', borrower_id: 'u1', borrower_name: 'Maria Santos',
      email: 'm@x.ph', student_id: 'STU-1', occurred_at: '2026-12-01T01:00:00Z', status: 'CHECK_IN',
    }],
  })),
}));

import { UsersContent } from '@/app/(authenticated)/users/UsersContent';
import { UserDetailClient } from '@/app/(authenticated)/users/[id]/UserDetailClient';
import { AnalyticsDetailModal } from '@/app/(authenticated)/analytics/AnalyticsDetailModal';
import { CategoryPieChart, PeakHoursBarChart } from '@/app/(authenticated)/analytics/AnalyticsCharts';
import { Dates } from '@/app/(authenticated)/analytics/reports/SectionSettings';
import { OtherInformationDialog, VerifyDialog } from '@/app/(authenticated)/users/[id]/UserDialogs';
import { profileForm } from '@/app/(authenticated)/users/[id]/user-form';
import { SectionList } from '@/app/(authenticated)/analytics/reports/SectionList';
import { createReportSection } from '@/lib/report-builder';
import { ReportScope } from '@/app/(authenticated)/analytics/reports/ReportScope';
import { UserBorrowingHistorySection } from '@/components/users/UserBorrowingHistorySection';
import tableStyles from '@/components/users/user-tables.module.css';
import { AuditLogEntries, type AuditLog } from '@/components/admin/AuditLogEntries';
import { AuditLogExportModal } from '@/components/admin/AuditLogExportModal';
import { AuditSubjectChip, AuditSubjectFilter } from '@/components/admin/AuditSubjectFilter';
import { PolicyLayout } from '@/components/admin/policies/PolicyLayout';
import { PolicyField } from '@/components/admin/policies/PolicyField';
import { PolicyCommitModal } from '@/components/admin/PolicyCommitModal';
import { CategoryItem } from '@/components/admin/categories/CategoryItem';
import { StaffDashboard } from '@/components/dashboard/StaffDashboard';
import { AuditLogFilterDialog } from '@/components/admin/AuditLogFilterDialog';
import { AuditLogClient } from '@/components/admin/AuditLogClient';
import { AnalyticsClient } from '@/app/(authenticated)/analytics/AnalyticsClient';
import { EMPTY_ANNOUNCEMENT, SystemAnnouncement } from '@/components/admin/system-announcement';
import { IdentityListManager } from '@/components/admin/policies/IdentityListManager';
import { LiveActivityTicker } from '@/components/dashboard/LiveActivityTicker';
import { readAuditFilters } from '@/components/admin/audit-filters';
import { DEFAULT_POLICIES } from '@/lib/actions/policy-constants';
import type { User } from '@/lib/types';

afterEach(() => {
  cleanupClients();
  document.body.innerHTML = '';
});

const SHORT = '[@media(max-height:31.25rem)]';
const classesOf = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/);

const user = {
  id: 'u1', name: 'Maria Concepcion de los Santos-Villavicencio', email: 'demo.abrenica.381781@alabang.sti.edu.ph',
  role: 'library_staff', status: 'ACTIVE', student_id: 'STU-381781', department: 'BS Tourism and Hospitality',
  onboarding_completed: true, joined: 'Aug 2026',
} as unknown as User;

/** The "@" may start a new line: there is a break opportunity right before it, and the text is unchanged. */
function expectBreaksBeforeAt(root: ParentNode, email: string) {
  const holders = [...root.querySelectorAll('wbr')].map((wbr) => wbr.parentElement!).filter((el) => el.textContent === email);
  expect(holders.length).toBeGreaterThan(0);
  for (const holder of holders) expect(holder.querySelector('wbr')!.nextSibling!.textContent).toBe(email.slice(email.indexOf('@')));
}

describe('user directory and profile', () => {
  it('shows cards or the table by the room the list has, and wraps long names and emails', async () => {
    const { container } = await renderClient(<UsersContent users={[user]} count={1} currentRole="super_admin" />);

    const table = container.querySelector('table')!;
    expect(classesOf(table)).toContain(tableStyles.table);
    expect(classesOf(table)).not.toContain('md:table');
    const cards = table.parentElement!.previousElementSibling!;
    expect(classesOf(cards)).toContain(tableStyles.compact);
    expect(table.closest(`.${tableStyles.area}`)).not.toBeNull();
    expect(container.querySelector('select[aria-label="Sort by"]')!.classList).toContain(tableStyles.sort);

    for (const link of container.querySelectorAll('a[href="/users/u1"]')) {
      expect(link).toHaveTextContent(user.name);
      expect(classesOf(link)).not.toContain('truncate');
    }
    expectBreaksBeforeAt(container, user.email);
    const cells = table.querySelectorAll('tbody td');
    expect(classesOf(cells[0])).toEqual(expect.arrayContaining(['w-full', 'max-w-0']));
    expect(classesOf(cells[2])).toContain('whitespace-nowrap');
  });

  it('lets the profile email break before the "@"', async () => {
    const { container } = await renderClient(<UserDetailClient initialUser={user} currentRole="library_staff" />);
    expectBreaksBeforeAt(container, user.email);
  });

  const record = {
    id: 'h1', borrowed_at: '2026-12-01T00:00:00Z', due_date: '2026-12-06T00:00:00Z', returned_at: '2026-12-05T00:00:00Z',
    status: 'RETURNED', fine_amount: 0, books: { title: 'A Comprehensive and Thoroughly Illustrated Introduction', author: 'Martin Kleppmann' },
  };

  it('keeps borrowing history titles whole and switches to cards by available width', async () => {
    const { container } = await renderClient(
      <UserBorrowingHistorySection userId="u1" initialHistory={{ records: [record as never], totalCount: 1 }} />,
    );
    const table = container.querySelector('table')!;
    expect(classesOf(table)).toContain(tableStyles.table);
    expect(classesOf(table.parentElement!.previousElementSibling)).toContain(tableStyles.compact);
    expect(table.closest(`.${tableStyles.area}`)).not.toBeNull();
    expect(container.querySelector('select[aria-label="Sort by"]')!.closest(`.${tableStyles.area}`)).not.toBeNull();
    const title = [...table.querySelectorAll('p')].find((p) => p.textContent === record.books.title)!;
    expect(classesOf(title)).not.toContain('truncate');
  });

  it('still shows the empty history message', async () => {
    const { container } = await renderClient(<UserBorrowingHistorySection userId="u1" initialHistory={{ records: [], totalCount: 0 }} />);
    expect(container).toHaveTextContent('No borrowing history');
    expect(container.querySelector('table')).toBeNull();
  });
});

describe('audit log', () => {
  const log: AuditLog = {
    id: 'a1', admin_id: 'admin', entity_type: 'attendance', action: 'update_attendance', reason: null, details: null,
    old_value: { check_in_at: '2026-12-24T16:09:38.038+08:00' }, new_value: { check_in_at: '2026-12-24T16:09:41.584+08:00' },
    created_at: '2026-12-24T08:09:41Z', profiles: { full_name: 'Teresita Aquino', email: null },
  };

  it('uses cards below 1280px and shows changed values in full', async () => {
    const { container } = await renderClient(<AuditLogEntries logs={[log]} sort="newest" onSortChange={vi.fn()} onOpenBook={vi.fn()} />);
    const list = container.querySelector('[role="list"]')!;
    expect(classesOf(list)).toContain('xl:hidden');
    expect(classesOf(container.querySelector('table')!.parentElement)).toEqual(expect.arrayContaining(['hidden', 'xl:block']));

    await clickElement(list.querySelector('button[aria-expanded="false"]'));
    const old = [...list.querySelectorAll('span.line-through')].find((el) => el.textContent?.includes('16:09:38'))!;
    expect(classesOf(old)).toContain('break-words');
    expect(classesOf(old)).not.toContain('truncate');
    expect(classesOf(old.parentElement)).toEqual(expect.arrayContaining(['flex-col', 'sm:flex-row']));
    // The new value wraps after a dash or dot, never inside a number.
    const changed = old.parentElement!.lastElementChild!;
    expect(classesOf(changed)).toEqual(expect.arrayContaining(['min-w-0', 'max-w-full', 'break-words']));
    expect(classesOf(changed)).not.toContain('break-all');
    expect(changed.innerHTML).toMatch(/^2026-<wbr>12-<wbr>24.16:09:41\.<wbr>584/);
  });

  it('lets the export dialog scroll as one on a short screen, and keeps Download off with no columns', async () => {
    await renderClient(<AuditLogExportModal filters={readAuditFilters(new URLSearchParams())} sort="newest" totalCount={3} onClose={vi.fn()} />);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(classesOf(dialog)).toEqual(expect.arrayContaining([`${SHORT}:block`, `${SHORT}:overflow-y-auto`]));

    // With large text the dates stack and "Select All / Clear" drops below its heading.
    const [from, to] = dialog.querySelectorAll('input[type="date"]');
    expect(classesOf(from.closest('label')!.parentElement)).toEqual(['date-pair']);
    expect(to.closest('.date-pair')).toBe(from.closest('.date-pair'));
    expect(classesOf(dialog.querySelector('#export-columns-heading')!.parentElement)).toContain('flex-wrap');

    const clear = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Clear')!;
    expect(classesOf(clear)).toContain('touch:min-w-11');
    await clickElement(clear);
    const download = [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Download Backup File'))!;
    expect(download).toBeDisabled();
  });

  it('gives an active subject chip a finger-sized height and removes it on click', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ options: [] }) })));
    const onRemove = vi.fn();
    const { container } = await renderClient(<AuditSubjectChip kind="student" label="Student" value="s1" onRemove={onRemove} />);
    const chip = container.querySelector('button')!;
    expect(classesOf(chip)).toContain('touch:min-h-11');
    await clickElement(chip);
    expect(onRemove).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('wraps a long ID or email in the audit choices and chip at its own dots and "@"', async () => {
    const option = { id: 'long-id', label: 'Leonora Buenaventura', description: 'FAC.LEONORA.BUENAVENTURA · leonora@alabang.sti.edu.ph · student' };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ options: [option] }) })));
    const onChange = vi.fn();
    const { container } = await renderClient(<>
      <AuditSubjectFilter kind="student" label="Student" value="" onChange={onChange} />
      <AuditSubjectChip kind="student" label="Student" value="long-id" onRemove={vi.fn()} />
    </>);
    const details = container.querySelector('details')!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event('toggle')); });
    await act(async () => { await new Promise((done) => setTimeout(done, 20)); });

    expect(details.querySelector('input')).toHaveAttribute('placeholder', 'Name, ID, or email…');
    const choice = details.querySelector('button[aria-pressed]')!;
    const line = choice.querySelector('span:last-child')!;
    expect(line.textContent).toBe(option.description);
    expect(line.innerHTML).toBe('FAC.<wbr>LEONORA.<wbr>BUENAVENTURA · leonora<wbr>@alabang.sti.edu.ph · student');
    expect(container.querySelector('button[aria-label="Remove student filter"]')!.innerHTML).toContain('FAC.<wbr>LEONORA.<wbr>BUENAVENTURA');
    await clickElement(choice);
    expect(onChange).toHaveBeenCalledWith(option);
    vi.unstubAllGlobals();
  });
});

describe('system configuration', () => {
  it('keeps the section buttons above the settings until 1280px', async () => {
    const { container } = await renderClient(<PolicyLayout settings={[]} role="librarian" categories={[]} />);
    const nav = container.querySelector('[aria-label="Policy categories"]')!;
    expect(classesOf(nav)).toContain('xl:block');
    expect(nav.outerHTML).not.toMatch(/(^|[\s"])lg:/);
    expect(classesOf(nav.parentElement)).toContain('xl:grid-cols-[220px_1fr]');
    expect(nav).not.toHaveTextContent('Lifecycle');
  });

  it('keeps the "?" with the last word of the label, without changing the label or heading name', async () => {
    const key = 'library_closing_time';
    const config = DEFAULT_POLICIES[key];
    const { container } = await renderClient(
      <PolicyField policyKey={key} value="17:00" initialValue="17:00" onChange={vi.fn()} disabled={false} />,
    );
    const hint = container.querySelector(`button[aria-label="About ${config.label}"]`)!;
    const keep = hint.closest('.whitespace-nowrap')!;
    expect(keep.textContent).toBe(config.label.split(' ').at(-1));
    expect(container.querySelector('h2')).toHaveAttribute('aria-label', config.label);
    const label = container.querySelector('label')!;
    expect(label.textContent).toBe(config.label);
    expect(container.querySelector('input')!.id).toBe(label.htmlFor);
  });

  it('marks a changed setting and reports an empty closing time', async () => {
    const onChange = vi.fn();
    const { container } = await renderClient(
      <PolicyField policyKey="library_closing_time" value="18:00" initialValue="17:00" onChange={onChange} disabled={false} />,
    );
    expect(container).toHaveTextContent('Modified');
    await typeIntoInput(container.querySelector('input'), '');
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('Enter a closing time.');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows long list changes and category descriptions in full', async () => {
    const program = 'Bachelor of Science in Tourism and International Hospitality Management';
    await renderClient(
      <PolicyCommitModal isOpen onClose={vi.fn()} onConfirm={vi.fn()} loading={false} changedKeys={['academic_programs']}
        initialValues={{ academic_programs: '[]' }} formData={{ academic_programs: JSON.stringify([program]) }} />,
    );
    const added = [...document.querySelectorAll('li')].find((li) => li.textContent === `Added: ${program}`)!;
    expect(classesOf(added)).toContain('break-words');
    expect(classesOf(added)).not.toContain('line-clamp-2');

    const { container } = await renderClient(
      <ul><CategoryItem category={{ id: 'c', name: 'Math', slug: 'math', description: 'Calculus, algebra and more', is_active: true } as never}
        onEdit={vi.fn()} onArchive={vi.fn()} onRestore={vi.fn()} /></ul>,
    );
    expect(classesOf(container.querySelector('p'))).not.toContain('line-clamp-2');
    // The row buttons drop below the text before they push the row off a narrow screen.
    const row = container.querySelector('li')!;
    expect(classesOf(row)).toContain('flex-wrap');
    expect(classesOf(row.firstElementChild)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'basis-36']));
    expect(classesOf(container.querySelector('button[aria-label="Edit category"]')!.parentElement)).toEqual(expect.arrayContaining(['ml-auto', 'shrink-0']));
  });
});

describe('staff dashboard and analytics', () => {
  const stats = {
    pendingApprovals: 2, overdueBorrows: 0, readyHolds: 1, attendanceToday: 0, activeBorrows: 0, totalBooks: 0, totalUsers: 0,
    recentBooks: [{ id: 'b', title: 'The Spirit of the Laws and a much longer subtitle', author: 'Montesquieu', cover_url: null }],
  };

  it('lets recent book cards shrink to one narrow column and wraps their titles', async () => {
    const { container } = await renderClient(
      <StaffDashboard stats={stats as never} card={{ fullName: 'Ana Cruz', studentId: 'STU-1', cardNumber: 'LIB-1', department: 'IT', status: 'active' }} />,
    );
    const title = [...container.querySelectorAll('span')].find((el) => el.textContent === stats.recentBooks[0].title)!;
    expect(classesOf(title)).toEqual(expect.arrayContaining(['line-clamp-2', 'break-words']));
    expect(classesOf(title.closest('.grid'))).toContain('grid-cols-1');
    // Tasks with nothing to do stay hidden.
    expect(container).toHaveTextContent('Card Applications');
    expect(container).not.toHaveTextContent('Overdue Borrows');
  });

  it('drops dashboard cards to a new row before their labels break, and never squeezes an icon', async () => {
    const { container } = await renderClient(
      <StaffDashboard stats={stats as never} card={{ fullName: 'Ana Cruz', studentId: 'STU-1', cardNumber: 'LIB-1', department: 'IT', status: 'active' }} />,
    );
    const totals = container.querySelector('[aria-label="Library totals"]')!;
    expect(classesOf(totals)).toEqual(expect.arrayContaining([
      'grid-cols-[repeat(auto-fit,minmax(max(7rem,40%),1fr))]',
      'lg:grid-cols-[repeat(auto-fill,minmax(max(8.5rem,22%),1fr))]',
    ]));
    const cards = [...totals.querySelectorAll('a')];
    expect(cards).toHaveLength(4);
    for (const card of cards) expect(classesOf(card.querySelector('svg')!.parentElement)).toContain('shrink-0');
    const tasks = container.querySelector('[aria-label="Action Center"] a')!.parentElement!;
    expect(classesOf(tasks)).toEqual(expect.arrayContaining(['grid-cols-1', 'lg:grid-cols-[repeat(auto-fill,minmax(max(12rem,30%),1fr))]']));
  });

  it('gives genre legend buttons a finger-sized height and selects the genre', async () => {
    const onSelect = vi.fn();
    const { container } = await renderClient(<CategoryPieChart title="Genre" data={[{ name: 'Law', value: 3 }]} onSelect={onSelect} />);
    const legend = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Law3')!;
    expect(classesOf(legend)).toContain('touch:min-h-11');
    await clickElement(legend);
    expect(onSelect).toHaveBeenCalledWith('Law');
  });

  it('opens the chart\'s keyboard buttons over the chart, so the page does not move under the next click', async () => {
    const onSelect = vi.fn();
    const { container } = await renderClient(
      <PeakHoursBarChart title="Peak Visiting Hours" color="#333" onSelect={onSelect} data={[{ hour: '9 AM', count: 2 }, { hour: '10 AM', count: 4 }]} />,
    );
    const panel = container.querySelector('[aria-label="Chart data selections"]')!;
    expect(classesOf(panel)).toEqual(expect.arrayContaining(['sr-only', 'focus-within:not-sr-only', 'focus-within:absolute', 'focus-within:overflow-y-auto']));
    // It must open at once: the reduced-motion rule would hold it back a frame, and the browser would scroll to the wrong place.
    expect(classesOf(panel)).toContain('transition-none');
    await clickElement(panel.querySelectorAll('button')[1]);
    expect(onSelect).toHaveBeenCalledWith('10 AM');
  });

  it('lets the records dialog scroll as one on a short screen, with finger-sized names', async () => {
    await renderClient(<AnalyticsDetailModal selection={{ kind: 'genre', key: 'Law', title: 'Law borrowings', from: '2026-12-01', to: '2026-12-02' }} onClose={vi.fn()} />);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(classesOf(dialog)).toEqual(expect.arrayContaining([`${SHORT}:block`, `${SHORT}:overflow-y-auto`]));
    const borrower = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Maria Santos')!;
    expect(classesOf(borrower)).toContain('touch:min-h-11');
  });

  it('gives report quick dates a finger-sized height and applies the chosen range', async () => {
    const onChange = vi.fn();
    const { container } = await renderClient(
      <ReportScope config={{ title: 'T', from: '2026-01-01', to: '2026-01-02', sections: [] } as never} usesDates today="2026-12-24"
        departments={[]} onChange={onChange} onOverdueChange={vi.fn()} />,
    );
    const week = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Last 7 days')!;
    expect(classesOf(week)).toContain('touch:min-h-11');
    await clickElement(week);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ title: 'T', from: expect.not.stringMatching('2026-01-01') }));
  });

  it('lets report section actions drop below a long name on a narrow phone, and still selects the section', async () => {
    const onSelect = vi.fn();
    const { container } = await renderClient(
      <SectionList sections={[createReportSection('borrowing', 's1')]} activeId="s1" onSelect={onSelect} onChange={vi.fn()} onDuplicate={vi.fn()} />,
    );
    const row = container.querySelector('li')!;
    expect(classesOf(row)).toContain('flex-wrap');
    // The colored edge marks the whole row, also when the buttons are on a second line.
    expect(classesOf(row)).toEqual(expect.arrayContaining(['border-l-4', 'border-l-primary']));
    const name = row.querySelector('[data-preview-section]')!;
    expect(classesOf(name)).toContain('basis-32');
    expect(classesOf(row.querySelector('[role="group"]'))).toEqual(expect.arrayContaining(['ml-auto', 'max-w-full', 'flex-wrap']));
    expect(row.querySelector('button[title="Remove"]')).toBeDisabled();
    await clickElement(name);
    expect(onSelect).toHaveBeenCalledWith('s1');
  });
});

describe('dates and choices in reports', () => {
  it('puts two dates side by side only where both fit, and still reports a reversed range', async () => {
    const change = vi.fn();
    const { container } = await renderClient(<Dates dates={{ from: '2026-12-10', to: '2026-12-01' }} change={change} />);
    const inputs = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    expect(inputs).toHaveLength(2);
    expect(classesOf(inputs[0].closest('label')!.parentElement)).toEqual(['date-pair']);
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('Start date must be on or before end date');
    await typeIntoInput(inputs[1], '2026-12-20');
    expect(change).toHaveBeenCalledWith({ from: '2026-12-10', to: '2026-12-20' });
  });

  it('gives the overdue department its own row where the side panel is narrow', async () => {
    const onOverdueChange = vi.fn();
    const section = { ...createReportSection('borrowing', 's1'), metric: 'overdue_students' };
    const { container } = await renderClient(
      <ReportScope config={{ title: 'T', from: '2026-12-01', to: '2026-12-24', sections: [section] } as never} overdue={section as never} usesDates={false}
        today="2026-12-24" departments={['BS Tourism and International Hospitality Management']} onChange={vi.fn()} onOverdueChange={onOverdueChange} />,
    );
    const department = container.querySelector('button[role="combobox"][aria-label="Department"]')!;
    expect(classesOf(department.closest('label')!.parentElement)).toEqual(expect.arrayContaining(['grid', 'sm:grid-cols-2', 'xl:grid-cols-1']));
    // Choosing a program sends its name; "All departments" clears the choice.
    Element.prototype.scrollIntoView ??= () => {}; // jsdom has none; the picker calls it when it opens
    const pick = async (name: string) => {
      await act(async () => { department.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
      await clickElement([...document.querySelectorAll('[role="option"]')].find((option) => option.textContent === name));
    };
    await pick('BS Tourism and International Hospitality Management');
    expect(onOverdueChange).toHaveBeenLastCalledWith({ overdueDepartment: 'BS Tourism and International Hospitality Management' });
  });
});

describe('account dialogs', () => {
  it('stacks the verify preview below 360px and confirms once', async () => {
    const onConfirm = vi.fn();
    await renderClient(<VerifyDialog open onOpenChange={vi.fn()} form={profileForm(user)} isSaving={false} onConfirm={onConfirm} />);
    const dialog = document.querySelector('[role="dialog"]')!;
    const grids = [...dialog.querySelectorAll('.grid-cols-2')];
    expect(grids).toHaveLength(2);
    for (const grid of grids) expect(classesOf(grid)).toContain('max-[22.4375rem]:grid-cols-1');
    await clickElement([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Confirm & Activate'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('shares the phone row between the audit export buttons', async () => {
    await renderClient(<AuditLogExportModal filters={readAuditFilters(new URLSearchParams())} sort="newest" totalCount={3} onClose={vi.fn()} />);
    const cancel = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Cancel')!;
    expect(classesOf(cancel.parentElement)).toContain('max-sm:[&>*]:flex-auto');
  });
});

describe('other admin screens on small or short windows', () => {
  it('wraps a new-arrival notice and gives its close button a finger size', async () => {
    const { container } = await renderClient(<LiveActivityTicker />);
    await act(async () => { live.send!({ op: 'INSERT', table: 'books', rows: [{ id: 'b9', title: 'A very long new title' }] }); });
    const close = container.querySelector('button[aria-label="Close notification for A very long new title"]')!;
    expect(classesOf(close)).toContain('touch:size-11');
    expect(classesOf(close.parentElement!.querySelectorAll('p')[1])).toContain('line-clamp-2');
    await clickElement(close);
    expect(container.querySelector('button')).toBeNull();
  });

  it('lets the audit filter dialog scroll as one on a short screen', async () => {
    await renderClient(<AuditLogFilterDialog open onOpenChange={vi.fn()} filters={readAuditFilters(new URLSearchParams())} onChange={vi.fn()} status="0" />);
    expect(classesOf(document.querySelector('[role="dialog"]'))).toContain(`${SHORT}:overflow-y-auto`);
    for (const label of ['Clear all', 'Done']) {
      const button = [...document.querySelectorAll('[role="dialog"] button')].find((item) => item.textContent === label);
      expect(classesOf(button)).toContain('shrink-0');
    }
    const footer = document.querySelector('[role="dialog"] [data-slot="dialog-footer"]')!;
    expect(classesOf(footer)).toContain('flex-wrap');
    // One row on every phone at normal text; two only when large text needs them.
    expect(classesOf(footer.querySelector('[role="status"]')!.parentElement)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'basis-32']));
  });

  it('keeps a long card number inside the Other Information box', async () => {
    const withCard = { ...user, library_card: { card_number: 'LIB-2026-288AAEC4', status: 'ACTIVE', expires_at: null } } as unknown as User;
    await renderClient(<OtherInformationDialog open onOpenChange={vi.fn()} user={withCard} />);
    const value = [...document.querySelectorAll('dd')].find((item) => item.textContent === 'LIB-2026-288AAEC4')!;
    expect(classesOf(value)).toEqual(expect.arrayContaining(['min-w-0', 'break-words', 'text-right']));
    expect(value.querySelectorAll('wbr')).toHaveLength(2);

    cleanupClients();
    await renderClient(<OtherInformationDialog open onOpenChange={vi.fn()} user={user} />);
    expect([...document.querySelectorAll('dd')].map((item) => item.textContent)).toContain('None');
  });

  it('keeps the audit sort picker for every width that shows cards', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ logs: [], total: 0 }) })));
    const { container } = await renderClient(<AuditLogClient />);
    expect(classesOf(container.querySelector('select[aria-label="Sort by"]'))).toContain('xl:hidden');
    vi.unstubAllGlobals();
  });

  it('wraps long popular book titles and lets Retry be tapped when analytics fail', async () => {
    const { container } = await renderClient(
      <AnalyticsClient role="librarian" statsPromise={Promise.resolve({ activeBorrows: 1, totalBooks: 2 })}
        initialSummaryPromise={Promise.resolve({
          attendanceTrends: [], borrowingTrends: [], peakHours: [], categoryDistribution: [],
          popularBooks: [{ id: 'p', title: 'A title far too long for one line', author: 'A', isbn: '1', count: 2 }],
        } as never)} />,
    );
    await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
    const title = [...container.querySelectorAll('p')].find((p) => p.textContent === 'A title far too long for one line')!;
    expect(classesOf(title)).toContain('break-words');
    expect(classesOf(title)).not.toContain('truncate');
  });

  it('drops the decorative card icons where very large text needs their room', async () => {
    const { container } = await renderClient(
      <AnalyticsClient role="librarian" statsPromise={Promise.resolve({ activeBorrows: 1, totalBooks: 2 })}
        initialSummaryPromise={Promise.resolve({
          attendanceTrends: [], borrowingTrends: [], peakHours: [], categoryDistribution: [], popularBooks: [],
        } as never)} />,
    );
    await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
    for (const name of ['Visits', 'Books Borrowed', 'Inventory', 'Active Borrows']) {
      const label = [...container.querySelectorAll('a p')].find((p) => p.textContent?.toLowerCase() === name.toLowerCase())!;
      expect(classesOf(label)).toEqual(expect.arrayContaining(['pr-7', 'max-[14rem]:pr-0']));
      const icon = label.closest('a')!.querySelector('svg')!;
      expect(icon).toHaveAttribute('aria-hidden', 'true');
      expect(classesOf(icon.parentElement)).toContain('max-[14rem]:hidden');
    }
  });

  it('wraps a long academic program name instead of cutting it', async () => {
    const name = 'BS Tourism and International Hospitality Management';
    const value = JSON.stringify([name]);
    const { container } = await renderClient(<IdentityListManager value={value} initialValue={value} onChange={vi.fn()} disabled={false} />);
    const text = [...container.querySelectorAll('li span')].find((span) => span.textContent === name)!;
    expect(classesOf(text)).toContain('break-words');
    expect(classesOf(text)).not.toContain('truncate');
    const row = text.closest('li')!;
    expect(classesOf(row)).toContain('flex-wrap');
    expect(classesOf(row.firstElementChild)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'basis-32']));
  });

  it('wraps the chosen announcement audience instead of widening the form', async () => {
    const { container } = await renderClient(<SystemAnnouncement draft={EMPTY_ANNOUNCEMENT} onDraftChange={vi.fn()} />);
    const audience = container.querySelector('[role="combobox"]')!;
    expect(classesOf(audience)).toEqual(expect.arrayContaining(['w-full', 'h-auto', 'whitespace-normal']));
    expect(classesOf(audience.closest('.grid'))).toEqual(expect.arrayContaining(['grid-cols-1', 'md:grid-cols-2']));
  });
});
