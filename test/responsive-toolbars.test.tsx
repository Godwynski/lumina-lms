import * as React from 'react';
import { Suspense, act } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupClients, clickElement, renderClient, typeIntoInput } from './helpers/render';
import { attendancePage } from './helpers/attendance';
import attendanceStyles from '@/app/(authenticated)/attendance/AttendanceToolbar.module.css';

/** The bar at the top of each page: search, filters, sort and actions, from a small phone to a desktop. */

const nav = vi.hoisted(() => ({ params: '', router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() } }));
vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  useSearchParams: () => new URLSearchParams(nav.params),
  usePathname: () => '/',
}));
vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt }: { alt?: string }) => <img alt={alt ?? ''} />,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
// Server actions are the server boundary.
vi.mock('@/lib/actions/users', () => ({ getUsers: vi.fn(async () => ({ users: [], total: 0 })) }));
vi.mock('@/lib/actions/history', () => ({
  exportBorrowingHistory: vi.fn(async () => ({ success: true, data: [] })),
  settleBorrowingFine: vi.fn(),
  getUserBorrowingHistory: vi.fn(async () => ({ success: true, data: { records: [], totalCount: 0 } })),
}));
const attendance = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/lib/actions/attendance', () => ({ recordAttendanceByCard: vi.fn(), getAttendanceHistoryPage: attendance.load }));
vi.mock('@/lib/actions/analytics', () => ({ getAnalyticsSummary: vi.fn(async () => null) }));
vi.mock('@/lib/actions/catalog', () => ({
  getBooksForExport: vi.fn(async () => []), batchImportBooks: vi.fn(), previewBatchImport: vi.fn(),
  getBookAdminDetails: vi.fn(), getBookPublicDetails: vi.fn(), getCategories: vi.fn(async () => []),
}));
const notices = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@/hooks/use-notifications', () => ({ useNotifications: () => notices.value }));

import { ToolbarSearchField } from '@/components/common/ToolbarSearchField';
import { PreferencesProvider } from '@/components/providers/PreferencesProvider';
import { BatchTaskProvider } from '@/components/providers/BatchTaskProvider';
import { ModernInventoryClient } from '@/components/inventory/ModernInventoryClient';
import { StudentCatalogClient } from '@/app/(authenticated)/student-catalog/StudentCatalogClient';
import { StaffAttendance } from '@/app/(authenticated)/attendance/StaffAttendance';
import HistoryContent from '@/app/(authenticated)/history/HistoryContent';
import { UsersContent } from '@/app/(authenticated)/users/UsersContent';
import { UserDetailClient } from '@/app/(authenticated)/users/[id]/UserDetailClient';
import { AnalyticsClient } from '@/app/(authenticated)/analytics/AnalyticsClient';
import NotificationsPage from '@/app/(authenticated)/notifications/page';
import { AuditLogClient } from '@/components/admin/AuditLogClient';
import { PolicyLayout } from '@/components/admin/policies/PolicyLayout';
import type { User } from '@/lib/types';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const button = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)!;
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });

beforeEach(() => {
  nav.params = '';
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ jobs: [], logs: [], total: 0 }))));
  attendance.load.mockImplementation(async () => attendancePage());
});
afterEach(() => {
  cleanupClients();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('search field shared by every top bar', () => {
  function Field({ onClear }: { onClear: () => void }) {
    const [text, setText] = React.useState('');
    return <ToolbarSearchField label="Search" placeholder="Search" value={text} onChange={setText} onClear={() => { setText(''); onClear(); }} />;
  }

  it('shows a finger-sized clear button only while there is text, and keeps the cursor in the field', async () => {
    const onClear = vi.fn();
    const { container } = await renderClient(<Field onClear={onClear} />);
    const input = container.querySelector('input')!;
    const clear = () => container.querySelector('button[aria-label="Clear search"]');
    expect(clear()).toBeNull();
    // No room is kept for a button that is not there, so the hint text fits narrow phones.
    expect(input).toHaveClass('pr-3');

    await typeIntoInput(input, 'botany');
    expect(clear()).toHaveClass('touch:size-11');
    expect(input).toHaveClass('pr-11');

    await clickElement(clear());
    expect(input.value).toBe('');
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(input);
    expect(clear()).toBeNull();
  });
});

describe('attendance bar', () => {
  it('names the scan and typed-ID buttons in words, and opens the ID form', async () => {
    const { container } = await renderClient(<StaffAttendance initialHistory={attendancePage()} />);
    expect(button(container, 'Scan QR')).toBeVisible();
    const enterId = button(container, 'Enter ID');
    expect(enterId).toHaveAttribute('aria-expanded', 'false');
    await clickElement(enterId);
    expect(enterId).toHaveAttribute('aria-expanded', 'true');
    expect(document.activeElement).toBe(container.querySelector('#attendance-card-id'));
  });

  it('gives the date button its calendar icon only after its words, so the search hint fits first', async () => {
    const { container } = await renderClient(<StaffAttendance initialHistory={attendancePage()} />);
    const dates = button(container, 'Date range');
    expect(dates.querySelector('span')).toHaveClass(attendanceStyles.wideLabel);
    expect(dates.querySelector('svg:last-of-type')).toHaveClass(attendanceStyles.wideIcon);
    expect(attendanceStyles.wideIcon).not.toBe(attendanceStyles.wideLabel);
    await clickElement(dates);
    expect(dates).toHaveAttribute('aria-expanded', 'true');
  });

  it('clears the log search with one tap and loads all records again', async () => {
    const { container } = await renderClient(<StaffAttendance initialHistory={attendancePage()} />);
    const search = container.querySelector<HTMLInputElement>('input[aria-label="Search attendance by patron name or ID"]')!;
    await typeIntoInput(search, 'Ana');
    await act(async () => { await new Promise((done) => setTimeout(done, 600)); });
    expect(attendance.load).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Ana' }));
    await clickElement(container.querySelector('button[aria-label="Clear search"]'));
    await settle();
    expect(search.value).toBe('');
    expect(attendance.load.mock.lastCall![0].search ?? '').toBe('');
  });
});

describe('notifications bar', () => {
  const note = (id: string, title: string) => ({
    id, user_id: 'u1', title, content: 'c', type: 'SYSTEM', priority: 'medium', is_read: true, metadata: {}, created_at: '2026-12-01T00:00:00Z',
  });
  beforeEach(() => {
    notices.value = {
      notifications: [note('n1', 'Hold Ready')], unreadCount: 0, olderUnread: 0, markAsRead: vi.fn(), markAllAsRead: vi.fn(),
      loading: false, error: null, refresh: vi.fn(), hasMore: false, loadingMore: false, loadMore: vi.fn(),
      searchNotifications: vi.fn(async () => []),
    };
  });

  it('offers a clear button that brings the full list back', async () => {
    const { container } = await renderClient(<NotificationsPage />);
    expect(container.querySelector('[aria-label="Filter notifications"]')).toHaveClass(
      'max-w-full', 'flex-wrap', 'touch:group-data-[orientation=horizontal]/tabs:h-auto',
    );
    const search = container.querySelector<HTMLInputElement>('input[aria-label="Search all notifications"]')!;
    await typeIntoInput(search, 'zzz');
    await act(async () => { await new Promise((done) => setTimeout(done, 600)); });
    expect(container).toHaveTextContent('No matches found');
    await clickElement(container.querySelector('button[aria-label="Clear search"]'));
    await settle();
    expect(container).toHaveTextContent('Hold Ready');
  });

  it.each([['Unread', 'No unread notifications right now.'], ['History', 'No read notification history yet.']])(
    'says a search found nothing on the %s tab instead of calling it empty', async (tab, emptyText) => {
      (notices.value as { notifications: unknown[] }).notifications = [];
      const { container } = await renderClient(<NotificationsPage />);
      const trigger = [...container.querySelectorAll('[role="tab"]')].find((item) => item.textContent?.trim() === tab)!;
      await act(async () => { trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); });
      expect(container).toHaveTextContent(emptyText);
      await typeIntoInput(container.querySelector<HTMLInputElement>('input[aria-label="Search all notifications"]'), 'zzz');
      await act(async () => { await new Promise((done) => setTimeout(done, 600)); });
      expect(container).toHaveTextContent('No matches found. Try another search keyword.');
      expect(container).not.toHaveTextContent(emptyText);
    });

  it('shows the actions either as a menu or as buttons, never both or neither', async () => {
    const { container } = await renderClient(<NotificationsPage />);
    expect(container.querySelector('button[aria-label="Notification actions"]')).toHaveClass('xl:hidden');
    expect(button(container, 'Clear read')).toHaveClass('hidden', 'xl:inline-flex');
  });
});

describe('borrowing history bar', () => {
  const render = async (userRole: string, statusFilter = 'all') => {
    const { container } = await renderClient(
      <Suspense fallback={null}>
        <HistoryContent historyPromise={Promise.resolve({ records: [], totalCount: 0 })} page={1} statusFilter={statusFilter} searchQuery="" userRole={userRole as never} />
      </Suspense>,
    );
    await settle();
    return container;
  };

  it('keeps the patron\'s export and print beside the search instead of on a row of their own', async () => {
    const container = await render('patron');
    const row = container.querySelector('input[aria-label="Search borrowing history"]')!.closest('.app-toolbar-row')!;
    expect(row).toContainElement(button(container, 'Print'));
    expect(row).toContainElement(button(container, 'Export (.xlsx)'));
    expect(button(container, 'Print').parentElement).toHaveClass('hidden', 'xl:flex');
    expect(container.querySelector('button[aria-label="History report actions"]')).toHaveClass('xl:hidden');
  });

  it('lets the pickers wrap before their text is cut', async () => {
    const container = await render('librarian');
    expect(container.querySelector('select[aria-label="Borrowing status"]')).toHaveClass('shrink-0', 'grow', 'lg:hidden');
    expect(container.querySelector('select[aria-label="Sort by"]')).toHaveClass('grow', 'xl:hidden');
    expect(container.querySelector('[aria-label="Filter settlements by resolution"]')).toBeNull();
  });

  it('adds the paid/condoned choice only on settlements', async () => {
    nav.params = 'status=SETTLED';
    const container = await render('librarian', 'SETTLED');
    const choice = container.querySelector('[aria-label="Filter settlements by resolution"]')!;
    expect(choice).toHaveTextContent('Condoned');
    await clickElement(button(choice, 'Paid'));
    const href = String((nav.router.push.mock.lastCall ?? nav.router.replace.mock.lastCall)?.[0]);
    expect(href).toContain('resolution=PAID');
  });
});

describe('inventory and catalog bars', () => {
  const inPreferences = (role: string, ui: React.ReactNode) => (
    <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole={role as never}><Suspense fallback={null}>{ui}</Suspense></PreferencesProvider>
  );

  it('offers Batch Operations as a menu below 1280px and as a button from there, so the bar stays one row', async () => {
    const { container } = await renderClient(inPreferences('librarian',
      <BatchTaskProvider><ModernInventoryClient books={[]} totalItems={0} categories={[]} canManage /></BatchTaskProvider>));
    await settle();
    expect(container.querySelector('button[aria-label="Inventory actions"]')).toHaveClass('xl:hidden');
    // On a phone the button is never narrower than its own word; the row wraps instead.
    expect(container.querySelector('button[aria-label="Filters"]')).toHaveClass('flex-1', 'touch:min-w-fit');
    const batch = container.querySelector('button[aria-label="Batch operations"]');
    expect(batch).toHaveClass('hidden', 'xl:inline-flex');
    await clickElement(batch);
    expect(document.querySelector('[role="dialog"]')).toHaveTextContent('Batch Operations');
    expect([...document.querySelectorAll('[role="dialog"] [role="tab"]')].map((tab) => tab.textContent)).toEqual(['Import', 'Export']);
  });

  it('scrolls each whole filter window where large text leaves too little height, so its last button stays reachable', async () => {
    const person = { id: 'u1', name: 'Maria Santos', email: 'm@x.ph', role: 'patron', status: 'ACTIVE', joined: 'Aug 2026' } as unknown as User;
    const windows: [React.ReactElement, string, string][] = [
      [<UsersContent key="u" users={[person]} count={1} currentRole="super_admin" />, 'Filters', 'overflow-y-auto'],
      [inPreferences('librarian', <BatchTaskProvider><ModernInventoryClient books={[]} totalItems={0} categories={[]} canManage /></BatchTaskProvider>), 'Filters', 'overflow-y-auto'],
      [inPreferences('patron', <StudentCatalogClient booksPromise={Promise.resolve({ books: [], total: 0, hasMore: false })} categoriesPromise={Promise.resolve([])} reservationsPromise={Promise.resolve([])} />), 'Filters & Sort', 'overflow-y-auto'],
    ];
    for (const [ui, label, body] of windows) {
      const { container, unmount } = await renderClient(ui);
      await settle();
      await clickElement(container.querySelector(`button[aria-label="${label}"]`) ?? button(container, label));
      const sheet = document.querySelector('[role="dialog"]')!;
      expect(sheet).toHaveClass('overflow-hidden', '[@media(max-height:20rem)]:overflow-y-auto');
      expect([...sheet.children].find((part) => part.classList.contains(body))).toHaveClass('[@media(max-height:20rem)]:overflow-visible');
      unmount();
    }
  });

  it('fits the "Filters" and "Find shelf" words on the narrowest phone', async () => {
    const { container } = await renderClient(inPreferences('librarian',
      <BatchTaskProvider><ModernInventoryClient books={[]} totalItems={0} categories={[]} sections={['Filipiniana, Theses and Special Collections']} canManage /></BatchTaskProvider>));
    await settle();
    const filters = button(container, 'Filters');
    expect(filters).toHaveClass('max-[22.4375rem]:px-2');
    expect(filters.querySelector('svg')).toHaveClass('max-[18.6875rem]:hidden');
    await clickElement(filters);
    expect(button(document.body, 'Find shelf')).toHaveClass('shrink-0');
    // Section names come from the library and can be long; the toolbar's fixed height would squeeze two lines.
    const section = document.querySelector('[role="combobox"][aria-label="Section"]')!;
    expect(section).toHaveClass('h-auto', 'min-h-11', 'whitespace-normal');
    expect(section).not.toHaveClass('app-toolbar-control');
  });

  it('pins the inventory bar only on screens tall enough to still show books below it', async () => {
    const { container } = await renderClient(inPreferences('librarian',
      <BatchTaskProvider><ModernInventoryClient books={[]} totalItems={0} categories={[]} canManage={false} /></BatchTaskProvider>));
    const bar = container.querySelector('.app-toolbar')!;
    expect(bar).toHaveClass('[@media(min-height:37.5rem)]:sticky');
    expect(bar).not.toHaveClass('sticky');
  });

  it('gives the catalog search its own row on phones and shares one from 768px', async () => {
    const { container } = await renderClient(inPreferences('patron',
      <StudentCatalogClient booksPromise={Promise.resolve({ books: [], total: 0, hasMore: false })} categoriesPromise={Promise.resolve([])} reservationsPromise={Promise.resolve([])} sectionsPromise={Promise.resolve(['Filipiniana, Theses and Special Collections'])} />));
    await settle();
    expect(container.querySelector('input[aria-label="Search the catalog"]')!.parentElement).toHaveClass('max-md:basis-full');
    const filters = container.querySelector('button[aria-label^="Filters"]')!;
    expect(filters.parentElement).toHaveClass('flex-1', 'md:flex-none', 'lg:hidden');
    // Voice control finds a button by the words it shows
    expect(filters).toHaveAccessibleName(filters.textContent!.trim());
    await clickElement(filters);
    expect(document.querySelector('[role="dialog"]')).toHaveTextContent('Catalog Filters');
    expect(document.querySelector('[role="dialog"] [aria-label="Section"]')).toHaveClass('h-auto', 'min-h-11', 'whitespace-normal', 'w-full');
  });
});

describe('admin bars', () => {
  const user = {
    id: 'u1', name: 'Maria Santos', email: 'm@x.ph', role: 'patron', status: 'ACTIVE', student_id: 'STU-1', department: 'BSIT', joined: 'Aug 2026',
  } as unknown as User;

  it('lets the user and audit searches fill the row, so the buttons line up on the right', async () => {
    const users = await renderClient(<UsersContent users={[user]} count={1} currentRole="super_admin" />);
    const audit = await renderClient(<SWRConfig value={{ provider: () => new Map() }}><AuditLogClient /></SWRConfig>);
    for (const search of [
      users.container.querySelector('input[aria-label="Search users by name or email"]')!,
      audit.container.querySelector('input[aria-label="Search audit records"]')!,
    ]) {
      expect(search.parentElement).toHaveClass('app-toolbar-search');
      expect(search.parentElement!.className).not.toContain('max-w');
    }
    expect(button(users.container, 'Filters')).toHaveClass('max-sm:grow');
    // On a phone the sort picker drops to its own row before its text is cut.
    expect(audit.container.querySelector('select[aria-label="Sort by"]')).toHaveClass('shrink-0', 'max-sm:grow', 'max-sm:order-last');
  });

  it('fills each phone row with settings buttons and still opens the chosen section', async () => {
    const { container } = await renderClient(<PolicyLayout settings={[]} categories={[]} role="super_admin" />);
    const group = container.querySelector('[aria-label="Policy categories"]')!;
    const tabs = [...group.querySelectorAll('button')];
    expect(tabs).toHaveLength(7);
    for (const tab of tabs) expect(tab).toHaveClass('max-sm:grow', 'touch:min-h-11');
    await clickElement(button(group, 'Lifecycle'));
    expect(button(group, 'Lifecycle')).toHaveAttribute('aria-pressed', 'true');
  });

  it('names the user page once: the header has the title, the page has a labelled region', async () => {
    const { container } = await renderClient(<UserDetailClient initialUser={user} currentRole="librarian" />);
    expect(container.querySelector('section[aria-label="User Profile"]')).toHaveTextContent('Maria Santos');
    expect([...container.querySelectorAll('h1, h2')].map((heading) => heading.textContent)).not.toContain('User Profile');
  });

  it('leaves no gap above analytics for the print-only heading', async () => {
    const { container } = await renderClient(
      <AnalyticsClient role="librarian" statsPromise={Promise.resolve({ activeBorrows: 1, totalBooks: 2 })}
        initialSummaryPromise={Promise.resolve({ attendanceTrends: [], borrowingTrends: [], peakHours: [], categoryDistribution: [], popularBooks: [] } as never)} />,
    );
    await settle();
    const page = container.firstElementChild!;
    expect(page.firstElementChild).toHaveClass('hidden', 'print:block');
    // "gap" skips hidden items; "space-y" would push the first visible one down.
    expect(page).toHaveClass('flex', 'flex-col', 'gap-5');
    const demand = [...container.querySelectorAll('p')].find((p) => p.textContent === 'High Demand Catalog')!;
    expect(demand.parentElement).toHaveClass('gap-3');
  });
});
