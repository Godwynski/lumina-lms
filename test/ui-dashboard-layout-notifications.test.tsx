import { createRequire } from 'node:module';
import * as React from 'react';
import { Suspense, act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@supabase/supabase-js';
import { m } from 'framer-motion';
import { BookOpen, Plus } from 'lucide-react';
import {
  renderClient,
  cleanupClients,
  clickElement,
  typeIntoInput,
  pressKey,
} from './helpers/render';
import { withLive } from './helpers/realtime';

// ---------------------------------------------------------------------------
// DOM / Browser polyfills for jsdom
// ---------------------------------------------------------------------------
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (typeof Element !== 'undefined') {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
}

let mockReducedMotion = false;
let mockMobileViewport = false;
const mediaListeners = new Map<string, Set<() => void>>();

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  configurable: true,
  value: vi.fn((query: string) => {
    const isReduced = query.includes('prefers-reduced-motion');
    const isMaxWidth = query.includes('max-width');
    const listeners = mediaListeners.get(query) ?? new Set<() => void>();
    mediaListeners.set(query, listeners);
    return {
      get matches() {
        if (isReduced) return mockReducedMotion;
        if (isMaxWidth) return mockMobileViewport;
        return false;
      },
      media: query,
      onchange: null,
      addEventListener: (_event: string, cb: () => void) => {
        listeners.add(cb);
      },
      removeEventListener: (_event: string, cb: () => void) => {
        listeners.delete(cb);
      },
      addListener: (cb: () => void) => {
        listeners.add(cb);
      },
      removeListener: (cb: () => void) => {
        listeners.delete(cb);
      },
      dispatchEvent: () => true,
    };
  }),
});

type IntersectionCallback = (entries: IntersectionObserverEntry[]) => void;
let lastIntersectionObserver: {
  callback: IntersectionCallback;
  observed: Element[];
  disconnected: boolean;
} | null = null;

globalThis.IntersectionObserver = class MockIntersectionObserver {
  private callback: IntersectionCallback;
  private observed: Element[] = [];
  private disconnected = false;

  constructor(callback: IntersectionCallback) {
    this.callback = callback;
    lastIntersectionObserver = {
      callback,
      observed: this.observed,
      disconnected: false,
    };
  }
  observe(el: Element) {
    this.observed.push(el);
    if (lastIntersectionObserver) {
      lastIntersectionObserver.observed = this.observed;
    }
  }
  unobserve() {}
  disconnect() {
    this.disconnected = true;
    if (lastIntersectionObserver) {
      lastIntersectionObserver.disconnected = true;
    }
  }
  takeRecords() {
    return [];
  }
  readonly root = null;
  readonly rootMargin = '';
  readonly thresholds: readonly number[] = [];
} as unknown as typeof IntersectionObserver;

// ---------------------------------------------------------------------------
// External boundary mocks
// ---------------------------------------------------------------------------
const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
const mockRouterRefresh = vi.fn();
const mockRouterPrefetch = vi.fn();
const mockRouter = {
  push: mockRouterPush,
  replace: mockRouterReplace,
  refresh: mockRouterRefresh,
  prefetch: mockRouterPrefetch,
};
let mockPathname = '/dashboard';
let mockSearchParamsString = '';
let mockPendingHref: string | undefined;
const MockLinkHref = React.createContext<string | undefined>(undefined);

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(mockSearchParamsString),
}));

vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: React.useContext(MockLinkHref) === mockPendingHref && mockPendingHref !== undefined }),
  default: ({
    href,
    children,
    prefetch,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean | 'auto' | null;
  }) => (
    <MockLinkHref.Provider value={href}>
      <a href={href} data-prefetch={prefetch ?? 'auto'} {...props}>
        {children}
      </a>
    </MockLinkHref.Provider>
  ),
}));

vi.mock('next/image', () => ({
  default: (
    props: React.ImgHTMLAttributes<HTMLImageElement> & {
      fill?: boolean;
      priority?: boolean;
      unoptimized?: boolean;
    }
  ) => {
    const rest = { ...props };
    delete rest.fill;
    delete rest.priority;
    delete rest.unoptimized;
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt={rest.alt ?? ''} {...rest} />;
  },
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockToastInfo = vi.fn();
const mockToastWarning = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
    info: (...args: unknown[]) => mockToastInfo(...args),
    warning: (...args: unknown[]) => mockToastWarning(...args),
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const mockGetDashboardStats = vi.fn();
const mockGetBookCopyTitle = vi.fn();
vi.mock('@/lib/actions/dashboard', () => ({
  getDashboardStats: (...args: unknown[]) => mockGetDashboardStats(...args),
  getBookCopyTitle: (...args: unknown[]) => mockGetBookCopyTitle(...args),
}));

const mockCancelReservation = vi.fn();
const mockGetMyReservations = vi.fn();
const mockGetBookAvailabilityStatus = vi.fn();
vi.mock('@/lib/actions/reservations', () => ({
  cancelReservation: (...args: unknown[]) => mockCancelReservation(...args),
  getMyReservations: (...args: unknown[]) => mockGetMyReservations(...args),
  getBookAvailabilityStatus: (...args: unknown[]) =>
    mockGetBookAvailabilityStatus(...args),
}));

const mockLookupAndImportISBN = vi.fn();
const mockGetBookAdminDetails = vi.fn();
const mockGetBookPublicDetails = vi.fn();
vi.mock('@/lib/actions/catalog', () => ({
  lookupAndImportISBN: (...args: unknown[]) => mockLookupAndImportISBN(...args),
  getBookAdminDetails: (...args: unknown[]) => mockGetBookAdminDetails(...args),
  getBookPublicDetails: (...args: unknown[]) => mockGetBookPublicDetails(...args),
}));

const mockGetMe = vi.fn();
vi.mock('@/lib/auth-helpers', () => ({
  getMe: (...args: unknown[]) => mockGetMe(...args),
}));

type RealtimeHandler = (payload: { new: Record<string, unknown> }) => void;
const registeredChannels: Array<{
  name: string;
  handlers: Array<{
    event: string;
    table?: string;
    callback: RealtimeHandler;
  }>;
}> = [];

const mockCreateClient = vi.fn();
vi.mock('@/lib/actions/sign-out', () => ({ recordSignOut: async () => {} }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => mockCreateClient(),
}));

const mockToPng = vi.hoisted(() => vi.fn());
vi.mock('html-to-image', () => ({
  toPng: mockToPng,
}));
const nodeRequire = createRequire(import.meta.url);
const cjsHtmlToImage = nodeRequire('html-to-image') as { toPng: (...args: unknown[]) => Promise<string> };
cjsHtmlToImage.toPng = (...args: unknown[]) => mockToPng(...args);

// ---------------------------------------------------------------------------
// Real component imports
// ---------------------------------------------------------------------------
import { ActivitySection } from '@/components/dashboard/ActivitySection';
import { AnnouncementBanner } from '@/components/dashboard/AnnouncementBanner';
import { DashboardClient } from '@/components/dashboard/DashboardClient';
import { DashboardContent } from '@/components/dashboard/DashboardContent';
import { LiveActivityTicker } from '@/components/dashboard/LiveActivityTicker';
import { SupportSection } from '@/components/dashboard/SupportSection';

import { BreadcrumbNav } from '@/components/layout/BreadcrumbNav';
import { Logo } from '@/components/layout/Logo';
import { MainHeader } from '@/components/layout/MainHeader';
import { NavigationGuard } from '@/components/layout/NavigationGuard';
import { ProtectedNav } from '@/components/layout/ProtectedNav';
import { UserNav } from '@/components/layout/UserNav';

import { NotificationBell } from '@/components/notifications/NotificationBell';
import { NotificationDetailsDialog } from '@/components/notifications/NotificationDetailsDialog';
import { NotificationList } from '@/components/notifications/NotificationList';
import type { Notification } from '@/hooks/use-notifications';

import { AnimationProvider } from '@/components/providers/animation-provider';
import {
  BatchTaskProvider,
  useBatchTask,
} from '@/components/providers/BatchTaskProvider';
import {
  PreferencesProvider,
  usePreferences,
} from '@/components/providers/PreferencesProvider';

import { BookArt } from '@/components/landing/book-art';
import { Hero } from '@/components/hero';
import { EnvVarWarning } from '@/components/env-var-warning';

import {
  Avatar,
  AvatarImage,
  AvatarFallback,
  AvatarBadge,
  AvatarGroup,
  AvatarGroupCount,
} from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectLabel,
  SelectItem,
  SelectSeparator,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
  SheetClose,
} from '@/components/ui/sheet';
import {
  SidebarProvider,
  Sidebar,
  SidebarTrigger,
  SidebarRail,
  SidebarInset,
  SidebarInput,
  SidebarHeader,
  SidebarFooter,
  SidebarSeparator,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  useSidebar,
} from '@/components/ui/sidebar';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card';
import { CardLink, CardButton } from '@/components/ui/card-action';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { MicrosoftIcon } from '@/components/ui/microsoft-icon';
import { FieldControlIdContext } from '@/components/ui/field-context';
import { CompactPagination } from '@/components/ui/compact-pagination';
import { BorrowerDetailsModal } from '@/components/common/BorrowerDetailsModal';
import DigitalCard from '@/components/library/DigitalCard';
import MyCardContainer from '@/components/library/MyCardContainer';
import type { BorrowingRecord } from '@/lib/actions/history';
import type { Category, ProfileData, Reservation } from '@/lib/types';

// ---------------------------------------------------------------------------
// Test Helpers
// ---------------------------------------------------------------------------
function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    email: 'ada.lovelace@alabang.sti.edu.ph',
    app_metadata: {},
    user_metadata: { full_name: 'Ada Lovelace', avatar_url: '/avatar.png' },
    aud: 'authenticated',
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  } as User;
}

function makeProfile(overrides: Partial<ProfileData> = {}): ProfileData {
  return {
    id: 'user-1',
    full_name: 'Ada Lovelace',
    email: 'ada.lovelace@alabang.sti.edu.ph',
    role: 'patron',
    status: 'ACTIVE',
    student_id: 'STU-20260001',
    department: 'BS Computer Science',
    avatar_url: '/avatar.png',
    address: null,
    phone: null,
    updated_at: '2026-01-02T00:00:00Z',
    permissions: {
      manage_circulation: false,
      manage_attendance: false,
      view_admin_dashboard: false,
    },
    ...overrides,
  };
}

function makeSupabaseMock(options?: {
  sessionUser?: { id: string } | null;
  notifications?: Notification[];
  unreadCount?: number;
  notifError?: { message: string } | null;
  markReadError?: { message: string } | null;
  signOutError?: { message: string } | null;
  oauthError?: { message: string } | null;
}) {
  const notifications = options?.notifications ?? [];
  const unreadCount =
    options?.unreadCount ?? notifications.filter((n) => !n.is_read).length;

  const mockUpdateEq = vi.fn().mockResolvedValue({
    error: options?.markReadError ?? null,
  });
  const mockUpdate = vi.fn().mockReturnValue({
    eq: mockUpdateEq,
  });

  const makeQueryBuilder = () => {
    let headMode = false;
    const builder = {
      select: vi.fn((_cols?: string, opts?: { count?: string; head?: boolean }) => {
        if (opts?.head) headMode = true;
        return builder;
      }),
      eq: vi.fn(() => builder),
      in: vi.fn(() => builder),
      lt: vi.fn(() => builder),
      or: vi.fn(() => builder),
      order: vi.fn(() => builder),
      limit: vi.fn(async () => ({
        data: options?.notifError ? null : notifications,
        error: options?.notifError ?? null,
      })),
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
      update: mockUpdate,
      then: (resolve: (val: unknown) => void) => {
        if (headMode) {
          resolve({
            count: options?.notifError ? null : unreadCount,
            error: options?.notifError ?? null,
          });
        } else {
          resolve({
            data: options?.notifError ? null : notifications,
            error: options?.notifError ?? null,
          });
        }
      },
    };
    return builder;
  };

  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: {
          session:
            options?.sessionUser === null
              ? null
              : { user: options?.sessionUser ?? { id: 'user-1' } },
        },
      }),
      signOut: vi.fn().mockResolvedValue({ error: options?.signOutError ?? null }),
      signInWithOAuth: vi
        .fn()
        .mockResolvedValue({ error: options?.oauthError ?? null }),
    },
    from: vi.fn((table: string) => {
      if (table === 'notifications') {
        return {
          select: (cols?: string, opts?: { count?: string; head?: boolean }) =>
            makeQueryBuilder().select(cols, opts),
          update: () => ({
            eq: vi.fn(() => ({
              eq: mockUpdateEq,
              then: (resolve: (val: unknown) => void) =>
                resolve({ error: options?.markReadError ?? null }),
            })),
          }),
        };
      }
      return makeQueryBuilder();
    }),
    channel: vi.fn((name: string) => {
      const entry = {
        name,
        handlers: [] as Array<{
          event: string;
          table?: string;
          callback: RealtimeHandler;
        }>,
      };
      registeredChannels.push(entry);
      const ch = {
        on: vi.fn(
          (
            _type: string,
            filter: { event?: string; table?: string },
            cb: RealtimeHandler
          ) => {
            entry.handlers.push({
              event: _type === 'broadcast' ? 'broadcast' : filter.event ?? '*',
              table: filter.table,
              callback: cb,
            });
            return ch;
          }
        ),
        subscribe: vi.fn(() => ch),
      };
      return ch;
    }),
    removeChannel: vi.fn().mockResolvedValue('ok'),
    _mockUpdateEq: mockUpdateEq,
  };
}

/** Delivers a Broadcast-from-Database message to the tab's shared realtime connection. */
async function deliverLive(table: string, op: string, rows: Record<string, unknown>[] = [{}]) {
  const handler = registeredChannels.flatMap((c) => c.handlers).filter((h) => h.event === 'broadcast').at(-1)?.callback as
    | ((message: { event: string; payload: unknown }) => void)
    | undefined;
  expect(handler).toBeDefined();
  await act(async () => {
    handler?.({ event: table, payload: { op, rows } });
    await Promise.resolve();
  });
}

function findButtonByText(
  root: ParentNode,
  text: string
): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((btn) =>
    btn.textContent?.toLowerCase().includes(text.toLowerCase())
  ) as HTMLButtonElement | undefined;
}

async function openRadixPopup(trigger: HTMLElement): Promise<void> {
  await pressKey(trigger, 'Enter');
}

function makeNotification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: 'notif-1',
    user_id: 'user-1',
    title: 'Book Due Tomorrow',
    content: 'Clean Code is due back tomorrow at 5 PM.',
    type: 'DUE_SOON',
    priority: 'medium',
    is_read: false,
    metadata: {},
    created_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Global setup / teardown
// ---------------------------------------------------------------------------
let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  registeredChannels.length = 0;
  mockPathname = '/dashboard';
  mockSearchParamsString = '';
  mockReducedMotion = false;
  mockMobileViewport = false;
  lastIntersectionObserver = null;

  const defaultSb = makeSupabaseMock();
  mockCreateClient.mockReturnValue(defaultSb);

  fetchSpy = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ preferences: { theme: 'light' } }),
  });
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  cleanupClients();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ===========================================================================
// 1. Dashboard Components
// ===========================================================================
describe('Dashboard Components', () => {
  it('ActivitySection renders empty states when borrows, reservations, and logs are empty', async () => {
    const { container } = await renderClient(
      <ActivitySection
        activeBorrows={[]}
        reservations={[]}
        attendanceLogs={[]}
        onOpenBook={vi.fn()}
        onCancelReservation={vi.fn()}
        isPending={false}
        mounted={true}
      />
    );

    expect(container.textContent).toContain('No active borrows');
    expect(container.textContent).toContain('No active reservations');
    expect(container.textContent).toContain('No logs yet');
    const viewAll = container.querySelector('a[href="/attendance"]');
    expect(viewAll).not.toBeNull();
    // Quick links and the empty-borrows call to action (P2-DSH-004, P2-DSH-007).
    expect(container.querySelector('a[href="/history"]')).not.toBeNull();
    const catalogLinks = Array.from(container.querySelectorAll('a[href="/student-catalog"]')).map(a => a.textContent?.trim());
    expect(catalogLinks).toEqual(expect.arrayContaining(['Browse catalog', 'Catalog']));
  });

  it('AnnouncementBanner shows the newest unread announcement only and hides it after Dismiss (P6-POL-019)', async () => {
    const sb = makeSupabaseMock({
      notifications: [
        makeNotification({ id: 'plain', title: 'Plain system note', type: 'SYSTEM', metadata: {} }),
        makeNotification({ id: 'ann', title: 'Library closed Friday', type: 'SYSTEM', metadata: { announcement: true } }),
      ],
    });
    mockCreateClient.mockReturnValue(sb);
    const { container } = await renderClient(<AnnouncementBanner />);
    await act(async () => { await Promise.resolve(); });

    expect(container).toHaveTextContent('Library closed Friday');
    expect(container).not.toHaveTextContent('Plain system note');
    await clickElement(container.querySelector('button[aria-label="Dismiss announcement"]'));
    expect(container).not.toHaveTextContent('Library closed Friday');
  });

  it('AnnouncementBanner renders nothing when the announcement is already read', async () => {
    mockCreateClient.mockReturnValue(makeSupabaseMock({
      notifications: [makeNotification({ id: 'ann', is_read: true, metadata: { announcement: true } })],
    }));
    const { container } = await renderClient(<AnnouncementBanner />);
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toBe('');
  });

  it('ActivitySection marks a borrow due today with a "Due today" badge, distinct from active and overdue (P2-DSH-003)', async () => {
    const book = { id: 'b', title: 'T', author: 'A', cover_url: null };
    const make = (id: string, due: Date): BorrowingRecord => ({
      id, book_copy_id: 'c', user_id: 'u', status: 'ACTIVE', borrowed_at: new Date().toISOString(),
      due_date: due.toISOString(), returned_at: null, books: { ...book, id: `b-${id}`, title: `Book ${id}` }, profiles: null,
    });
    const laterToday = new Date(); laterToday.setHours(23, 59, 0, 0);
    const nextWeek = new Date(Date.now() + 7 * 864e5);
    const { container } = await renderClient(
      <ActivitySection
        activeBorrows={[make('today', laterToday), make('later', nextWeek)]}
        reservations={[]}
        attendanceLogs={[]}
        onOpenBook={vi.fn()}
        onCancelReservation={vi.fn()}
        isPending={false}
        mounted={true}
      />
    );
    const card = (title: string) => container.querySelector(`[aria-label="Open details for ${title}"]`)!;
    expect(card('Book today')).toHaveTextContent('Due today');
    expect(card('Book later')).toHaveTextContent('Active');
    expect(card('Book later')).not.toHaveTextContent('Due today');
  });

  it('ActivitySection renders active/overdue borrows, reservations, attendance durations, and handles interactions', async () => {
    const onOpenBook = vi.fn();
    const onCancelReservation = vi.fn();

    const borrows: BorrowingRecord[] = [
      {
        id: 'b-1',
        status: 'BORROWED',
        borrowed_at: '2026-11-01T08:00:00Z',
        due_date: '2099-12-31T00:00:00Z',
        returned_at: null,
        fine_amount: 0,
        fine_paid: false,
        books: {
          id: 'book-1',
          title: 'Designing Data-Intensive Applications',
          author: 'Martin Kleppmann',
          cover_url: 'https://example.com/bad.jpg',
        },
      } as unknown as BorrowingRecord,
      {
        id: 'b-2',
        status: 'OVERDUE',
        borrowed_at: '2026-10-01T08:00:00Z',
        due_date: '2020-01-01T00:00:00Z',
        returned_at: null,
        fine_amount: 50,
        fine_paid: false,
        books: {
          id: 'book-2',
          title: 'Refactoring',
          author: 'Martin Fowler',
          cover_url: null,
        },
      } as unknown as BorrowingRecord,
    ];

    const reservations: Reservation[] = [
      {
        id: 'res-1',
        status: 'READY',
        queue_position: 1,
        hold_expires_at: '2026-11-15T08:00:00Z',
        books: { id: 'book-3', title: 'Domain-Driven Design', cover_url: null },
      },
      {
        id: 'res-2',
        status: 'ACTIVE',
        queue_position: 3,
        hold_expires_at: null,
        books: { id: 'book-4', title: 'The Pragmatic Programmer', cover_url: null },
      },
    ];

    const logs = [
      {
        id: 'att-1',
        check_in_at: '2026-11-14T08:00:00Z',
        check_out_at: '2026-11-14T10:30:00Z',
      },
      {
        id: 'att-2',
        check_in_at: '2026-11-14T11:00:00Z',
        check_out_at: null,
      },
    ];

    const { container, rerender } = await renderClient(
      <ActivitySection
        activeBorrows={borrows}
        reservations={reservations}
        attendanceLogs={logs}
        onOpenBook={onOpenBook}
        onCancelReservation={onCancelReservation}
        isPending={false}
        mounted={false}
      />
    );

    // Unmounted placeholders
    expect(container.textContent).toContain('Due ...');
    expect(container.textContent).toContain('--:--');

    // Rerender mounted
    await rerender(
      <ActivitySection
        activeBorrows={borrows}
        reservations={reservations}
        attendanceLogs={logs}
        onOpenBook={onOpenBook}
        onCancelReservation={onCancelReservation}
        isPending={false}
        mounted={true}
      />
    );

    expect(container.textContent).toContain('Designing Data-Intensive Applications');
    expect(container.textContent).toContain('Active');
    expect(container.textContent).toContain('Overdue');
    expect(container.textContent).toContain('₱50.00');
    expect(container.textContent).toContain('Ready for Pickup');
    expect(container.textContent).toContain('Queue Position #3');
    expect(container.textContent).toContain('2h 30m');
    expect(container.textContent).toContain('Live');

    // Image error fallback
    const firstImg = container.querySelector('img');
    expect(firstImg?.getAttribute('src')).toBe('https://example.com/bad.jpg');
    await act(async () => {
      firstImg?.dispatchEvent(new Event('error'));
    });
    expect(firstImg?.getAttribute('src')).toBe('/images/default-book-cover.png');

    // Open borrow book
    const borrowBtn = container.querySelector(
      'button[aria-label="Open details for Designing Data-Intensive Applications"]'
    );
    await clickElement(borrowBtn);
    expect(onOpenBook).toHaveBeenCalledWith('book-1');

    // Open reservation book
    const resBookBtn = container.querySelector(
      'button[aria-label="Open details for Domain-Driven Design"]'
    );
    await clickElement(resBookBtn);
    expect(onOpenBook).toHaveBeenCalledWith('book-3');

    // Cancel reservation
    const cancelBtn = container.querySelector(
      'button[aria-label="Cancel reservation for Domain-Driven Design"]'
    );
    await clickElement(cancelBtn);
    expect(onCancelReservation).toHaveBeenCalledWith('res-1', 'Domain-Driven Design');

    // Pending state disables cancel button
    await rerender(
      <ActivitySection
        activeBorrows={borrows}
        reservations={reservations}
        attendanceLogs={logs}
        onOpenBook={onOpenBook}
        onCancelReservation={onCancelReservation}
        isPending={true}
        mounted={true}
      />
    );
    const disabledCancelBtn = container.querySelector(
      'button[aria-label="Cancel reservation for Domain-Driven Design"]'
    ) as HTMLButtonElement | null;
    expect(disabledCancelBtn?.disabled).toBe(true);
  });

  it('ActivitySection computes fine owed dynamically for overdue borrows and displays Fine owed for returned receivable borrows', async () => {
    const borrows: BorrowingRecord[] = [
      {
        id: 'b-overdue-live',
        book_copy_id: 'c1',
        user_id: 'u1',
        status: 'ACTIVE',
        borrowed_at: '2026-01-01T00:00:00Z',
        due_date: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        returned_at: null,
        books: { id: 'book-1', title: 'Overdue Active Borrow', author: 'Author', cover_url: null },
        profiles: null,
      },
      {
        id: 'b-returned-receivable',
        book_copy_id: 'c2',
        user_id: 'u1',
        status: 'RETURNED',
        borrowed_at: '2026-01-01T00:00:00Z',
        due_date: '2026-01-05T00:00:00Z',
        returned_at: '2026-01-08T00:00:00Z',
        fine_amount: 15,
        fine_settled_at: null,
        books: { id: 'book-2', title: 'Returned With Receivable', author: 'Author', cover_url: null },
        profiles: null,
      },
    ];

    const { container } = await renderClient(
      <ActivitySection
        activeBorrows={borrows}
        reservations={[]}
        attendanceLogs={[]}
        onOpenBook={vi.fn()}
        onCancelReservation={vi.fn()}
        isPending={false}
        mounted={true}
      />
    );

    expect(container.textContent).toContain('Overdue Active Borrow');
    expect(container.textContent).toContain('Overdue');
    expect(container.textContent).toContain('₱10.00');
    expect(container.textContent).toContain('Returned With Receivable');
    expect(container.textContent).toContain('Fine owed');
    expect(container.textContent).toContain('₱15.00');
  });

  it('SupportSection hides when empty and renders FAQ pairs when populated', async () => {
    const { container, rerender } = await renderClient(<SupportSection faqs={[]} />);
    expect(container.innerHTML).toBe('');

    await rerender(
      <SupportSection
        faqs={[
          { question: 'How many books can I borrow?', answer: 'Up to 3 books.' },
          { question: 'What is the borrow period?', answer: '7 days.' },
        ]}
      />
    );
    expect(container.textContent).toContain('Support & FAQs');
    expect(container.textContent).toContain('How many books can I borrow?');
    expect(container.textContent).toContain('Up to 3 books.');
    expect(container.textContent).toContain('7 days.');
  });

  it('LiveActivityTicker listens to realtime inserts, caps at 3 items, dismisses on click and auto-dismisses', async () => {
    vi.useFakeTimers();
    try {
      mockGetBookCopyTitle.mockResolvedValue('Clean Architecture');

      const { container } = await renderClient(withLive(<LiveActivityTicker />));
      const liveRegion = container.querySelector('[role="status"][aria-live="polite"]');
      expect(liveRegion).not.toBeNull();
      expect(liveRegion?.textContent).toBe('');

      // Updates are not new activity; a borrow without a copy id is ignored
      await deliverLive('books', 'UPDATE', [{ id: 'ev-upd', title: 'Edited' }]);
      await deliverLive('borrowing_records', 'INSERT', [{ id: 'ev-skip' }]);
      expect(mockGetBookCopyTitle).not.toHaveBeenCalled();
      expect(container.textContent).not.toContain('Edited');

      // Borrow insert + Return insert + 2 Book inserts -> max 3 items
      await deliverLive('borrowing_records', 'INSERT', [
        { id: 'ev-1', book_copy_id: 'copy-1', status: 'BORROWED' },
        { id: 'ev-2', book_copy_id: 'copy-2', status: 'RETURNED' },
      ]);
      await act(async () => { await Promise.resolve(); });
      await deliverLive('books', 'INSERT', [{ id: 'ev-3', title: 'Structure & Interpretation' }]);
      await deliverLive('books', 'INSERT', [{ id: 'ev-4', title: 'Compilers' }]);

      expect(container.textContent).toContain('Compilers');
      expect(container.textContent).toContain('Structure & Interpretation');
      expect(container.textContent).toContain('Return Confirmed');
      // 4th oldest ('ev-1' Borrow Processed) dropped by slice(0, 3)
      expect(container.textContent).not.toContain('Borrow Processed');

      // Manual dismiss removes one
      const closeBtn = container.querySelector('button[aria-label="Close notification for Compilers"]');
      await clickElement(closeBtn);
      expect(container.textContent).not.toContain('Compilers');

      // Auto-dismiss after 8s clears remaining
      await act(async () => {
        vi.advanceTimersByTime(8100);
      });
      expect(liveRegion?.textContent).toBe('');
    } finally {
      cleanupClients();
      vi.useRealTimers();
    }
  });

  it('DashboardClient renders staff dashboard for super_admin vs librarian, Action Center states, and BookDetailModal trigger', async () => {
    mockGetBookPublicDetails.mockResolvedValue({
      book: {
        id: 'book-99',
        title: 'Algorithms',
        author: 'Sedgewick',
        isbn: '9780321573513',
        status: 'AVAILABLE',
        total_copies: 2,
        available_copies: 2,
      },
      availability: {
        isAvailable: true,
        totalCopies: 2,
        availableCopies: 2,
        hasReservation: false,
        isReady: false,
        queuePosition: null,
        holdExpiresAt: null,
        nextAvailableDate: null,
      },
    });

    const stats = {
      activeBorrows: 12,
      pendingApprovals: 3,
      myActiveBorrows: 0,
      recentBooks: [
        {
          id: 'book-99',
          title: 'Algorithms',
          author: 'Sedgewick',
          cover_url: null,
          created_at: '2026-11-10T00:00:00Z',
        },
      ],
      attendanceToday: 42,
      totalBooks: 500,
      totalUsers: 120,
      overdueBorrows: 2,
      readyHolds: 1,
    };

    const { container, rerender } = await renderClient(
      <Suspense fallback={<div>Suspending</div>}>
        <DashboardClient
          user={makeUser()}
          role="super_admin"
          statsPromise={Promise.resolve(stats)}
          profilePromise={Promise.resolve({ data: makeProfile({ role: 'super_admin' }) })}
          cardPromise={Promise.resolve({ data: null })}
          faqPromise={Promise.resolve({ data: null })}
          reservationsPromise={Promise.resolve([])}
          inventoryBooksPromise={Promise.resolve({ data: [], count: 0 })}
          inventoryCategoriesPromise={Promise.resolve([] as Category[])}
          attendanceLogs={[]}
        />
      </Suspense>    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Action Center');
    expect(container.textContent).toContain('Card Applications');
    expect(container.textContent).toContain('Overdue Borrows');
    expect(container.textContent).toContain('Holds Ready');
    const taskLink = (label: string) => [...container.querySelectorAll('a')].find((link) => link.textContent?.includes(label));
    expect(taskLink('Card Applications')).toHaveAttribute('href', '/users?tab=review');
    expect(taskLink('Overdue Borrows')).toHaveAttribute('href', '/history?view=logs&status=OVERDUE');
    expect(taskLink('Holds Ready')).toHaveAttribute('href', '/circulation');
    expect(container.textContent).toContain('42');
    expect(container.textContent).toContain('500');
    expect(container.textContent).toContain('Inventory');
    expect(container.textContent).toContain('User Directory');
    expect(container.textContent).not.toContain('Settings & Policies');
    expect(container.textContent).toContain('My Library Card');
    expect(container.textContent).toContain('Algorithms');

    // Click recent book opens BookDetailModal
    const bookBtn = findButtonByText(container, 'Algorithms');
    await clickElement(bookBtn);
    expect(mockGetBookPublicDetails).toHaveBeenCalledWith('book-99');

    // Librarian with 0 actions shows All caught up
    await rerender(
      <Suspense fallback={<div>Suspending</div>}>
        <DashboardClient
          user={makeUser()}
          role="librarian"
          statsPromise={Promise.resolve({
            ...stats,
            pendingApprovals: 0,
            overdueBorrows: 0,
            readyHolds: 0,
            recentBooks: [],
          })}
          profilePromise={Promise.resolve({ data: makeProfile({ role: 'librarian' }) })}
          cardPromise={Promise.resolve({ data: null })}
          faqPromise={Promise.resolve({ data: null })}
          reservationsPromise={Promise.resolve([])}
          inventoryBooksPromise={Promise.resolve({ data: [], count: 0 })}
          inventoryCategoriesPromise={Promise.resolve([] as Category[])}
          attendanceLogs={[]}
        />
      </Suspense>
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('All caught up. No pending administrative actions.');
    expect(container.textContent).toContain('No recent additions');
    expect(container.textContent).toContain('My Library Card');
    expect(container.textContent).not.toContain('Settings & Policies');
  });

  it('DashboardClient renders student/assistant dashboard, parses FAQs, handles cancelReservation, and shows missing card fallback', async () => {
    mockCancelReservation.mockResolvedValueOnce({ success: true });
    const stats = {
      activeBorrows: 0,
      pendingApprovals: 0,
      myActiveBorrows: 1,
      recentBooks: [],
      activeBorrowsList: [],
      attendanceToday: 0,
      totalBooks: 0,
      totalUsers: 0,
      overdueBorrows: 0,
      readyHolds: 0,
    };

    const reservations: Reservation[] = [
      {
        id: 'res-9',
        status: 'READY',
        queue_position: 1,
        hold_expires_at: null,
        books: { id: 'book-9', title: 'SICP', cover_url: null },
      },
    ];

    const { container, rerender } = await renderClient(
      <Suspense fallback={<div>Suspending</div>}>
        <DashboardClient
          user={makeUser()}
          role="library_staff"
          statsPromise={Promise.resolve(stats)}
          profilePromise={Promise.resolve({
            data: makeProfile({
              role: 'library_staff',
              status: 'ACTIVE',
              permissions: {
                manage_circulation: true,
                manage_attendance: true,
                view_admin_dashboard: false,
              },
            }),
          })}
          cardPromise={Promise.resolve({
            data: {
              card_number: 'LUM-2026-001',
              status: 'ACTIVE',
              expires_at: '2027-06-01T00:00:00Z',
            },
          })}
          faqPromise={Promise.resolve({
            data: [
              {
                key: 'student_faq_list',
                value: JSON.stringify([
                  { question: 'Custom FAQ Q?', answer: 'Custom FAQ A.' },
                ]),
              },
            ],
          })}
          reservationsPromise={Promise.resolve(reservations)}
          inventoryBooksPromise={Promise.resolve({ data: [], count: 0 })}
          inventoryCategoriesPromise={Promise.resolve([] as Category[])}
          activeAttendance={{ id: 'att-live', check_in_at: '2026-11-14T08:00:00Z' }}
          attendanceLogs={[]}
        />
      </Suspense>
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Currently Timed In');
    expect(container.textContent).toContain('Assistant Desk Shortcuts');
    expect(container.textContent).toContain('Circulation Desk');
    expect(container.textContent).toContain('Attendance Logs');
    expect(container.textContent).toContain('Custom FAQ Q?');

    const cancelBtn = container.querySelector(
      'button[aria-label="Cancel reservation for SICP"]'
    );
    const dialogButton = (text: string) =>
      Array.from(document.body.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent?.trim() === text);

    // Cancel only asks first; a READY hold explains that the copy goes back to the shelf.
    await clickElement(cancelBtn);
    expect(mockCancelReservation).not.toHaveBeenCalled();
    expect(document.body).toHaveTextContent('Cancel Reservation?');
    expect(document.body).toHaveTextContent('is currently held for you');

    // Keep Reservation closes without cancelling.
    await clickElement(dialogButton('Keep Reservation'));
    expect(mockCancelReservation).not.toHaveBeenCalled();
    expect(document.body).not.toHaveTextContent('Cancel Reservation?');

    // Confirmed -> cancelled, dialog closes, page refreshes.
    await clickElement(cancelBtn);
    await clickElement(dialogButton('Yes, Cancel'));
    expect(mockCancelReservation).toHaveBeenCalledTimes(1);
    expect(mockCancelReservation).toHaveBeenCalledWith('res-9');
    expect(mockToastSuccess).toHaveBeenCalledWith('Reservation for "SICP" cancelled.');
    expect(mockRouterRefresh).toHaveBeenCalled();
    expect(document.body).not.toHaveTextContent('Cancel Reservation?');

    // A refused cancel ({ success: false }) is reported, not silently ignored, and the dialog stays open.
    mockToastSuccess.mockClear();
    mockCancelReservation.mockResolvedValueOnce({ success: false, error: 'Unauthorized' });
    await clickElement(cancelBtn);
    await clickElement(dialogButton('Yes, Cancel'));
    expect(mockToastError).toHaveBeenCalledWith('Unauthorized');
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(document.body).toHaveTextContent('Cancel Reservation?');

    // A thrown error is reported too.
    mockCancelReservation.mockRejectedValueOnce(new Error('Network down'));
    await clickElement(dialogButton('Yes, Cancel'));
    expect(mockToastError).toHaveBeenCalledWith('Network down');
    await clickElement(dialogButton('Keep Reservation'));

    // Missing profile -> "No Digital Card Available"
    await rerender(
      <Suspense fallback={<div>Suspending</div>}>
        <DashboardClient
          user={makeUser()}
          role="patron"
          statsPromise={Promise.resolve(stats)}
          profilePromise={Promise.resolve({ data: null })}
          cardPromise={Promise.resolve({ data: null })}
          faqPromise={Promise.resolve({ data: null })}
          reservationsPromise={Promise.resolve([])}
          inventoryBooksPromise={Promise.resolve({ data: [], count: 0 })}
          inventoryCategoriesPromise={Promise.resolve([] as Category[])}
          attendanceLogs={[]}
        />
      </Suspense>
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain('No Digital Card Available');
  });

  it('DashboardClient triggers debouncedRefresh on realtime events, falls back on malformed FAQ JSON & cover error, and opens ActivitySection book modal', async () => {
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetBookPublicDetails.mockResolvedValue({
      book: {
        id: 'book-res-1',
        title: 'Clean Code',
        author: 'Robert Martin',
        isbn: '9780132350884',
        cover_url: 'https://example.com/bad-cover.jpg',
        section: 'CS',
        location: 'Shelf 1',
        available_copies: 1,
        total_copies: 1,
        categories: { name: 'CS' },
        tags: [],
        dewey_decimal: '005.1',
      },
      availability: {
        nextAvailableDate: null,
        hasReservation: true,
        isReady: false,
        queuePosition: 1,
        holdExpiresAt: null,
        reservationId: 'res-1',
      },
    });

    const stats = {
      activeBorrows: 1,
      pendingApprovals: 0,
      myActiveBorrows: 1,
      recentBooks: [
        {
          id: 'book-recent-1',
          title: 'Broken Cover Book',
          author: 'Author X',
          cover_url: 'https://example.com/broken.jpg',
          created_at: '2026-11-10T00:00:00Z',
        },
      ],
      activeBorrowsList: [],
      attendanceToday: 1,
      totalBooks: 10,
      totalUsers: 5,
      overdueBorrows: 0,
      readyHolds: 0,
    };

    const reservations: Reservation[] = [
      {
        id: 'res-open',
        status: 'ACTIVE',
        queue_position: 2,
        hold_expires_at: null,
        books: { id: 'book-res-1', title: 'Clean Code', cover_url: null },
      },
    ];

    const { container, rerender } = await renderClient(withLive(
      <Suspense fallback={<div>Suspending</div>}>
        <DashboardClient
          user={makeUser()}
          role="patron"
          statsPromise={Promise.resolve(stats)}
          profilePromise={Promise.resolve({ data: makeProfile({ role: 'patron' }) })}
          cardPromise={Promise.resolve({ data: null })}
          faqPromise={Promise.resolve({
            data: [{ key: 'student_faq_list', value: '{not-valid-json' }],
          })}
          reservationsPromise={Promise.resolve(reservations)}
          inventoryBooksPromise={Promise.resolve({ data: [], count: 0 })}
          inventoryCategoriesPromise={Promise.resolve([] as Category[])}
          attendanceLogs={[]}
        />
      </Suspense>,
      { userId: 'user-1', isStaff: false },
    ));
    await act(async () => {
      await Promise.resolve();
    });

    // Malformed FAQ JSON falls back to DEFAULT_STUDENT_FAQS
    expect(consoleErrSpy).toHaveBeenCalled();
    expect(container.textContent).toContain('Support & FAQs');

    // Clicking book in ActivitySection opens BookDetailModal (lines 667-668)
    const openResBtn = container.querySelector('button[aria-label="Open details for Clean Code"]');
    await clickElement(openResBtn);
    expect(mockGetBookPublicDetails).toHaveBeenCalledWith('book-res-1');

    // Realtime callbacks trigger debouncedRefresh -> router.refresh()
    // A burst across tables is merged into one refresh
    mockRouterRefresh.mockClear();
    await deliverLive('borrowing_records', 'UPDATE', [{ id: 'br-1' }]);
    await deliverLive('reservations', 'UPDATE', [{ id: 'res-1' }]);
    await deliverLive('system_settings', 'UPDATE', [{ key: 'student_faq_list' }]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 800));
    });
    expect(mockRouterRefresh).toHaveBeenCalledTimes(1);

    // Staff recent book image error fallback
    await rerender(withLive(
      <Suspense fallback={<div>Suspending</div>}>
        <DashboardClient
          user={makeUser()}
          role="librarian"
          statsPromise={Promise.resolve(stats)}
          profilePromise={Promise.resolve({ data: makeProfile({ role: 'librarian' }) })}
          cardPromise={Promise.resolve({ data: null })}
          faqPromise={Promise.resolve({ data: null })}
          reservationsPromise={Promise.resolve([])}
          inventoryBooksPromise={Promise.resolve({ data: [], count: 0 })}
          inventoryCategoriesPromise={Promise.resolve([] as Category[])}
          attendanceLogs={[]}
        />
      </Suspense>,
      { userId: 'user-1', isStaff: true },
    ));
    await act(async () => {
      await Promise.resolve();
    });
    const recentImg = container.querySelector('img[src="https://example.com/broken.jpg"]') as HTMLImageElement;
    await act(async () => {
      recentImg.dispatchEvent(new Event('error'));
    });
    expect(recentImg.getAttribute('src')).toBe('/images/default-book-cover.png');
    consoleErrSpy.mockRestore();
  });

  it('DashboardContent returns null when unauthenticated and renders DashboardClient when authenticated', async () => {
    mockGetMe.mockResolvedValueOnce(null);
    const unauthEl = await DashboardContent({ searchParams: Promise.resolve({}) });
    expect(unauthEl).toBeNull();

    const sb = makeSupabaseMock();
    sb.from = vi.fn((table: string) => {
      const builder = {
        select: vi.fn(() => builder),
        eq: vi.fn(() => builder),
        in: vi.fn(() => builder),
        order: vi.fn(() => builder),
        limit: vi.fn(async () => ({
          data:
            table === 'attendance'
              ? [{ id: 'a1', check_in_at: '2026-11-14T08:00:00Z', check_out_at: null }]
              : [],
          error: null,
        })),
        maybeSingle: vi.fn(async () => ({
          data:
            table === 'library_cards'
              ? { card_number: 'CARD-1', status: 'ACTIVE', expires_at: '2027-01-01' }
              : null,
          error: null,
        })),
        then: (resolve: (val: unknown) => void) =>
          resolve({ data: [], error: null }),
      };
      return builder;
    }) as unknown as typeof sb.from;

    mockGetMe.mockResolvedValueOnce({
      user: makeUser(),
      role: 'patron',
      profile: makeProfile(),
      supabase: sb,
    });
    mockGetDashboardStats.mockResolvedValueOnce({
      activeBorrows: 0,
      pendingApprovals: 0,
      myActiveBorrows: 0,
      recentBooks: [],
      activeBorrowsList: [],
      attendanceToday: 0,
      totalBooks: 0,
      totalUsers: 0,
      overdueBorrows: 0,
      readyHolds: 0,
    });
    mockGetMyReservations.mockResolvedValueOnce([]);

    const authEl = await DashboardContent({ searchParams: Promise.resolve({}) });
    const { container } = await renderClient(
      <Suspense fallback={<div>Loading...</div>}>{authEl}</Suspense>
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(mockGetDashboardStats).toHaveBeenCalledWith({ role: 'patron' });
    expect(mockGetMyReservations).toHaveBeenCalled();
    expect(container.textContent).toContain('Currently Timed In');
  });
});

// ===========================================================================
// 2. Layout Components
// ===========================================================================
describe('Layout Components', () => {
  it('BreadcrumbNav formats dashboard, dynamic UUIDs, catalog redirect, and role-aware history/attendance titles', async () => {
    mockPathname = '/dashboard';
    const { container, rerender } = await renderClient(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="patron">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('Dashboard');

    // Empty root returns null
    mockPathname = '/';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="patron">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.innerHTML).toBe('');

    // Dynamic UUID under student-catalog
    mockPathname = '/student-catalog/123e4567-e89b-12d3-a456-426614174000';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="patron">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('Book Details');
    const backLink = container.querySelector('a');
    expect(backLink?.getAttribute('href')).toBe('/student-catalog');
    expect(backLink).toHaveAccessibleName('Back to Catalog');
    expect(backLink?.textContent).toContain('Catalog');

    // /catalog/add redirects back link to /inventory
    mockPathname = '/catalog/add';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="super_admin">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('Add Book');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/inventory');
    expect(container.querySelector('a')?.textContent).toContain('Inventory');

    // An unmapped "new" segment falls back to the generic label
    mockPathname = '/users/new';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="super_admin">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('New Entry');

    // /history?view=logs as librarian -> Borrowing Logs
    mockPathname = '/history';
    mockSearchParamsString = 'view=logs';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="librarian">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('Borrowing Logs');

    // /attendance?view=logs as library_staff -> Attendance Logs
    mockPathname = '/attendance';
    mockSearchParamsString = 'view=logs';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="library_staff">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('Attendance Logs');

    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="patron">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('My Attendance');

    // parentSegment === 'history' with view=logs as librarian -> back link Borrowing Logs
    mockPathname = '/history/entry-1';
    mockSearchParamsString = 'view=logs';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="librarian">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('Entry 1');
    expect(container.querySelector('a[href="/history"]')?.textContent).toContain('Borrowing Logs');

    // parentSegment === 'attendance' without view=logs as student -> back link My Attendance
    mockPathname = '/attendance/123e4567-e89b-12d3-a456-426614174000';
    mockSearchParamsString = '';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="patron">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('Details');
    expect(container.querySelector('a[href="/attendance"]')?.textContent).toContain('My Attendance');

    // Root UUID segment -> Details
    mockPathname = '/123e4567-e89b-12d3-a456-426614174000';
    await rerender(
      <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="patron">
        <BreadcrumbNav />
      </PreferencesProvider>
    );
    expect(container.querySelector('h1')?.textContent).toBe('Details');
    expect(container.querySelector('a')).toBeNull();
  });

  it('Logo renders system SVG with calculated size + 16 padding', async () => {
    const { container } = await renderClient(<Logo size={20} className="custom-logo" />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('/icon.svg');
    expect(img?.getAttribute('alt')).toBe('System Logo');
    expect(img?.getAttribute('width')).toBe('36');
    expect(img?.getAttribute('height')).toBe('36');
    expect(container.firstElementChild?.className).toContain('custom-logo');
  });

  it('MainHeader renders BreadcrumbNav and NotificationBell, and toggles collapsed brand visibility', async () => {
    const { container, rerender } = await renderClient(
      <SidebarProvider open={true}>
        <MainHeader />
      </SidebarProvider>
    );

    expect(container.textContent).toContain('Dashboard');
    expect(container.querySelector('header')).toHaveClass('md:border-border/50');
    expect(container.querySelector('header button[data-sidebar="trigger"]')).toHaveAccessibleName('Toggle Sidebar');
    expect(
      container.querySelector('button[aria-label="Notifications"]')
    ).not.toBeNull();
    const brandWrapper = container.querySelector('a[href="/dashboard"]')?.parentElement;
    expect(brandWrapper?.className).toContain('opacity-0');

    // Collapsed state reveals brand
    await rerender(
      <SidebarProvider open={false}>
        <MainHeader />
      </SidebarProvider>
    );
    const brandWrapperCollapsed = container.querySelector(
      'a[href="/dashboard"]'
    )?.parentElement;
    expect(brandWrapperCollapsed?.className).toContain('opacity-100');
  });

  it('NavigationGuard intercepts internal anchor clicks and beforeunload only when isDirty is true', async () => {
    const confirmSpy = vi.fn().mockReturnValue(false);
    vi.stubGlobal('confirm', confirmSpy);

    const { container, rerender } = await renderClient(
      <div>
        <NavigationGuard isDirty={false} message="Leave unsaved?" />
        <a href="/inside">Go Inside</a>
        <a href="#section">Jump Section</a>
        <a href="/outside" target="_blank">
          New Tab
        </a>
      </div>
    );

    const invLink = container.querySelector('a[href="/inside"]') as HTMLAnchorElement;
    const hashLink = container.querySelector('a[href="#section"]') as HTMLAnchorElement;
    const blankLink = container.querySelector('a[target="_blank"]') as HTMLAnchorElement;

    const cleanClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    // Prevent jsdom navigation on bubble without affecting capture check
    invLink.addEventListener('click', (e) => e.preventDefault());
    await act(async () => {
      invLink.dispatchEvent(cleanClick);
    });
    expect(confirmSpy).not.toHaveBeenCalled();

    await rerender(
      <div>
        <NavigationGuard isDirty={true} message="Leave unsaved?" />
        <a href="/inside">Go Inside</a>
        <a href="#section">Jump Section</a>
        <a href="/outside" target="_blank">
          New Tab
        </a>
      </div>
    );

    // Hash and _blank links are not intercepted
    await act(async () => {
      hashLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      blankLink.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );
    });
    expect(confirmSpy).not.toHaveBeenCalled();

    // Internal link prompts confirm and cancels + stops propagation when false
    const dirtyBlockedClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      invLink.dispatchEvent(dirtyBlockedClick);
    });
    expect(confirmSpy).toHaveBeenCalledWith('Leave unsaved?');
    expect(dirtyBlockedClick.defaultPrevented).toBe(true);

    // When confirm returns true, NavigationGuard allows the event through
    confirmSpy.mockReturnValueOnce(true);
    let reachedTarget = false;
    invLink.addEventListener('click', (e) => {
      reachedTarget = true;
      e.preventDefault();
    });
    await act(async () => {
      invLink.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(reachedTarget).toBe(true);

    // beforeunload triggers preventDefault when dirty
    const unloadEvent = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBe(true);
  });

  it('ProtectedNav filters nav items by role/permissions and handles logout confirmation', async () => {
    mockPathname = '/student-catalog';
    const { container, rerender } = await renderClient(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="patron"
        initialProfile={makeProfile({ role: 'patron' })}
      >
        <SidebarProvider>
          <ProtectedNav user={makeUser()} />
        </SidebarProvider>
      </PreferencesProvider>
    );

    expect(container.textContent).toContain('Dashboard');
    expect(container.textContent).toContain('Catalog');
    expect(container.textContent).toContain('My Borrowing');
    expect(container.textContent).toContain('My Attendance');
    expect(container.textContent).not.toContain('Audit Logs');
    expect(container.textContent).not.toContain('Inventory');
    expect(container.querySelector('a[href="/analytics"]')).toBeNull();

    const catalogLink = container.querySelector('a[href="/student-catalog"]');
    expect(catalogLink?.getAttribute('aria-current')).toBe('page');

    // Super admin view
    mockPathname = '/audit';
    await rerender(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="super_admin"
        initialProfile={makeProfile({
          role: 'super_admin',
          permissions: {
            manage_circulation: true,
            manage_attendance: true,
            view_admin_dashboard: true,
          },
        })}
      >
        <SidebarProvider>
          <ProtectedNav user={makeUser()} />
        </SidebarProvider>
      </PreferencesProvider>
    );

    expect(container.textContent).toContain('Audit Logs');
    expect(container.textContent).toContain('Borrowing Logs');
    expect(container.textContent).toContain('Catalog');

    // Librarian sees Catalog and Audit Logs
    await rerender(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="librarian"
        initialProfile={makeProfile({
          role: 'librarian',
          permissions: {
            manage_circulation: true,
            manage_attendance: true,
            view_admin_dashboard: true,
            manage_inventory: true,
          },
        })}
      >
        <SidebarProvider>
          <ProtectedNav user={makeUser()} />
        </SidebarProvider>
      </PreferencesProvider>
    );
    expect(container.textContent).toContain('Catalog');
    expect(container.textContent).toContain('Audit Logs');

    // Student assistant without manage_inventory does NOT see Inventory; with manage_inventory === true DOES see Inventory
    await rerender(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="library_staff"
        initialProfile={makeProfile({
          role: 'library_staff',
          status: 'ACTIVE',
          permissions: {
            manage_circulation: true,
            manage_attendance: true,
            view_admin_dashboard: true,
            manage_inventory: false,
          },
        })}
      >
        <SidebarProvider>
          <ProtectedNav user={makeUser()} />
        </SidebarProvider>
      </PreferencesProvider>
    );
    expect(container.textContent).not.toContain('Inventory');
    expect(container.textContent).toContain('Catalog');
    expect(container.querySelector('a[href="/analytics"]')).toBeNull();
    expect(container.querySelector('a[href="/attendance?view=logs"]')).toBeInTheDocument();
    expect(container.querySelector('a[href="/history?view=logs"]')).toBeInTheDocument();

    await rerender(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="library_staff"
        initialProfile={makeProfile({
          role: 'library_staff',
          status: 'ACTIVE',
          permissions: {
            manage_inventory: true,
          },
        })}
      >
        <SidebarProvider>
          <ProtectedNav user={makeUser()} />
        </SidebarProvider>
      </PreferencesProvider>
    );
    expect(container.textContent).toContain('Inventory');
    expect(container.textContent).toContain('Catalog');
    expect(container.querySelector('a[href="/analytics"]')).toBeNull();

    // Suspended library_staff with manage_inventory=true does NOT see Inventory
    await rerender(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="library_staff"
        initialProfile={makeProfile({
          role: 'library_staff',
          status: 'SUSPENDED',
          permissions: {
            manage_inventory: true,
          },
        })}
      >
        <SidebarProvider>
          <ProtectedNav user={makeUser()} />
        </SidebarProvider>
      </PreferencesProvider>
    );
    expect(container.textContent).not.toContain('Inventory');

    // Open account dropdown and trigger Log out dialog
    const accountTrigger = findButtonByText(container, 'Ada Lovelace');
    expect(accountTrigger).toBeDefined();
    await openRadixPopup(accountTrigger!);

    const logoutMenuItem = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(
      (el) => el.textContent?.includes('Log out')
    ) as HTMLElement | undefined;
    expect(logoutMenuItem).toBeDefined();
    await clickElement(logoutMenuItem);

    expect(document.body.textContent).toContain('Log out?');
    const cancelDialogBtn = findButtonByText(document.body, 'Cancel');
    await clickElement(cancelDialogBtn);
  });

  it('ProtectedNav uses default prefetching and shows pending feedback on the requested link', async () => {
    const nav = () => (
      <PreferencesProvider
        initialPreferences={{}}
        initialRole="patron"
        initialProfile={makeProfile({ role: 'patron', status: 'ACTIVE' })}
      >
        <SidebarProvider>
          <ProtectedNav user={makeUser()} />
        </SidebarProvider>
      </PreferencesProvider>
    );
    const { container, rerender } = await renderClient(nav());
    const catalog = container.querySelector('nav a[href="/student-catalog"]')!;
    const history = container.querySelector('nav a[href="/history"]')!;
    expect(catalog.getAttribute('data-prefetch')).toBe('auto');
    expect(container.querySelector('nav [role="status"]')?.textContent ?? '').toBe('');
    expect(container.querySelector('nav a[href="/inventory"]')).toBeNull();

    const updatePendingLink = async (href?: string) => {
      mockPendingHref = href;
      await rerender(nav());
    };

    try {
      await updatePendingLink('/student-catalog');
      expect(catalog.querySelector('[role="status"]')).toHaveTextContent('Loading page');
      expect(history.querySelector('[role="status"]')).toBeEmptyDOMElement();

      await updatePendingLink('/history');
      expect(catalog.querySelector('[role="status"]')).toBeEmptyDOMElement();
      expect(history.querySelector('[role="status"]')).toHaveTextContent('Loading page');

      await updatePendingLink();
      expect(history.querySelector('[role="status"]')).toBeEmptyDOMElement();
    } finally {
      mockPendingHref = undefined;
    }
  });

  it('ProtectedNav supports library_staff split history/attendance links, mobile close, and logout confirmation', async () => {
    const sb = makeSupabaseMock();
    mockCreateClient.mockReturnValue(sb);

    mockPathname = '/history';
    mockSearchParamsString = 'view=logs';
    const { container, rerender } = await renderClient(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="library_staff"
        initialProfile={makeProfile({
          role: 'library_staff',
          status: 'ACTIVE',
          permissions: {
            manage_circulation: true,
            manage_attendance: true,
            view_admin_dashboard: true,
          },
        })}
      >
        <SidebarProvider>
          <ProtectedNav
            user={makeUser({
              email: 'helper@alabang.sti.edu.ph',
              user_metadata: {},
            })}
          />
        </SidebarProvider>
      </PreferencesProvider>
    );

    expect(container.textContent).toContain('My Borrowing');
    expect(container.textContent).toContain('Borrowing Logs');
    expect(container.textContent).toContain('My Attendance');
    expect(container.textContent).toContain('Attendance Logs');
    const logsLink = container.querySelector('a[href="/history?view=logs"]') as HTMLAnchorElement;
    expect(logsLink.getAttribute('aria-current')).toBe('page');

    // Let Next prefetch the loading boundary without starting another full fetch on hover.
    const logoLink = container.querySelector('a[href="/dashboard"]') as HTMLAnchorElement;
    await act(async () => {
      logoLink.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      logsLink.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(logoLink.dataset.prefetch).toBe('auto');
    expect(logsLink.dataset.prefetch).toBe('auto');
    expect(mockRouterPrefetch).not.toHaveBeenCalled();

    // Account links use the same default strategy.
    const accountTrigger = findButtonByText(container, 'Ada Lovelace');
    await openRadixPopup(accountTrigger!);
    const profileLink = document.body.querySelector('a[href="/profile"]') as HTMLAnchorElement;
    await act(async () => {
      profileLink.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(profileLink.dataset.prefetch).toBe('auto');
    expect(mockRouterPrefetch).not.toHaveBeenCalled();

    const logoutMenuItem = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(
      (el) => el.textContent?.includes('Log out')
    ) as HTMLElement;
    await clickElement(logoutMenuItem);

    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: { href: '/history' },
    });

    const confirmLogout = Array.from(document.body.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Log out'
    );
    await clickElement(confirmLogout);
    expect(sb.auth.signOut).toHaveBeenCalled();
    expect(document.body.textContent).toContain('Logging out...');

    await act(async () => {
      await new Promise((r) => setTimeout(r, 550));
    });
    expect((window.location as unknown as { href: string }).href).toBe('/');
    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: originalLocation,
    });

    // Inactive library_staff with null profile falls back to email prefix + single history/attendance links
    mockPathname = '/attendance';
    mockSearchParamsString = '';
    await rerender(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="library_staff"
        initialProfile={null}
      >
        <SidebarProvider>
          <ProtectedNav
            user={makeUser({
              email: 'fallback@alabang.sti.edu.ph',
              user_metadata: {},
            })}
          />
        </SidebarProvider>
      </PreferencesProvider>
    );
    expect(container.textContent).toContain('fallback');
    expect(container.textContent).not.toContain('Borrowing Logs');
    expect(container.textContent).not.toContain('Attendance Logs');
  });

  it('UserNav displays user info, role badge, opens profile/logout menu, and calls signOut on confirm', async () => {
    const sb = makeSupabaseMock();
    mockCreateClient.mockReturnValue(sb);

    const { container } = await renderClient(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="librarian"
        initialProfile={makeProfile({ full_name: 'Grace Hopper', role: 'librarian' })}
      >
        <UserNav
          user={{ email: 'grace@alabang.sti.edu.ph' }}
          profile={null}
          role={null}
        />
      </PreferencesProvider>
    );

    const trigger = container.querySelector(
      'button[aria-label="GH — account menu for Grace Hopper"]'
    ) as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    await openRadixPopup(trigger);

    expect(document.body.textContent).toContain('Grace Hopper');
    expect(document.body.textContent).toContain('librarian');
    expect(document.body.textContent).toContain('grace@alabang.sti.edu.ph');
    const profileLink = document.body.querySelector('a[href="/profile"]');
    const securityLink = document.body.querySelector('a[href="/security"]');
    expect(profileLink).toHaveAttribute('data-prefetch', 'auto');
    expect(securityLink).toBeNull();

    const logoutItem = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(
      (el) => el.textContent?.includes('Log out')
    ) as HTMLElement | undefined;
    await clickElement(logoutItem);

    expect(document.body.textContent).toContain('You will be signed out of your current session.');
    const confirmLogoutBtn = Array.from(document.body.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Log out'
    );
    await clickElement(confirmLogoutBtn);
    expect(sb.auth.signOut).toHaveBeenCalled();
  });
});

// ===========================================================================
// 3. Notifications Components
// ===========================================================================
describe('Notification Components', () => {
  it('NotificationList renders error/retry, loading, empty, and populated states', async () => {
    const onRetry = vi.fn();
    const onMarkRead = vi.fn();
    const onOpen = vi.fn();

    // Error state
    const { container, rerender } = await renderClient(
      <NotificationList
        notifications={[]}
        loading={false}
        onMarkRead={onMarkRead}
        error="Failed to load"
        onRetry={onRetry}
      />
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Failed to load');
    await clickElement(findButtonByText(container, 'Retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);

    // Loading state
    await rerender(
      <NotificationList
        notifications={[]}
        loading={true}
        onMarkRead={onMarkRead}
      />
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Loading...');

    // Empty state
    await rerender(
      <NotificationList
        notifications={[]}
        loading={false}
        onMarkRead={onMarkRead}
        emptyMessage="Inbox zero"
      />
    );
    expect(container.textContent).toContain('Inbox zero');

    // Populated state
    const notif = makeNotification({ id: 'n-1', title: 'Overdue Notice', is_read: false });
    await rerender(
      <NotificationList
        notifications={[notif]}
        loading={false}
        onMarkRead={onMarkRead}
        onOpen={onOpen}
        variant="compact"
      />
    );
    const markBtn = container.querySelector('button[title="Mark as read"]');
    await clickElement(markBtn);
    expect(onMarkRead).toHaveBeenCalledWith('n-1');

    const openBtn = findButtonByText(container, 'Overdue Notice');
    await clickElement(openBtn);
    expect(onOpen).toHaveBeenCalledWith(notif);
  });

  it('NotificationDetailsDialog displays details, type link, and closes on Close button', async () => {
    const onClose = vi.fn();
    const notif = makeNotification({
      id: 'n-2',
      title: 'Reservation Ready',
      content: 'Pick up your reserved book at Counter 1.',
      type: 'RESERVATION',
    });

    const { rerender } = await renderClient(
      <NotificationDetailsDialog notification={null} onClose={onClose} />
    );
    expect(document.body.textContent).not.toContain('Reservation Ready');

    await rerender(
      <NotificationDetailsDialog notification={notif} onClose={onClose} />
    );
    expect(document.body.textContent).toContain('Reservation Ready');
    expect(document.body.textContent).toContain('Pick up your reserved book at Counter 1.');
    expect(document.body.textContent).toContain('RESERVATION');
    const openLink = document.body.querySelector('a[href="/student-catalog"]');
    expect(openLink).not.toBeNull();

    // SYSTEM notification has no Open link
    await rerender(
      <NotificationDetailsDialog
        notification={makeNotification({ type: 'SYSTEM', title: 'Maintenance' })}
        onClose={onClose}
      />
    );
    expect(document.body.querySelector('a[href="/student-catalog"]')).toBeNull();

    await clickElement(findButtonByText(document.body, 'Close'));
    expect(onClose).toHaveBeenCalled();
  });

  it('NotificationBell shows badge (including 9+ cap), opens modal, opens details dialog, marks all read, and retries errors', async () => {
    const notifs = [
      makeNotification({ id: 'n-1', title: 'Hold Ready', type: 'RESERVATION', is_read: false }),
      makeNotification({ id: 'n-2', title: 'System Update', type: 'SYSTEM', is_read: true }),
    ];
    const sb = makeSupabaseMock({ notifications: notifs, unreadCount: 12 });
    mockCreateClient.mockReturnValue(sb);

    const { container } = await renderClient(<NotificationBell />);
    await act(async () => {
      await Promise.resolve();
    });

    const bellBtn = container.querySelector(
      'button[aria-label="Notifications, 12 unread"]'
    );
    expect(bellBtn).not.toBeNull();
    expect(bellBtn?.textContent).toContain('9+');

    await clickElement(bellBtn);
    expect(document.body.textContent).toContain('12 new events');
    expect(document.body.textContent).toContain('Hold Ready');

    // Clicking unread item opens details dialog & marks read
    await clickElement(findButtonByText(document.body, 'Hold Ready'));
    expect(document.body.textContent).toContain('Open');
    // The list closes so Escape reaches the details dialog, not the list (P2-NTF-009).
    expect(document.body.textContent).not.toContain('Expand Activity Log');

    // Close details dialog
    const closeDetailsBtns = Array.from(document.body.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Close'
    );
    await clickElement(closeDetailsBtns[closeDetailsBtns.length - 1]);

    // Reopen the list, then mark all read
    await clickElement(bellBtn);
    const markAllBtn = findButtonByText(document.body, 'Mark all read');
    await clickElement(markAllBtn);
    expect(sb.from).toHaveBeenCalledWith('notifications');

    // Expand Activity Log link closes dialog
    const expandLink = document.body.querySelector('a[href="/notifications"]');
    expect(expandLink).not.toBeNull();
    expandLink?.addEventListener('click', (e) => e.preventDefault());
    await clickElement(expandLink);
  });

  it('NotificationBell displays error state, retries fetch on Retry click, and refreshes on focus/visibilitychange', async () => {
    const errSb = makeSupabaseMock({ notifError: { message: 'DB unavailable' } });
    mockCreateClient.mockReturnValue(errSb);

    const { container, unmount } = await renderClient(<NotificationBell />);
    await act(async () => {
      await Promise.resolve();
    });

    await clickElement(container.querySelector('button[aria-label="Notifications"]'));
    expect(document.body.textContent).toContain("Notifications couldn't be loaded.");

    // Switch mock to succeed and click Retry
    const okSb = makeSupabaseMock({
      notifications: [makeNotification({ id: 'n-ok', title: 'Restored Alert' })],
      unreadCount: 1,
    });
    // Reuse same supabase instance behavior via from mock on errSb
    errSb.from = okSb.from;
    await clickElement(findButtonByText(document.body, 'Retry'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain('Restored Alert');

    // Window focus refreshes notifications when document is visible
    const callsBeforeFocus = (errSb.from as ReturnType<typeof vi.fn>).mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await Promise.resolve();
    });
    expect((errSb.from as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(
      callsBeforeFocus
    );

    // Cleanup removes event listeners on unmount
    unmount();
    const callsAfterUnmount = (errSb.from as ReturnType<typeof vi.fn>).mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    expect((errSb.from as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsAfterUnmount);
  });
});

// ===========================================================================
// 4. Provider Components
// ===========================================================================
describe('Provider Components', () => {
  it('AnimationProvider enables framer-motion m.div rendering under strict LazyMotion', async () => {
    const { container } = await renderClient(
      <AnimationProvider>
        <m.div data-testid="animated-box" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          Motion Ready
        </m.div>
      </AnimationProvider>
    );
    expect(container.querySelector('[data-testid="animated-box"]')?.textContent).toBe(
      'Motion Ready'
    );
  });

  it('BatchTaskProvider throws outside provider and manages queued ISBN import polling, logs, and dismiss', async () => {
    function BadConsumer() {
      useBatchTask();
      return null;
    }
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(renderClient(<BadConsumer />)).rejects.toThrow(
      'useBatchTask must be used within a BatchTaskProvider'
    );
    consoleErrSpy.mockRestore();

    function BatchTester() {
      const { isISBNProcessing, isbnLogs, startISBNLookup } = useBatchTask();
      return (
        <div>
          <span data-testid="processing">{String(isISBNProcessing)}</span>
          <span data-testid="log-count">{isbnLogs.length}</span>
          <button
            type="button"
            onClick={() => startISBNLookup([])}
          >
            Start Empty
          </button>
          <button
            type="button"
            onClick={() => startISBNLookup(['111', '222', '333'])}
          >
            Start Batch
          </button>
        </div>
      );
    }

    // Non-staff role does not fetch import jobs or start lookups
    const nonStaffRender = await renderClient(
      <PreferencesProvider
        initialPreferences={{ theme: 'light' }}
        initialRole="patron"
        initialProfile={makeProfile({ role: 'patron' })}
      >
        <BatchTaskProvider>
          <BatchTester />
        </BatchTaskProvider>
      </PreferencesProvider>
    );
    await clickElement(findButtonByText(nonStaffRender.container, 'Start Batch'));
    expect(fetchSpy).not.toHaveBeenCalledWith('/api/catalog/import-jobs', expect.anything());
    cleanupClients();

    // Staff role manages queued import jobs + 3s interval polling
    let phase: 'empty' | 'active' | 'done' = 'empty';
    const activeJob = {
      id: 'job-1',
      label: 'Batch ISBN import',
      created_at: '2026-11-14T00:00:00Z',
      items: [
        {
          id: 'it-1',
          isbn: '111',
          book_id: null,
          status: 'processing',
          metadata_status: 'pending',
          cover_status: 'pending',
          title: null,
          attempts: 1,
          error: null,
          next_attempt_at: null,
        },
        {
          id: 'it-2',
          isbn: '222',
          book_id: null,
          status: 'queued',
          metadata_status: 'pending',
          cover_status: 'pending',
          title: null,
          attempts: 0,
          error: null,
          next_attempt_at: null,
        },
      ],
    };
    const finishedJob = {
      id: 'job-1',
      label: 'Batch ISBN import',
      created_at: '2026-11-14T00:00:00Z',
      items: [
        {
          id: 'it-1',
          isbn: '111',
          book_id: 'book-1',
          status: 'complete',
          metadata_status: 'complete',
          cover_status: 'complete',
          title: 'Dune',
          attempts: 1,
          error: null,
          next_attempt_at: null,
        },
        {
          id: 'it-2',
          isbn: '222',
          book_id: 'book-2',
          status: 'review',
          metadata_status: 'missing',
          cover_status: 'complete',
          title: 'Foundation',
          attempts: 1,
          error: null,
          next_attempt_at: null,
        },
        {
          id: 'it-3',
          isbn: '333',
          book_id: null,
          status: 'failed',
          metadata_status: 'missing',
          cover_status: 'missing',
          title: null,
          attempts: 3,
          error: 'Not found',
          next_attempt_at: null,
        },
      ],
    };

    fetchSpy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/catalog/import-jobs' && init?.method === 'POST') {
        phase = 'active';
        return { ok: true, json: async () => ({ jobId: 'job-1' }) };
      }
      if (url === '/api/catalog/import-jobs/process') {
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url === '/api/catalog/import-jobs') {
        return {
          ok: true,
          json: async () => ({
            jobs: phase === 'empty' ? [] : phase === 'active' ? [activeJob] : [finishedJob],
          }),
        };
      }
      return { ok: true, json: async () => ({ preferences: { theme: 'light' } }) };
    });

    vi.useFakeTimers();
    try {
      const { container } = await renderClient(
        <PreferencesProvider
          initialPreferences={{ theme: 'light' }}
          initialRole="librarian"
          initialProfile={makeProfile({ role: 'librarian', status: 'ACTIVE' })}
        >
          <BatchTaskProvider>
            <BatchTester />
          </BatchTaskProvider>
        </PreferencesProvider>
      );

      // Empty ISBN list shows validation error
      await clickElement(findButtonByText(container, 'Start Empty'));
      expect(mockToastError).toHaveBeenCalledWith('Enter between 1 and 500 ISBN entries per import.');

      // Submit batch job
      await clickElement(findButtonByText(container, 'Start Batch'));
      expect(mockToastInfo).toHaveBeenCalledWith(
        'Import saved to the queue. You can close this tab while it runs.'
      );
      expect(container.querySelector('[data-testid="processing"]')?.textContent).toBe('true');
      expect(container.textContent).toContain('Catalog import in progress');
      expect(container.textContent).toContain('0 of 2 finished');

      // Advance 3s interval poll -> job completes with attention warning
      phase = 'done';
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(container.querySelector('[data-testid="processing"]')?.textContent).toBe('false');
      expect(container.querySelector('[data-testid="log-count"]')?.textContent).toBe('3');
      expect(container.textContent).toContain('Catalog import needs attention');
      expect(container.textContent).toContain('2 saved · 1 with default cover or missing details · 1 failed');
      expect(mockToastWarning).toHaveBeenCalledWith(
        'Catalog import finished: 2 saved, 1 could not be saved. Retry the failed item.'
      );
      expect(mockRouterRefresh).toHaveBeenCalled();

      // Expand details drawer
      await clickElement(container.querySelector('button[aria-label="Expand import details"]'));
      expect(container.textContent).toContain('111 — Dune: saved.');
      expect(container.textContent).toContain('222 — Foundation: saved. Some details were not found online; add them on the book page if needed.');
      expect(container.textContent).toContain('333: failed. Not found');
      expect(findButtonByText(container, 'Retry failed items')).toBeDefined();

      // Dismiss completed import banner
      await clickElement(container.querySelector('button[aria-label="Dismiss completed import"]'));
      expect(container.textContent).not.toContain('Catalog import needs attention');
    } finally {
      cleanupClients();
      vi.useRealTimers();
    }
  });

  it('PreferencesProvider loads from Promise/fetch, updates preferences optimistically, computes currentMode, and handles realtime profile updates', async () => {
    function PrefConsumer() {
      const { preferences, loading, role, currentMode, updatePreferences } =
        usePreferences();
      return (
        <div>
          <span data-testid="outside-mode">{currentMode}</span>
          <span data-testid="pref-loading">{String(loading)}</span>
          <span data-testid="pref-role">{String(role)}</span>
          <span data-testid="pref-theme">{String(preferences.theme ?? 'none')}</span>
          <button
            type="button"
            onClick={() => updatePreferences({ theme: 'dark' })}
          >
            Set Dark
          </button>
        </div>
      );
    }

    // Outside provider uses fallbackContext
    const { container, rerender } = await renderClient(<PrefConsumer />);
    expect(container.querySelector('[data-testid="outside-mode"]')?.textContent).toBe('student');

    // Promise hydration + realtime update + updatePreferences
    const sb = makeSupabaseMock();
    mockCreateClient.mockReturnValue(sb);

    const prefPromise = Promise.resolve({ theme: 'sepia' });
    await rerender(withLive(
      <PreferencesProvider
        initialPreferences={prefPromise}
        initialRole="library_staff"
        initialProfile={makeProfile({
          role: 'library_staff',
          status: 'SUSPENDED',
          permissions: {
            manage_circulation: true,
            manage_attendance: false,
            view_admin_dashboard: false,
          },
        })}
        user={makeUser()}
      >
        <PrefConsumer />
      </PreferencesProvider>,
      { userId: 'user-1', isStaff: false },
    ));
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="pref-theme"]')?.textContent).toBe('sepia');
    // Deactivated SA falls back to student mode
    expect(container.querySelector('[data-testid="outside-mode"]')?.textContent).toBe('student');

    // Realtime profile UPDATE promotes to ACTIVE librarian -> staff mode
    // The staff topic's slim row (no role) is ignored; the user's own full row applies
    await deliverLive('profiles', 'UPDATE', [{ id: 'user-1', status: 'ACTIVE' }]);
    expect(container.querySelector('[data-testid="pref-role"]')?.textContent).toBe('library_staff');
    await deliverLive('profiles', 'UPDATE', [{ ...makeProfile({ id: 'someone-else', role: 'super_admin', status: 'ACTIVE' }) }]);
    expect(container.querySelector('[data-testid="pref-role"]')?.textContent).toBe('library_staff');
    await deliverLive('profiles', 'UPDATE', [{ ...makeProfile({ role: 'librarian', status: 'ACTIVE' }) }]);
    expect(container.querySelector('[data-testid="pref-role"]')?.textContent).toBe('librarian');
    expect(container.querySelector('[data-testid="outside-mode"]')?.textContent).toBe('staff');

    // PATCH updatePreferences succeeds
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ preferences: { theme: 'dark' } }),
    });
    await clickElement(findButtonByText(container, 'Set Dark'));
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/ui-preferences',
      expect.objectContaining({ method: 'PATCH' })
    );
    expect(container.querySelector('[data-testid="pref-theme"]')?.textContent).toBe('dark');

    // PATCH failure triggers fallback refreshPreferences fetch
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchSpy
      .mockResolvedValueOnce({ ok: false, json: async () => ({}) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ preferences: { theme: 'light' } }),
      });
    await clickElement(findButtonByText(container, 'Set Dark'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('[data-testid="pref-theme"]')?.textContent).toBe('light');
    consoleErr.mockRestore();
  });
});

// ===========================================================================
// 5. Landing, Hero, and EnvVarWarning Components
// ===========================================================================
describe('Landing, Hero & EnvVarWarning Components', () => {
  it('BookArt renders decorative SVG paths and ribbon', async () => {
    const { container } = await renderClient(<BookArt />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.querySelectorAll('path').length).toBeGreaterThan(5);
  });

  it('Hero renders signed-in dashboard link or Microsoft sign-in action without demo access', async () => {
    const { container, rerender } = await renderClient(
      <Hero user={makeUser()} role="librarian" />
    );

    expect(container.querySelector('a[href="/dashboard"]')?.textContent).toContain(
      'Go to Dashboard'
    );
    expect(container.textContent).toContain(
      'Signed in as Ada Lovelace with the Librarian role.'
    );

    // Unauthenticated: OAuth error resets loading state and no Quick Demo Access is shown
    const sb = makeSupabaseMock({ oauthError: { message: 'Azure error' } });
    mockCreateClient.mockReturnValue(sb);

    await rerender(<Hero user={null} role={null} />);
    expect(container.textContent).not.toContain('Quick Demo Access');
    await clickElement(findButtonByText(container, 'Sign in with Microsoft'));
    expect(sb.auth.signInWithOAuth).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'azure' })
    );
    expect(mockToastError).toHaveBeenCalledWith('Microsoft sign-in failed');

    // OAuth success initiates redirect
    const sbOk = makeSupabaseMock();
    mockCreateClient.mockReturnValue(sbOk);
    await rerender(<Hero user={null} role={null} />);
    await clickElement(findButtonByText(container, 'Sign in with Microsoft'));
    expect(sbOk.auth.signInWithOAuth).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'azure' })
    );
  });

  it('EnvVarWarning renders warning badge and disabled Sign in / Sign up buttons', async () => {
    const { container } = await renderClient(<EnvVarWarning />);
    expect(container.textContent).toContain('Supabase environment variables required');
    const signInBtn = findButtonByText(container, 'Sign in');
    const signUpBtn = findButtonByText(container, 'Sign up');
    expect(signInBtn?.disabled).toBe(true);
    expect(signUpBtn?.disabled).toBe(true);
  });
});

// ===========================================================================
// 6. UI Primitives (components/ui/*)
// ===========================================================================
describe('UI Primitives', () => {
  it('Avatar, Badge, Card, CardAction, Separator, Skeleton, MicrosoftIcon render expected structure & variants', async () => {
    const onCardClick = vi.fn();
    const { container } = await renderClient(
      <div>
        <AvatarGroup>
          <Avatar size="lg">
            <AvatarImage src="/a.png" alt="User A" />
            <AvatarFallback>UA</AvatarFallback>
            <AvatarBadge />
          </Avatar>
          <AvatarGroupCount>+3</AvatarGroupCount>
        </AvatarGroup>

        <Badge variant="destructive">Overdue</Badge>
        <Badge variant="outline">Draft</Badge>

        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
            <CardDescription>Details</CardDescription>
          </CardHeader>
          <CardContent>Body</CardContent>
          <CardFooter>Footer</CardFooter>
        </Card>

        <CardLink href="/books">Book Link</CardLink>
        <CardButton onClick={onCardClick}>Book Action</CardButton>

        <Separator orientation="vertical" />
        <Skeleton className="h-4 w-20" />
        <MicrosoftIcon aria-label="MS Logo" />
      </div>
    );

    expect(container.querySelector('[data-slot="avatar"]')?.getAttribute('data-size')).toBe('lg');
    expect(container.querySelector('[data-slot="avatar-badge"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="avatar-group-count"]')?.textContent).toBe('+3');
    expect(container.textContent).toContain('Overdue');
    expect(container.textContent).toContain('Summary');
    expect(container.querySelector('a[href="/books"]')?.textContent).toBe('Book Link');

    await clickElement(findButtonByText(container, 'Book Action'));
    expect(onCardClick).toHaveBeenCalledTimes(1);

    expect(
      container.querySelector('[data-slot="separator"]')?.getAttribute('data-orientation')
    ).toBe('vertical');
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(container.querySelectorAll('svg[aria-label="MS Logo"] rect')).toHaveLength(4);
  });

  it('Select opens options and updates selected value', async () => {
    const onValueChange = vi.fn();
    const { container } = await renderClient(
      <Select defaultValue="books" onValueChange={onValueChange}>
        <SelectTrigger aria-label="Category filter" size="sm">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Types</SelectLabel>
            <SelectItem value="books">Books</SelectItem>
            <SelectSeparator />
            <SelectItem value="journals">Journals</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    );

    const trigger = container.querySelector('[data-slot="select-trigger"]') as HTMLElement;
    expect(trigger.getAttribute('data-size')).toBe('sm');
    await openRadixPopup(trigger);

    const journalsOpt = Array.from(document.body.querySelectorAll('[role="option"]')).find(
      (el) => el.textContent?.includes('Journals')
    ) as HTMLElement | undefined;
    expect(journalsOpt).toBeDefined();
    await clickElement(journalsOpt);
    expect(onValueChange).toHaveBeenCalledWith('journals');
  });

  it('Slider renders thumbs and responds to keyboard ArrowRight', async () => {
    const onValueChange = vi.fn();
    const { container } = await renderClient(
      <Slider
        defaultValue={[20, 80]}
        min={0}
        max={100}
        step={5}
        aria-label="Borrow limit"
        onValueChange={onValueChange}
      />
    );

    const thumbs = container.querySelectorAll('[data-slot="slider-thumb"]');
    expect(thumbs).toHaveLength(2);
    expect(thumbs[0].getAttribute('aria-label')).toBe('Borrow limit');

    await pressKey(thumbs[0], 'ArrowRight');
    expect(onValueChange).toHaveBeenCalledWith([25, 80]);
  });

  it('Switch toggles checked state and Textarea binds FieldControlIdContext and handles input', async () => {
    const onCheckedChange = vi.fn();
    const onTextChange = vi.fn();

    const { container } = await renderClient(
      <div>
        <Switch aria-label="Enable holds" onCheckedChange={onCheckedChange} />
        <FieldControlIdContext.Provider value="notes-field">
          <Textarea placeholder="Notes" onChange={(e) => onTextChange(e.target.value)} />
        </FieldControlIdContext.Provider>
      </div>
    );

    const sw = container.querySelector('button[role="switch"]') as HTMLButtonElement;
    expect(sw.getAttribute('data-state')).toBe('unchecked');
    await clickElement(sw);
    expect(sw.getAttribute('data-state')).toBe('checked');
    expect(onCheckedChange).toHaveBeenCalledWith(true);

    const textarea = container.querySelector('textarea#notes-field') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();
    await typeIntoInput(textarea, 'Reserved for thesis');
    expect(onTextChange).toHaveBeenCalledWith('Reserved for thesis');
  });

  it('Tabs switches active tab and content panel on click', async () => {
    const { container } = await renderClient(
      <Tabs defaultValue="tab1">
        <TabsList variant="line">
          <TabsTrigger value="tab1">Overview</TabsTrigger>
          <TabsTrigger value="tab2">Copies</TabsTrigger>
        </TabsList>
        <TabsContent value="tab1">Overview Panel</TabsContent>
        <TabsContent value="tab2">Copies Panel</TabsContent>
      </Tabs>
    );

    expect(container.textContent).toContain('Overview Panel');
    const tab2 = findButtonByText(container, 'Copies') as HTMLElement;
    await pressKey(tab2, 'Enter');
    await act(async () => {
      tab2.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(container.textContent).toContain('Copies Panel');
  });

  it('DropdownMenu opens and handles item, checkbox item, and radio group selection', async () => {
    const onItemSelect = vi.fn();
    const onCheckedChange = vi.fn();
    const onRadioChange = vi.fn();

    const { container } = await renderClient(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button">Menu</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Actions</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={onItemSelect}>
              Export <DropdownMenuShortcut>Ctrl+E</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuCheckboxItem checked={false} onCheckedChange={onCheckedChange}>
              Include Archived
            </DropdownMenuCheckboxItem>
          </DropdownMenuGroup>
          <DropdownMenuRadioGroup value="asc" onValueChange={onRadioChange}>
            <DropdownMenuRadioItem value="asc">Ascending</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="desc">Descending</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );

    await openRadixPopup(findButtonByText(container, 'Menu')!);
    expect(document.body.textContent).toContain('Ctrl+E');

    const checkboxItem = document.body.querySelector(
      '[role="menuitemcheckbox"]'
    ) as HTMLElement;
    await clickElement(checkboxItem);
    expect(onCheckedChange).toHaveBeenCalledWith(true);

    await openRadixPopup(findButtonByText(container, 'Menu')!);
    const descItem = Array.from(document.body.querySelectorAll('[role="menuitemradio"]')).find(
      (el) => el.textContent?.includes('Descending')
    ) as HTMLElement;
    await clickElement(descItem);
    expect(onRadioChange).toHaveBeenCalledWith('desc');

    await openRadixPopup(findButtonByText(container, 'Menu')!);
    const exportItem = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(
      (el) => el.textContent?.includes('Export')
    ) as HTMLElement;
    await clickElement(exportItem);
    expect(onItemSelect).toHaveBeenCalled();
  });

  it('Sheet opens from trigger, renders Header/Footer/Title/Description, and closes via SheetClose', async () => {
    const { container } = await renderClient(
      <Sheet>
        <SheetTrigger asChild>
          <button type="button">Open Sheet</button>
        </SheetTrigger>
        <SheetContent side="left">
          <SheetHeader>
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription>Narrow catalog results</SheetDescription>
          </SheetHeader>
          <SheetFooter>
            <SheetClose asChild>
              <button type="button">Done</button>
            </SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    );

    await clickElement(findButtonByText(container, 'Open Sheet'));
    expect(document.body.textContent).toContain('Filters');
    expect(document.body.textContent).toContain('Narrow catalog results');

    await clickElement(findButtonByText(document.body, 'Done'));
    expect(document.body.textContent).not.toContain('Narrow catalog results');
  });

  it('Sidebar primitives toggle desktop state, handle Ctrl+B shortcut, render mobile sheet, and throw outside provider', async () => {
    function BadSidebarConsumer() {
      useSidebar();
      return null;
    }
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(renderClient(<BadSidebarConsumer />)).rejects.toThrow(
      'useSidebar must be used within a SidebarProvider.'
    );
    errSpy.mockRestore();

    const { container, rerender } = await renderClient(
      <SidebarProvider defaultOpen={true}>
        <Sidebar collapsible="icon">
          <SidebarHeader>
            <SidebarInput placeholder="Filter menu" />
          </SidebarHeader>
          <SidebarSeparator />
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Library</SidebarGroupLabel>
              <SidebarGroupAction aria-label="Add group">+</SidebarGroupAction>
              <SidebarGroupContent>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton isActive tooltip="Catalog">
                      <span>Catalog</span>
                    </SidebarMenuButton>
                    <SidebarMenuAction aria-label="Menu action">*</SidebarMenuAction>
                    <SidebarMenuBadge>4</SidebarMenuBadge>
                    <SidebarMenuSub>
                      <SidebarMenuSubItem>
                        <SidebarMenuSubButton href="/books" isActive>
                          Books
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    </SidebarMenuSub>
                  </SidebarMenuItem>
                  <SidebarMenuSkeleton showIcon />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>Footer</SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <SidebarInset>
          <SidebarTrigger />
        </SidebarInset>
      </SidebarProvider>
    );

    const sidebar = container.querySelector('[data-slot="sidebar"]');
    expect(sidebar?.getAttribute('data-state')).toBe('expanded');
    expect(container.querySelector('[data-slot="sidebar-menu-badge"]')?.textContent).toBe('4');

    // Toggle via SidebarTrigger
    await clickElement(container.querySelector('[data-slot="sidebar-trigger"]'));
    expect(sidebar?.getAttribute('data-state')).toBe('collapsed');

    // Toggle back via Ctrl+B
    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true })
      );
    });
    expect(sidebar?.getAttribute('data-state')).toBe('expanded');

    // Non-collapsible sidebar mode
    await rerender(
      <SidebarProvider>
        <Sidebar collapsible="none">
          <span>Static Sidebar</span>
        </Sidebar>
      </SidebarProvider>
    );
    expect(container.textContent).toContain('Static Sidebar');

    // Mobile viewport renders Sheet-backed sidebar when triggered
    mockMobileViewport = true;
    const { container: mobileContainer } = await renderClient(
      <SidebarProvider>
        <Sidebar>
          <span>Mobile Menu Content</span>
        </Sidebar>
        <SidebarTrigger />
      </SidebarProvider>
    );
    await clickElement(mobileContainer.querySelector('[data-slot="sidebar-trigger"]'));
    expect(document.body.textContent).toContain('Mobile Menu Content');
  });

  it('EmptyState renders href action link and click action button', async () => {
    const onAction = vi.fn();
    const { container, rerender } = await renderClient(
      <EmptyState
        icon={BookOpen}
        title="No Books"
        description="Add your first book."
        action={{ label: 'Add Book', href: '/inventory/add', icon: Plus }}
      />
    );
    expect(container.textContent).toContain('No Books');
    expect(container.querySelector('a[href="/inventory/add"]')?.textContent).toContain(
      'Add Book'
    );

    await rerender(
      <EmptyState
        icon={BookOpen}
        title="Empty"
        description="Nothing here."
        action={{ label: 'Reload', onClick: onAction }}
      />
    );
    await clickElement(findButtonByText(container, 'Reload'));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

// ===========================================================================
// 4. Library Card, Pagination & Borrower Modal Components
// ===========================================================================
describe('Library Card, Pagination & Borrower Modal Components', () => {
  it('DigitalCard renders dynamic academicYear, avatarUrl, suspended/expired badges, exportMode, and back fallbacks', async () => {
    const { container, rerender } = await renderClient(
      <DigitalCard
        fullName="Emilio Jacinto"
        studentId="2026-0011"
        cardNumber="LIB-0011"
        department="BS Information Technology"
        status="suspended"
        expiryDate="2027-06-30"
        avatarUrl="/images/avatar.png"
        qrUrl="https://example.com/qr.png"
      />
    );

    expect(container.textContent).toContain('suspended');
    expect(container.querySelector('img[src="/images/avatar.png"]')).not.toBeNull();
    expect(container.textContent).toMatch(/\d{4} - \d{4}/);

    await rerender(
      <DigitalCard
        fullName="Emilio Jacinto"
        studentId="2026-0011"
        cardNumber="LIB-0011"
        department="BS Information Technology"
        status="expired"
        expiryDate="2027-06-30"
        exportMode={true}
      />
    );
    expect(container.textContent).toContain('expired');
    expect(container.querySelector('img[alt="STI Alabang"]')).toHaveAttribute('src', '/images/sti-alabang-logo.png');

    await rerender(
      <DigitalCard
        fullName="Emilio Jacinto"
        studentId="2026-0011"
        cardNumber="LIB-0011"
        department="BS Information Technology"
        status="active"
        expiryDate="2027-06-30"
        side="back"
        exportMode={true}
      />
    );
    expect(container.querySelector('img[alt="STI Alabang"]')).toHaveAttribute('src', '/images/sti-alabang-logo.png');
    expect(container.textContent).toContain('N/A');
    expect(container.textContent).toContain('Librarian');
  });

  it('MyCardContainer handles dashboard Back/Front flip & QR modal and surfaces export failures cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          qr_url: '',
          profile_url: '',
          qr_exists: false,
          profile_exists: false,
          ready: false,
        }),
      })
    );

    const baseData = {
      fullName: 'Teresa Magbanua',
      studentId: '2026-0042',
      cardNumber: 'LIB-2026-0042',
      department: 'BS Computer Science',
      status: 'active' as const,
      expiryDate: '2027-06-30',
      avatarUrl: null,
      qrUrl: 'https://example.com/qr.png',
    };

    const { container, rerender } = await renderClient(
      <MyCardContainer initialData={baseData} variant="dashboard" />
    );
    await act(async () => { await Promise.resolve(); });

    // Flip Back -> Front on dashboard variant
    await clickElement(findButtonByText(container, 'Show card back'));
    expect(findButtonByText(container, 'Show card front')).toBeDefined();
    await clickElement(findButtonByText(container, 'Show card front'));
    expect(findButtonByText(container, 'Show card back')).toBeDefined();

    // Open QR dialog from dashboard variant
    await clickElement(container.querySelector('button[aria-label="Expand QR code"]'));
    expect(document.body.textContent).toContain('Library Card QR');
    expect(document.body.textContent).toContain('LIB-2026-0042');

    // Page variant: canvas getContext null -> triggers export error toasts
    mockToPng.mockResolvedValue('data:image/png;base64,CARD');
    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    await rerender(<MyCardContainer initialData={baseData} variant="page" />);
    await act(async () => { await Promise.resolve(); });

    await clickElement(findButtonByText(container, 'Export front + back'));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(mockToastError).toHaveBeenCalledWith(
      "Couldn't export your card. Check your connection and try again."
    );

    await clickElement(findButtonByText(container, 'Wallet preset'));
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(mockToastError).toHaveBeenCalledWith(
      "Couldn't export the wallet card. Check your connection and try again."
    );
  });

  it('CompactPagination handles page changes, pageSizeOptions selection, and zero-item boundary', async () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();

    const { container, rerender } = await renderClient(
      <CompactPagination
        page={2}
        totalItems={45}
        pageSize={10}
        onPageChange={onPageChange}
        pageSizeOptions={[10, 20, 50]}
        onPageSizeChange={onPageSizeChange}
        variant="default"
      />
    );

    expect(container.textContent).toContain('Showing 11-20 of 45');
    expect(container.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Page 2 of 5');

    await clickElement(container.querySelector('button[aria-label="Previous page"]'));
    expect(onPageChange).toHaveBeenCalledWith(1);

    await clickElement(container.querySelector('button[aria-label="Next page"]'));
    expect(onPageChange).toHaveBeenCalledWith(3);

    // Change page size via Select
    const sizeTrigger = container.querySelector('button[aria-label="Items per page"]') as HTMLElement;
    await pressKey(sizeTrigger, 'Enter');
    const opt20 = Array.from(document.body.querySelectorAll('[role="option"]')).find(
      (el) => el.textContent?.trim() === '20'
    ) as HTMLElement;
    await clickElement(opt20);
    expect(onPageSizeChange).toHaveBeenCalledWith(20);

    // Zero items disables both arrows
    await rerender(
      <CompactPagination
        page={1}
        totalItems={0}
        pageSize={10}
        onPageChange={onPageChange}
        variant="ghost"
      />
    );
    expect(container.textContent).toContain('Showing 0-0 of 0');
    expect((container.querySelector('button[aria-label="Previous page"]') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('button[aria-label="Next page"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('BorrowerDetailsModal handles closed/empty, canOpenProfile true/false, fallback fields, and close callback', async () => {
    const onClose = vi.fn();
    const { rerender } = await renderClient(
      <BorrowerDetailsModal borrower={null} onClose={onClose} canOpenProfile={false} />
    );
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    // Missing details & canOpenProfile=false
    await rerender(
      <BorrowerDetailsModal
        borrower={{ id: 'u-2', full_name: null, email: null, student_id: null }}
        onClose={onClose}
        canOpenProfile={false}
      />
    );
    expect(document.body.textContent).toContain('Borrower details');
    expect(document.body.textContent).toContain('Not provided');
    expect(document.body.querySelector('a[href="/users/u-2"]')).toBeNull();

    // Populated details & canOpenProfile=true + close button
    await rerender(
      <BorrowerDetailsModal
        borrower={{
          id: 'u-2',
          full_name: 'Marcelo H. del Pilar',
          email: 'marcelo@sti.edu.ph',
          student_id: '2026-888',
        }}
        onClose={onClose}
        canOpenProfile={true}
      />
    );
    expect(document.body.textContent).toContain('Marcelo H. del Pilar');
    expect(document.body.textContent).toContain('2026-888');
    expect(document.body.textContent).toContain('marcelo@sti.edu.ph');
    expect(document.body.querySelector('a[href="/users/u-2"]')).not.toBeNull();

    const closeBtn = Array.from(document.body.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Close'
    );
    await clickElement(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
