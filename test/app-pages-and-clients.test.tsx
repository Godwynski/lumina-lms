import * as React from 'react';
import { Suspense, act } from 'react';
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

// ─── External Boundary Mocks ────────────────────────────────────────────────

const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
const mockRouterRefresh = vi.fn();
const mockRouter = {
  push: mockRouterPush,
  replace: mockRouterReplace,
  refresh: mockRouterRefresh,
};
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
let mockSearchParams = new URLSearchParams('');
let mockPathname = '/dashboard';

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => mockSearchParams,
  usePathname: () => mockPathname,
  redirect: (url: string) => mockRedirect(url),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    onError,
    className,
  }: {
    src: string;
    alt?: string;
    onError?: () => void;
    className?: string;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt ?? ''} onError={onError} className={className} />
  ),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockToastInfo = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
    info: (...args: unknown[]) => mockToastInfo(...args),
  },
}));

const mockResetPasswordForEmail = vi.fn();
const mockUpdateUser = vi.fn();
const mockChannelOn = vi.fn();
const mockChannelSubscribe = vi.fn();
/** Delivers a Broadcast-from-Database message to the shared realtime channel (latest join). */
async function deliverLive(table: string, rows: Record<string, unknown>[] = [{}]) {
  const handler = mockChannelOn.mock.calls.filter(([type]) => type === 'broadcast').at(-1)?.[2] as
    | ((message: { event: string; payload: unknown }) => void)
    | undefined;
  expect(handler).toBeDefined();
  await act(async () => {
    handler?.({ event: table, payload: { op: 'UPDATE', rows } });
  });
}
const mockRemoveChannel = vi.fn();
const mockClientChannel = vi.fn();
const mockCreateBrowserClient = vi.fn();

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => mockCreateBrowserClient(),
}));

const mockServerGetUser = vi.fn();
const mockServerProfileSingle = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: () => mockServerGetUser(),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: () => mockServerProfileSingle(),
        }),
      }),
    }),
  }),
}));

const mockGetMe = vi.fn();
const mockGetPreferences = vi.fn();
const mockGetUserRole = vi.fn(async () => 'super_admin');
vi.mock('@/lib/auth-helpers', () => ({
  getMe: () => mockGetMe(),
  getPreferences: () => mockGetPreferences(),
  getUserRole: () => mockGetUserRole(),
}));

const mockGetPublicBookById = vi.fn();
const mockGetPublicBooksCached = vi.fn();
const mockGetCategoriesCached = vi.fn();
vi.mock('@/lib/actions/public-catalog', () => ({
  getPublicBookById: (...args: unknown[]) => mockGetPublicBookById(...args),
  getPublicBooksCached: (...args: unknown[]) => mockGetPublicBooksCached(...args),
  getCategoriesCached: (...args: unknown[]) => mockGetCategoriesCached(...args),
  getSectionsCached: async () => ['Filipiniana', 'Reference'],
}));

const mockGetAnalyticsSummary = vi.fn();
const mockGetAnalyticsDetail = vi.fn();
vi.mock('@/lib/actions/analytics', () => ({
  getAnalyticsSummary: (...args: unknown[]) => mockGetAnalyticsSummary(...args),
  getAnalyticsDetail: (...args: unknown[]) => mockGetAnalyticsDetail(...args),
}));

const mockGetMyAttendance = vi.fn();
const mockGetAttendanceHistoryPage = vi.fn();
const mockRecordAttendanceByCard = vi.fn();
vi.mock('@/lib/actions/attendance', () => ({
  getMyAttendance: (...args: unknown[]) => mockGetMyAttendance(...args),
  getAttendanceHistoryPage: (...args: unknown[]) => mockGetAttendanceHistoryPage(...args),
  recordAttendanceByCard: (...args: unknown[]) => mockRecordAttendanceByCard(...args),
}));

const mockPlayScanCue = vi.fn();
vi.mock('@/hooks/use-scan-feedback', () => ({
  useScanFeedback: () => ({ playScanCue: mockPlayScanCue }),
}));

const mockScannerStart = vi.fn();
const mockScannerStop = vi.fn();
const mockScannerSwitch = vi.fn();
const mockScannerRef: {
  onScan: (value: string) => Promise<void>;
  cameraOpen: boolean;
  isInitializing: boolean;
  cameraIssue: string | null;
  hasMultipleCameras: boolean;
} = {
  onScan: async () => {},
  cameraOpen: false,
  isInitializing: false,
  cameraIssue: null,
  hasMultipleCameras: false,
};
vi.mock('@/hooks/use-scanner', () => ({
  useScanner: (options: { onScan: (value: string) => Promise<void>; scannerId?: string }) => {
    mockScannerRef.onScan = options.onScan;
    return {
      cameraOpen: mockScannerRef.cameraOpen,
      startScanner: mockScannerStart,
      stopCamera: mockScannerStop,
      isInitializing: mockScannerRef.isInitializing,
      cameraIssue: mockScannerRef.cameraIssue,
      switchCamera: mockScannerSwitch,
      hasMultipleCameras: mockScannerRef.hasMultipleCameras,
      scannerId: options.scannerId || 'attendance-kiosk-scanner',
    };
  },
}));

const mockCreateBook = vi.fn();
const mockGetCategories = vi.fn();
const mockGetBookAdminDetails = vi.fn();
const mockGetBookPublicDetails = vi.fn();
vi.mock('@/lib/actions/catalog', () => ({
  createBook: (...args: unknown[]) => mockCreateBook(...args),
  getBooks: vi.fn().mockResolvedValue({ data: [], count: 0 }),
  getCategories: (...args: unknown[]) => mockGetCategories(...args),
  getBooksForExport: vi.fn().mockResolvedValue([]),
  batchImportBooks: vi.fn(),
  lookupAndImportISBN: vi.fn(),
  getBookAdminDetails: (...args: unknown[]) => mockGetBookAdminDetails(...args),
  getBookPublicDetails: (...args: unknown[]) => mockGetBookPublicDetails(...args),
}));

const mockFetchISBNDetails = vi.fn();
vi.mock('@/lib/actions/isbn-lookup', () => ({
  fetchISBNDetails: (...args: unknown[]) => mockFetchISBNDetails(...args),
}));

const mockReserveTitle = vi.fn();
const mockCancelReservation = vi.fn();
const mockGetBookAvailabilityStatus = vi.fn();
const mockGetMyReservations = vi.fn().mockResolvedValue([]);
vi.mock('@/lib/actions/reservations', () => ({
  reserveTitle: (...args: unknown[]) => mockReserveTitle(...args),
  cancelReservation: (...args: unknown[]) => mockCancelReservation(...args),
  getBookAvailabilityStatus: (...args: unknown[]) => mockGetBookAvailabilityStatus(...args),
  getMyReservations: (...args: unknown[]) => mockGetMyReservations(...args),
}));

const mockGetUsers = vi.fn();
vi.mock('@/lib/actions/users', () => ({
  getUsers: (...args: unknown[]) => mockGetUsers(...args),
}));

const mockCompressImage = vi.fn();
vi.mock('@/lib/image-utils', () => ({
  compressImage: (...args: unknown[]) => mockCompressImage(...args),
}));

const mockGetBorrowingHistory = vi.fn().mockResolvedValue({ records: [], totalCount: 0 });
const mockGetUserBorrowingHistory = vi.fn().mockResolvedValue({ success: true, data: { records: [], totalCount: 0 } });
vi.mock('@/lib/actions/history', () => ({
  getBorrowingHistory: (...args: unknown[]) => mockGetBorrowingHistory(...args),
  getUserBorrowingHistory: (...args: unknown[]) => mockGetUserBorrowingHistory(...args),
  getBorrowerDetails: vi.fn().mockResolvedValue({ success: false }),
}));

const mockXlsxWriteFile = vi.fn();
vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return {
    ...actual,
    writeFile: (...args: unknown[]) => mockXlsxWriteFile(...args),
  };
});

const tooltip = vi.hoisted(() => ({ value: 5 }));
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="recharts-responsive">{children}</div>
  ),
  LineChart: ({
    data,
    onClick,
    children,
  }: {
    data?: unknown[];
    onClick?: (state: { activeTooltipIndex?: number | null }) => void;
    children?: React.ReactNode;
  }) => (
    <div
      data-testid="recharts-line-chart"
      data-points={data?.length ?? 0}
      onClick={() => onClick?.({ activeTooltipIndex: 0 })}
    >
      {children}
    </div>
  ),
  Line: ({ stroke }: { stroke?: string }) => (
    <div data-testid="recharts-line" data-stroke={stroke} />
  ),
  PieChart: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="recharts-pie-chart">{children}</div>
  ),
  Pie: ({
    data,
    onClick,
    children,
  }: {
    data?: Array<{ name: string; value: number }>;
    onClick?: (entry: unknown, index: number) => void;
    children?: React.ReactNode;
  }) => (
    <div
      data-testid="recharts-pie"
      data-items={data?.length ?? 0}
      data-first-name={data?.[0]?.name ?? ''}
      onClick={() => onClick?.(data?.[0], 0)}
    >
      {children}
    </div>
  ),
  Cell: ({ fill }: { fill?: string }) => <div data-testid="recharts-cell" data-fill={fill} />,
  BarChart: ({ data, children }: { data?: unknown[]; children?: React.ReactNode }) => (
    <div data-testid="recharts-bar-chart" data-bars={data?.length ?? 0}>
      {children}
    </div>
  ),
  Bar: ({
    fill,
    onClick,
  }: {
    fill?: string;
    onClick?: (entry: { payload?: { hour?: string } }) => void;
  }) => (
    <div
      data-testid="recharts-bar"
      data-fill={fill}
      onClick={() => onClick?.({ payload: { hour: '10:00' } })}
    />
  ),
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: ({ content }: { content?: React.ReactElement }) =>
    content && React.isValidElement(content) ? (
      <div data-testid="recharts-tooltip">
        {React.cloneElement(content as React.ReactElement<Record<string, unknown>>, {
          active: true,
          payload: [{ value: tooltip.value, stroke: '#111' }],
          label: 'Mon',
        })}
      </div>
    ) : null,
}));

// ─── Polyfills for jsdom ────────────────────────────────────────────────────

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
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

// ─── Imports Under Test ─────────────────────────────────────────────────────

import { SWRConfig, useSWRConfig } from 'swr';
import RootError from '@/app/error';
import RootNotFound from '@/app/not-found';
import LoginRedirectPage from '@/app/login/page';
import sitemap from '@/app/sitemap';
import AuthErrorPage from '@/app/(auth)/error/page';
import PublicBookDetailPage from '@/app/(public)/book/[id]/page';

import {
  TrendChart,
  CategoryPieChart,
  PeakHoursBarChart,
  ChartSkeleton,
} from '@/app/(authenticated)/analytics/AnalyticsCharts';
import { AnalyticsClient } from '@/app/(authenticated)/analytics/AnalyticsClient';
import { AnalyticsDetailModal } from '@/app/(authenticated)/analytics/AnalyticsDetailModal';
import AttendancePage from '@/app/(authenticated)/attendance/page';
import AttendanceSkeleton from '@/app/(authenticated)/attendance/loading';
import { PersonalAttendance } from '@/app/(authenticated)/attendance/PersonalAttendance';
import { StaffAttendance } from '@/app/(authenticated)/attendance/StaffAttendance';
import AuditPage from '@/app/(authenticated)/audit/page';
import AuditSkeleton from '@/app/(authenticated)/audit/loading';
import InventoryPage from '@/app/(authenticated)/inventory/page';
import InventoryBookDetailPage from '@/app/(authenticated)/inventory/[id]/page';
import AddBookPage from '@/app/(authenticated)/inventory/add/page';
import PoliciesPage from '@/app/(authenticated)/policies/page';
import ProfilePage from '@/app/(authenticated)/profile/page';
import StudentCatalogPage from '@/app/(authenticated)/student-catalog/page';
import CatalogSkeletonView from '@/app/(authenticated)/student-catalog/loading';
import StudentBookDetailPage from '@/app/(authenticated)/student-catalog/[id]/page';
import BookDetailSkeleton from '@/app/(authenticated)/student-catalog/[id]/loading';
import UsersPage from '@/app/(authenticated)/users/page';
import UsersSkeleton from '@/app/(authenticated)/users/loading';
import InventorySkeleton from '@/app/(authenticated)/inventory/loading';
import { ModernInventoryClient } from '@/components/inventory/ModernInventoryClient';
import { AddBookClient } from '@/app/(authenticated)/inventory/add/AddBookClient';
import { StudentCatalogClient } from '@/app/(authenticated)/student-catalog/StudentCatalogClient';
import { StudentBookDetailClient } from '@/app/(authenticated)/student-catalog/[id]/StudentBookDetailClient';
import { UsersContent } from '@/app/(authenticated)/users/UsersContent';
import { createMockQueryBuilder } from './mocks/supabase';
import UserDetailPage from '@/app/(authenticated)/users/[id]/page';
import { UserDetailClient } from '@/app/(authenticated)/users/[id]/UserDetailClient';
import ProtectedLayout from '@/app/(authenticated)/layout';
import { SWRProvider } from '@/app/(authenticated)/_components/SWRProvider';
import DashboardLoading from '@/app/(authenticated)/dashboard/loading';

import { BatchTaskProvider } from '@/components/providers/BatchTaskProvider';
import { PreferencesProvider } from '@/components/providers/PreferencesProvider';

import AuthenticatedLoading from '@/app/(authenticated)/loading';
import DashboardRouteLoading from '@/app/(authenticated)/dashboard/loading';
import InventoryLoading from '@/app/(authenticated)/inventory/loading';
import InventoryAddLoading from '@/app/(authenticated)/inventory/add/loading';
import CirculationLoading from '@/app/(authenticated)/circulation/loading';
import HistoryLoading from '@/app/(authenticated)/history/loading';
import AttendanceLoading from '@/app/(authenticated)/attendance/loading';
import UsersLoading from '@/app/(authenticated)/users/loading';
import UsersDetailLoading from '@/app/(authenticated)/users/[id]/loading';
import AuditLoading from '@/app/(authenticated)/audit/loading';
import StudentCatalogLoading from '@/app/(authenticated)/student-catalog/loading';
import StudentCatalogDetailLoading from '@/app/(authenticated)/student-catalog/[id]/loading';
import PoliciesLoading from '@/app/(authenticated)/policies/loading';
import AnalyticsLoading from '@/app/(authenticated)/analytics/loading';
import ProfileLoading from '@/app/(authenticated)/profile/loading';

import type { Book, Category, User } from '@/lib/types';
import type { AnalyticsSummary } from '@/lib/actions/analytics';
import type { AttendanceRecord } from '@/lib/actions/attendance';
import type { BookDetail, AvailabilityStatus } from '@/components/catalog/types';
import { withLive } from './helpers/realtime';

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((btn) =>
    btn.textContent?.toLowerCase().includes(text.toLowerCase())
  ) as HTMLButtonElement | undefined;
}

describe('App Router Pages, Clients & Loading Skeletons', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    mockSearchParams = new URLSearchParams('');
    mockPathname = '/dashboard';
    mockGetUserRole.mockResolvedValue('super_admin');
    mockGetMyReservations.mockResolvedValue([]);
    mockGetMyAttendance.mockResolvedValue([]);
    mockGetAttendanceHistoryPage.mockResolvedValue(attendancePage());
    mockScannerRef.cameraOpen = false;
    mockScannerRef.isInitializing = false;
    mockScannerRef.cameraIssue = null;
    mockScannerRef.hasMultipleCameras = false;

    mockChannelSubscribe.mockImplementation(() => ({ unsubscribe: vi.fn() }));
    mockChannelOn.mockReturnThis();
    mockClientChannel.mockReturnValue({
      on: mockChannelOn,
      subscribe: mockChannelSubscribe,
    });
    mockCreateBrowserClient.mockReturnValue({
      channel: mockClientChannel,
      removeChannel: mockRemoveChannel,
      auth: {
        resetPasswordForEmail: (...args: unknown[]) => mockResetPasswordForEmail(...args),
        updateUser: (...args: unknown[]) => mockUpdateUser(...args),
        getSession: async () => ({ data: { session: null } }),
      },
    });
    mockGetCategories.mockResolvedValue([
      { id: 'cat-1', name: 'Computer Science' },
      { id: 'cat-2', name: 'Literature' },
    ]);
    mockGetPreferences.mockResolvedValue({});
  });

  afterEach(() => {
    cleanupClients();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  // ─── 1. Root & Auth / Public Pages ────────────────────────────────────────

  describe('Root Error, NotFound & Sitemap', () => {
    it('renders app/error.tsx, logs error, triggers reset, and shows digest only in development', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const reset = vi.fn();
      const err = Object.assign(new Error('Database timeout'), { digest: 'DIGEST-42' });

      vi.stubEnv('NODE_ENV', 'development');
      const { container } = await renderClient(<RootError error={err} reset={reset} />);

      expect(container).toHaveTextContent('Something went wrong');
      expect(container).toHaveTextContent('Error Digest: DIGEST-42');
      expect(container).toHaveTextContent('Database timeout');
      expect(consoleErrorSpy).toHaveBeenCalledWith(err);

      const homeLink = container.querySelector('a[href="/"]');
      expect(homeLink).toHaveTextContent('Go to Home');

      const tryAgainBtn = findButtonByText(container, 'Try again');
      await clickElement(tryAgainBtn);
      expect(reset).toHaveBeenCalledTimes(1);

      cleanupClients();
      vi.stubEnv('NODE_ENV', 'production');
      const prodRender = await renderClient(<RootError error={err} reset={reset} />);
      expect(prodRender.container).not.toHaveTextContent('Error Digest:');
    });

    it('renders app/not-found.tsx and marks clicked navigation link as aria-busy', async () => {
      const { container } = await renderClient(<RootNotFound />);

      expect(container).toHaveTextContent('Page Not Found');
      const homeLink = container.querySelector('a[href="/"]');
      const dashLink = container.querySelector('a[href="/dashboard"]');
      expect(homeLink).toBeInTheDocument();
      expect(dashLink).toBeInTheDocument();

      homeLink?.addEventListener('click', (e) => e.preventDefault());
      dashLink?.addEventListener('click', (e) => e.preventDefault());

      await clickElement(homeLink);
      expect(homeLink).toHaveAttribute('aria-busy', 'true');
      expect(dashLink).toHaveAttribute('aria-busy', 'false');

      await clickElement(dashLink);
      expect(dashLink).toHaveAttribute('aria-busy', 'true');
    });

    it('builds app/sitemap.ts entries with default and configured NEXT_PUBLIC_SITE_URL', () => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
      const defaultEntries = sitemap();
      expect(defaultEntries).toHaveLength(1);
      expect(defaultEntries[0].url).toBe('https://stilumina.vercel.app');
      expect(defaultEntries[0].changeFrequency).toBe('daily');
      expect(defaultEntries[0].priority).toBe(1);
      expect(defaultEntries[0].lastModified).toBeInstanceOf(Date);

      vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://library.example.edu');
      const customEntries = sitemap();
      expect(customEntries[0].url).toBe('https://library.example.edu');
    });
  });

  describe('Auth Pages: error', () => {
    it('renders app/(auth)/error/page.tsx branches for archived, restricted, PKCE, and generic errors', async () => {
      const archived = await renderClient(
        <AuthErrorPage searchParams={Promise.resolve({ error: 'archived_account' })} />
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(archived.container).toHaveTextContent('Could not sign you in');
      expect(archived.container).toHaveTextContent('Your account has been archived');
      expect(archived.container.querySelector('a[href="/"]')).toHaveTextContent('Back to Sign In');
      cleanupClients();

      const restricted = await renderClient(
        <AuthErrorPage searchParams={Promise.resolve({ error: 'restricted_access' })} />
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(restricted.container).toHaveTextContent('STI Alabang');
      expect(restricted.container).toHaveTextContent('firstname.lastname@alabang.sti.edu.ph');
      cleanupClients();

      const pkce = await renderClient(
        <AuthErrorPage searchParams={Promise.resolve({ error: 'PKCE code verifier missing' })} />
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(pkce.container).toHaveTextContent('Your sign-in was not finished');
      cleanupClients();

      const generic = await renderClient(
        <AuthErrorPage searchParams={Promise.resolve({ error: 'oauth_failed' })} />
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(generic.container).toHaveTextContent('give them this message: oauth_failed');
    });
  });

  describe('Public Book Detail Page: app/(public)/book/[id]/page.tsx', () => {
    it('renders book metadata when found and fallback message when missing', async () => {
      mockGetPublicBookById.mockResolvedValue({
        id: 'book-1',
        title: 'Clean Architecture',
        author: 'Robert C. Martin',
        isbn: '9780134494166',
        available_copies: 3,
        section: 'CS-A',
        location: '2nd Floor',
        cover_url: null,
        categories: { name: 'Software Engineering' },
        tags: ['Architecture', 'Design'],
      });

      const found = await renderClient(
        <PublicBookDetailPage params={Promise.resolve({ id: 'book-1' })} />
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });

      expect(found.container.querySelector('a[href="/"]')).toHaveTextContent('Back to Library');
      expect(found.container).toHaveTextContent('Clean Architecture');
      expect(found.container).toHaveTextContent('Robert C. Martin');
      expect(found.container).toHaveTextContent('3 Available');
      expect(found.container).toHaveTextContent('CS-A - 2nd Floor');
      expect(found.container).toHaveTextContent('9780134494166');
      expect(found.container).toHaveTextContent('Software Engineering');
      expect(found.container).toHaveTextContent('Architecture');
      cleanupClients();

      mockGetPublicBookById.mockResolvedValue(null);
      const missing = await renderClient(
        <PublicBookDetailPage params={Promise.resolve({ id: 'missing-id' })} />
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(missing.container).toHaveTextContent('Book not found.');
    });
  });

  // ─── 2. Analytics Charts & Client ─────────────────────────────────────────

  describe('AnalyticsCharts & AnalyticsClient', () => {
    it('renders TrendChart, CategoryPieChart, PeakHoursBarChart, and ChartSkeleton for data & empty states', async () => {
      const onTrendSelect = vi.fn();
      const onCategorySelect = vi.fn();
      const onBarSelect = vi.fn();

      const { container } = await renderClient(
        <div>
          <TrendChart
            title="Circulation Trends"
            color="#111"
            onSelect={onTrendSelect}
            data={[
              { label: 'Mon', count: 4 },
              { label: 'Tue', count: 7 },
            ]}
          />
          <TrendChart title="Empty Trend" color="#222" onSelect={onTrendSelect} data={[]} />
          <CategoryPieChart
            title="Genre Popularity"
            onSelect={onCategorySelect}
            data={[
              { name: 'Sci-Fi', value: 10 },
              { name: 'History', value: 5 },
              { name: 'Math', value: 3 },
              { name: 'Art', value: 2 },
              { name: 'Bio', value: 2 },
              { name: 'Chem', value: 1 },
              { name: 'Music', value: 1 },
            ]}
          />
          <CategoryPieChart title="Empty Genres" data={[]} />
          <PeakHoursBarChart
            title="Peak Visiting Hours"
            color="#333"
            onSelect={onBarSelect}
            data={[{ hour: '09:00', count: 12 }]}
          />
          <ChartSkeleton title="Loading Chart" />
        </div>
      );

      // The hint says what to press. It is not styled as a link, and an empty chart has nothing to press.
      expect(container.textContent!.match(/Select a point for details/g)).toHaveLength(1);
      expect(container.textContent!.match(/Select a bar for details/g)).toHaveLength(1);
      expect(container).not.toHaveTextContent('View Details');
      expect(container).toHaveTextContent('Mon: 4. View records');
      expect(container).toHaveTextContent('24'); // Total across 7 genres
      expect(container).toHaveTextContent('Sci-Fi');
      expect(container).toHaveTextContent('Music');
      expect(container).toHaveTextContent('No borrowing in this period');
      expect(container).toHaveTextContent('09:00: 12. View records');
      expect(container).toHaveTextContent('Loading Chart');

      await clickElement(findButtonByText(container, 'Mon: 4. View records'));
      expect(onTrendSelect).toHaveBeenCalledWith({ label: 'Mon', count: 4 });

      await clickElement(findButtonByText(container, 'Sci-Fi'));
      expect(onCategorySelect).toHaveBeenCalledWith('Sci-Fi');

      await clickElement(findButtonByText(container, '09:00: 12. View records'));
      expect(onBarSelect).toHaveBeenCalledWith('09:00');

      const lineCharts = container.querySelectorAll('[data-testid="recharts-line-chart"]');
      expect(lineCharts[0]).toHaveAttribute('data-points', '2');
      expect(lineCharts[1]).toHaveAttribute('data-points', '7'); // Ghost points
    });

    it('renders AnalyticsClient stats, loads summary, switches ranges, handles errors, and opens book modal', async () => {
      const summary30: AnalyticsSummary = {
        borrowingTrends: [{ label: 'Nov 1', count: 5 }],
        attendanceTrends: [{ label: 'Nov 1', count: 10 }],
        categoryDistribution: [{ name: 'Fiction', value: 5 }],
        peakHours: [{ hour: '10:00', count: 8 }],
        popularBooks: [
          { id: 'book-99', title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719', count: 12 },
        ],
      };
      const summary7: AnalyticsSummary = {
        borrowingTrends: [{ label: 'Nov 14', count: 2 }],
        attendanceTrends: [{ label: 'Nov 14', count: 4 }],
        categoryDistribution: [{ name: 'Science', value: 2 }],
        peakHours: [{ hour: '14:00', count: 3 }],
        popularBooks: [],
      };
      mockGetAnalyticsSummary
        .mockResolvedValueOnce(summary30)
        .mockResolvedValueOnce(summary7);

      mockGetBookAdminDetails.mockResolvedValue({
        book: {
          id: 'book-99',
          title: 'Dune',
          author: 'Frank Herbert',
          isbn: '9780441172719',
          available_copies: 1,
          total_copies: 2,
          categories: { name: 'Fiction' },
          tags: [],
        },
        copies: [],
        queue: [],
      });

      const statsPromise = Promise.resolve({
        activeBorrows: 14,
        pendingApprovals: 3,
        myActiveBorrows: 0,
        recentBooks: [],
        attendanceToday: 42,
        totalBooks: 520,
        totalUsers: 180,
      });

      const { container } = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <AnalyticsClient statsPromise={statsPromise} role="super_admin" />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(container).toHaveTextContent('Visits10In selected period');
      expect([...container.querySelectorAll('h1')].filter(heading => heading.textContent === 'Analytics')).toHaveLength(0);
      expect(container).toHaveTextContent('Books borrowed5In selected period');
      expect(container).toHaveTextContent('Inventory520Physical copies in collection');
      expect(container).toHaveTextContent('Active borrows14Currently out');
      expect(container).toHaveTextContent('Dune');
      expect(mockGetAnalyticsSummary).toHaveBeenCalledWith(
        '30d',
        expect.objectContaining({ from: expect.any(String), to: expect.any(String) })
      );

      // Open book modal from High Demand Catalog
      await clickElement(findButtonByText(container, 'Dune'));
      expect(mockGetBookAdminDetails).toHaveBeenCalledWith('book-99');

      // Open the period picker and choose 7 Days
      await clickElement(container.querySelector('[aria-label="Analytics period"] > summary'));
      const btn7d = findButtonByText(container, '7 Days');
      await clickElement(btn7d);
      expect(mockGetAnalyticsSummary).toHaveBeenCalledWith(
        '7d',
        expect.objectContaining({ from: expect.any(String), to: expect.any(String) })
      );
      expect(btn7d).toHaveAttribute('aria-pressed', 'true');
      expect(container).toHaveTextContent('No borrowing in this period');

      // Error + Retry flow when summary is cleared: remount with rejection
      cleanupClients();
      mockGetAnalyticsSummary.mockRejectedValueOnce(new Error('Down'));
      const errRender = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <AnalyticsClient statsPromise={statsPromise} role="librarian" />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(errRender.container.querySelector('[role="alert"]')).toHaveTextContent(
        "Analytics data couldn't be loaded."
      );
      expect(mockToastError).toHaveBeenCalledWith('Failed to load analytics data');

      mockGetAnalyticsSummary.mockResolvedValueOnce(summary30);
      await clickElement(findButtonByText(errRender.container, 'Retry'));
      expect(errRender.container).toHaveTextContent('Dune');
      mockGetBookAdminDetails.mockResolvedValueOnce({ book: { id: 'book-99', title: 'Dune', author: 'Frank Herbert', available_copies: 1, total_copies: 1 }, copies: [{ id: 'copy-1', qr_string: 'QR-1', accession_number: 'ACC-1', status: 'AVAILABLE', reservation: null }], queue: [] });
      await clickElement(findButtonByText(errRender.container, 'Dune'));
      await vi.waitFor(() => expect(document.querySelector('button[aria-label="Edit acquisition for ACC-1"]')).toBeVisible());
      await clickElement(document.querySelector('[role="dialog"] button[aria-label="Close"]'));

      // Exporting and printing live in the report builder only.
      expect(errRender.container.querySelector('[aria-label="Analytics report actions"]')).toBeNull();
    });
  });

  // ─── 3. Inventory list & AddBookClient ──────────────────────────

  describe('Inventory list & AddBookClient', () => {
    it('renders the inventory skeleton and the book list', async () => {
      const skeleton = await renderClient(<InventorySkeleton />);
      expect(skeleton.container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
      cleanupClients();

      const books: Book[] = [
        {
          id: 'b-1',
          title: 'Designing Data-Intensive Applications',
          author: 'Martin Kleppmann',
          isbn: '9781449373320',
          category_id: 'cat-1',
          categories: { name: 'Computer Science' },
          available_copies: 2,
          total_copies: 3,
          tags: ['Distributed Systems'],
          location: 'Shelf 4',
          section: 'Tech',
          is_active: true,
          created_at: '2026-11-01T00:00:00Z',
        },
      ];
      const categories: Category[] = [{ id: 'cat-1', name: 'Computer Science' }];

      const { container } = await renderClient(
        <BatchTaskProvider>
          <ModernInventoryClient books={books} totalItems={1} categories={categories} canManage />
        </BatchTaskProvider>
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(container).toHaveTextContent('Designing Data-Intensive Applications');
      expect(container).toHaveTextContent('Martin Kleppmann');
    });

    it('handles ISBN lookup via fetchISBNDetails (success, not found) and book creation in AddBookClient', async () => {
      mockFetchISBNDetails.mockResolvedValueOnce({
        success: true,
        book: {
          isbn: '9780132350884',
          title: 'Clean Code',
          author: 'Robert C. Martin',
          cover_url: '',
          tags: ['Software', 'Agile'],
          description: 'A handbook of agile software craftsmanship.',
          published_year: 2008,
          dewey_decimal: '005.1',
        },
      });

      const { container } = await renderClient(<AddBookClient />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockGetCategories).toHaveBeenCalled();

      const isbnInput = container.querySelector('input[placeholder="Enter ISBN-10 or ISBN-13"]') as HTMLInputElement;
      await typeIntoInput(isbnInput, '9780132350884');
      await clickElement(findButtonByText(container, 'Get Details'));

      expect(mockFetchISBNDetails).toHaveBeenCalledWith('9780132350884');
      expect(mockToastSuccess).toHaveBeenCalledWith('Book details retrieved. Review them before saving.');

      const titleInput = container.querySelector('input[placeholder="e.g. Clean Code"]') as HTMLInputElement;
      const authorInput = container.querySelector('input[placeholder="e.g. Robert C. Martin"]') as HTMLInputElement;
      expect(titleInput.value).toBe('Clean Code');
      expect(authorInput.value).toBe('Robert C. Martin');

      // 2. Not found triggers toast.error
      mockFetchISBNDetails.mockResolvedValueOnce({
        success: false,
        error: 'Book not found in any database. Please enter details manually.',
      });
      await clickElement(findButtonByText(container, 'Get Details'));
      expect(mockToastError).toHaveBeenCalledWith(
        'Book not found in any database. Please enter details manually.'
      );

      // 3. Submit form creates book and navigates to /inventory
      mockCreateBook.mockResolvedValue({ success: true });
      await submitForm(container.querySelector('form'));

      expect(mockCreateBook).toHaveBeenCalledWith({
        bookData: expect.objectContaining({
          title: 'Clean Code',
          author: 'Robert C. Martin',
          isbn: '9780132350884',
          tags: ['Software', 'Agile'],
          description: 'A handbook of agile software craftsmanship.',
          published_year: 2008,
          dewey_decimal: '005.1',
        }),
        copiesCount: 1,
      });
      expect(mockRouterRefresh).toHaveBeenCalled();
      expect(mockRouterPush).toHaveBeenCalledWith('/inventory');
    });
  });

  // ─── 4. Student Catalog & Book Detail Client ──────────────────────────────

  describe('StudentCatalogClient & StudentBookDetailClient', () => {
    it('renders StudentCatalogClient books, filters, search, and empty state', async () => {
      const books: Book[] = [
        {
          id: 'sb-1',
          title: 'Refactoring',
          author: 'Martin Fowler',
          isbn: '9780201485677',
          available_copies: 2,
          total_copies: 2,
          tags: ['Engineering'],
          section: 'CS',
          location: 'Floor 2',
          is_active: true,
        },
      ];
      const categories: Category[] = [{ id: 'cat-1', name: 'Computer Science' }];

      const { container } = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <StudentCatalogClient
            booksPromise={Promise.resolve({ books, total: 1, hasMore: false })}
            categoriesPromise={Promise.resolve(categories)}
            reservationsPromise={Promise.resolve([
              { status: 'ACTIVE', queue_position: 2, books: { id: 'sb-1' } },
            ])}
          />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(container).toHaveTextContent('Refactoring');
      expect(container).toHaveTextContent('1 book found.');
      expect(container).toHaveTextContent('#2');

      // Press Enter in search input triggers router.replace
      const searchInput = container.querySelector('input[aria-label="Search the catalog"]') as HTMLInputElement;
      await typeIntoInput(searchInput, 'Fowler');
      await pressKey(searchInput, 'Enter');
      expect(mockRouterReplace).toHaveBeenCalledWith('?q=Fowler', { scroll: false });

      // Toggle Available filter
      const availableBtn = findButtonByText(container, 'Available');
      await clickElement(availableBtn);
      expect(mockRouterReplace).toHaveBeenCalledWith('?available=true', { scroll: false });

      // Empty state with Clear all filters
      cleanupClients();
      mockSearchParams = new URLSearchParams('q=nonexistent');
      const emptyRender = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <StudentCatalogClient
            booksPromise={Promise.resolve({ books: [], total: 0, hasMore: false })}
            categoriesPromise={Promise.resolve(categories)}
            reservationsPromise={Promise.resolve([])}
          />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(emptyRender.container).toHaveTextContent('No matching books found');
      expect(emptyRender.container.querySelector('h2')).toHaveTextContent('No matching books found');
      await clickElement(findButtonByText(emptyRender.container, 'Clear all filters'));
      expect(mockRouterReplace).toHaveBeenCalledWith('?', { scroll: false });
    });

    it('renders StudentBookDetailClient for found book, ready pickup banner, cancel reservation, and missing book', async () => {
      const book: BookDetail = {
        id: 'sb-9',
        title: 'Domain-Driven Design',
        author: 'Eric Evans',
        isbn: '9780321125217',
        available_copies: 0,
        total_copies: 2,
        section: 'Software',
        location: 'Room 201',
        cover_url: null,
        categories: { name: 'Architecture' },
        tags: ['DDD', 'Modeling', 'Patterns', 'OOP', 'Extra'],
      };
      const availability: AvailabilityStatus = {
        hasReservation: true,
        reservationId: 'res-9',
        isReady: true,
        queuePosition: 1,
        holdExpiresAt: '2026-11-20T12:00:00Z',
        nextAvailableDate: null,
      };
      mockCancelReservation.mockResolvedValue({ success: true });

      const { container } = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <StudentBookDetailClient
            id="sb-9"
            bookPromise={Promise.resolve(book)}
            availabilityPromise={Promise.resolve(availability)}
          />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(container).toHaveTextContent('Domain-Driven Design');
      expect(container).toHaveTextContent('Ready for Pickup');
      expect(container).toHaveTextContent('Pick up by');
      expect(container).toHaveTextContent('+1'); // 5 tags -> 4 + "+1"

      // Open cancel dialog and confirm
      await clickElement(findButtonByText(container, 'Cancel Reservation'));
      const confirmBtn = findButtonByText(document.body, 'Yes, Cancel');
      await clickElement(confirmBtn);
      expect(mockCancelReservation).toHaveBeenCalledWith('res-9');
      expect(mockToastSuccess).toHaveBeenCalledWith('Reservation cancelled', {
        id: 'reservation-toast',
      });

      // Missing book fallback
      cleanupClients();
      const missingRender = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <StudentBookDetailClient
            id="missing"
            bookPromise={Promise.resolve(null)}
            availabilityPromise={Promise.resolve({
              hasReservation: false,
              isReady: false,
              queuePosition: null,
              holdExpiresAt: null,
              nextAvailableDate: null,
              reservationId: null,
            })}
          />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(missingRender.container).toHaveTextContent('Book not found');
      expect(missingRender.container.querySelector('a[href="/student-catalog"]')).toHaveTextContent(
        'Back to Catalog'
      );
    });
  });

  // ─── 5. Users: UsersContent, UserDetailClient ──────────────

  describe('UsersContent & UserDetailClient', () => {
    const sampleUser: User = {
      id: 'usr-1',
      name: 'Juan Dela Cruz',
      email: 'juan@alabang.sti.edu.ph',
      role: 'patron',
      status: 'PENDING',
      department: 'BSCS',
      student_id: '2024-1001',
      avatarUrl: null,
      address: 'Alabang',
      phone: '09171234567',
      joined: '2026-01-15',
      updatedAt: '2026-11-01T00:00:00Z',
      onboarding_completed: true,
      library_card: {
        card_number: 'LC-2024-1001',
        status: 'ACTIVE',
        expires_at: '2027-06-01T00:00:00Z',
      },
    };

    it('renders UsersContent rows, hides Super Admin filter for librarian, and fetches filtered users', async () => {
      mockGetUsers.mockResolvedValue({ users: [], total: 0 });

      const libRender = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <UsersContent
            users={[sampleUser]} count={1}
            currentRole="librarian"
          />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(libRender.container).toHaveTextContent('Juan Dela Cruz');
      expect(libRender.container.querySelector('a[href="/users/usr-1"]')).toBeInTheDocument();

      await clickElement(findButtonByText(libRender.container, 'Filter'));
      expect(findButtonByText(document.body, 'Super Admin')).toBeUndefined();
      await clickElement(findButtonByText(document.body, 'Pending Review'));
      expect(mockGetUsers).toHaveBeenCalledWith({
        tab: 'review',
        search: '',
        page: 1,
        pageSize: 12,
      });

      cleanupClients();
      const adminRender = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <UsersContent
            users={[sampleUser]} count={1}
            currentRole="super_admin"
          />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });
      await clickElement(findButtonByText(adminRender.container, 'Filter'));
      expect(findButtonByText(document.body, 'Super Admin')).toBeDefined();
    });

    it('pairs the user fields only where each still has room for its text', async () => {
      const { container } = await renderClient(<UserDetailClient initialUser={sampleUser} currentRole="super_admin" />);
      const pairs = 'sm:grid-cols-[repeat(auto-fit,minmax(max(9rem,40%),1fr))]';
      expect(container.querySelector('input[placeholder="Full name"]')!.closest('.grid')).toHaveClass(pairs);
      expect(container.querySelector('button[role="combobox"]')!.closest('.grid')).toHaveClass(pairs);
    });

    it.each(['INACTIVE', 'GRADUATED', 'DELETED'])('shows the current %s account status', async (status) => {
      const { container } = await renderClient(<UserDetailClient initialUser={{ ...sampleUser, status }} currentRole="super_admin" />);
      expect(container).toHaveTextContent(status[0] + status.slice(1).toLowerCase());
    });

    const openStatusOptions = async (container: HTMLElement) => {
      const triggers = Array.from(container.querySelectorAll('button[role="combobox"]'));
      const statusTrigger = triggers.find((t) => /Active|Graduated|Deleted/.test(t.textContent ?? '')) as HTMLElement;
      await act(async () => {
        statusTrigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      return Array.from(document.body.querySelectorAll('[role="option"]'));
    };

    it('does not offer the retired Graduated or Deleted statuses', async () => {
      const { container } = await renderClient(<UserDetailClient initialUser={{ ...sampleUser, status: 'ACTIVE' }} currentRole="super_admin" />);
      const labels = (await openStatusOptions(container)).map((o) => o.textContent);
      expect(labels).toEqual(expect.arrayContaining(['Active', 'Pending', 'Inactive', 'Suspended', 'Archived']));
      expect(labels).not.toContain('Graduated');
      expect(labels).not.toContain('Deleted');
    });

    it('keeps an old Graduated account labelled but not re-selectable', async () => {
      const { container } = await renderClient(<UserDetailClient initialUser={{ ...sampleUser, status: 'GRADUATED' }} currentRole="super_admin" />);
      const options = await openStatusOptions(container);
      const graduated = options.find((o) => o.textContent === 'Graduated');
      expect(graduated).toHaveAttribute('aria-disabled', 'true');
      expect(options.find((o) => o.textContent === 'Deleted')).toBeUndefined();
    });

    it('updates profile, verifies pending student, manages SA permissions, and enforces librarian read-only in UserDetailClient', async () => {
      // The server answers with the name and status it was sent.
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
        const { name, status } = JSON.parse(String(init?.body));
        return Response.json({ ok: true, user: { ...sampleUser, name, status } });
      });

      // Pending student viewed by super_admin -> Verify & Approve + Other Information + Save Changes
      const { container } = await renderClient(
        <UserDetailClient initialUser={sampleUser} currentRole="super_admin" />
      );

      // Update name and save changes
      const nameInput = container.querySelector('input[placeholder="Full name"]') as HTMLInputElement;
      await typeIntoInput(nameInput, 'Juan Updated');
      await clickElement(findButtonByText(container, 'Save Changes'));

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/users',
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"name":"Juan Updated"'),
        })
      );
      expect(mockToastSuccess).toHaveBeenCalledWith('Account updated successfully');

      // Other Information modal displays library card & onboarding metadata
      await clickElement(findButtonByText(container, 'Other Information'));
      expect(document.body).toHaveTextContent('LC-2024-1001');
      expect(document.body).toHaveTextContent('Completed');
      await clickElement(findButtonByText(document.body, 'Close'));

      // Confirming in the Archive modal saves the account as ARCHIVED at once
      await clickElement(findButtonByText(container, 'Archive'));
      const dialogArchiveBtn = Array.from(document.body.querySelectorAll('button')).filter(
        (b) => b.textContent?.trim() === 'Archive'
      ).pop();
      await clickElement(dialogArchiveBtn);
      expect(JSON.parse(String(fetchMock.mock.lastCall?.[1]?.body))).toMatchObject({ id: sampleUser.id, name: 'Juan Updated', status: 'ARCHIVED' });
      expect(mockToastSuccess).toHaveBeenCalledWith('Account archived');
      expect(container).toHaveTextContent('Status Archived');
      expect(container).toHaveTextContent('No Unsaved Changes');

      // Student assistant permissions modal
      cleanupClients();
      const saUser: User = {
        ...sampleUser,
        id: 'sa-1',
        role: 'library_staff',
        status: 'ACTIVE',
        permissions: { manage_circulation: false },
      };
      const saRender = await renderClient(
        <UserDetailClient initialUser={saUser} currentRole="super_admin" />
      );
      await clickElement(findButtonByText(saRender.container, 'Manage Assistant Permissions'));
      expect(document.body).toHaveTextContent('Library Staff Access Control');
      // The paper says "borrow", never "check out".
      expect(document.body).toHaveTextContent('Allows borrowing library books, processing returns');
      expect(document.body).not.toHaveTextContent(/checking out/i);
      expect(document.querySelector('[aria-labelledby="perm-manage_inventory-label"]')).toHaveAttribute('aria-checked', 'false');
      await clickElement(findButtonByText(document.body, 'Done'));

      // Librarian viewing another librarian is read-only
      cleanupClients();
      const libTarget: User = { ...sampleUser, id: 'lib-2', role: 'librarian', status: 'ACTIVE' };
      const roRender = await renderClient(
        <UserDetailClient initialUser={libTarget} currentRole="librarian" />
      );
      expect(roRender.container.querySelector('input[placeholder="Full name"]')).toBeDisabled();
      expect(findButtonByText(roRender.container, 'Archive')).toBeUndefined();
    });

    it('shows paginated Borrowing History in UserDetailClient for librarian/super_admin and denies staff (WP5 #9)', async () => {
      mockGetUserBorrowingHistory.mockClear();
      const patronUser: User = {
        id: 'patron-9',
        name: 'Maria Clara',
        email: 'maria@alabang.sti.edu.ph',
        role: 'patron',
        status: 'ACTIVE',
        department: 'BSIT',
        student_id: '2024-9009',
        address: null,
        phone: null,
        avatarUrl: null,
        joined: 'Jan 2026',
        updatedAt: '2026-11-01T00:00:00Z',
        permissions: {},
      };

      const page1History = {
        totalCount: 12,
        records: [
          {
            id: 'rec-1',
            book_copy_id: 'copy-1',
            user_id: 'patron-9',
            status: 'RETURNED' as const,
            borrowed_at: '2026-10-01T00:00:00Z',
            due_date: '2026-10-15T00:00:00Z',
            returned_at: '2026-10-17T00:00:00Z',
            fine_amount: 10,
            fine_settled_at: '2026-10-17T02:00:00Z',
            fine_resolution: 'PAID' as const,
            books: { id: 'b-1', title: 'Refactoring', author: 'Martin Fowler', cover_url: null },
            profiles: null,
          },
          {
            id: 'rec-2',
            book_copy_id: 'copy-2',
            user_id: 'patron-9',
            status: 'OVERDUE' as const,
            borrowed_at: '2026-11-01T00:00:00Z',
            due_date: '2026-11-10T00:00:00Z',
            returned_at: null,
            fine_amount: 25,
            fine_settled_at: null,
            fine_resolution: null,
            books: { id: 'b-2', title: 'Design Patterns', author: 'GoF', cover_url: null },
            profiles: null,
          },
        ],
      };

      // Visible to librarian with title, borrowed, due, returned, status, fine/resolution, and pagination
      const libRender = await renderClient(
        <UserDetailClient
          initialUser={patronUser}
          currentRole="librarian"
          initialHistory={page1History}
        />
      );
      expect(libRender.container).toHaveTextContent('Borrowing History');
      expect(libRender.container).toHaveTextContent('Refactoring');
      expect(libRender.container).toHaveTextContent('Design Patterns');
      expect(libRender.container).toHaveTextContent('₱10.00');
      expect(libRender.container).toHaveTextContent('Paid');
      expect(libRender.container).toHaveTextContent('₱25.00');
      expect(libRender.container).toHaveTextContent('Receivable');

      mockGetUserBorrowingHistory.mockResolvedValueOnce({
        success: true,
        data: {
          totalCount: 12,
          records: [
            {
              id: 'rec-11',
              book_copy_id: 'copy-11',
              user_id: 'patron-9',
              status: 'RETURNED' as const,
              borrowed_at: '2026-09-01T00:00:00Z',
              due_date: '2026-09-15T00:00:00Z',
              returned_at: '2026-09-16T00:00:00Z',
              fine_amount: 5,
              fine_settled_at: '2026-09-16T01:00:00Z',
              fine_resolution: 'CONDONED' as const,
              books: { id: 'b-11', title: 'Domain-Driven Design', author: 'Eric Evans', cover_url: null },
              profiles: null,
            },
          ],
        },
      });
      await clickElement(libRender.container.querySelector('button[aria-label="Next page"]'));
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockGetUserBorrowingHistory).toHaveBeenCalledWith({
        userId: 'patron-9',
        page: 2,
        pageSize: 10,
      });
      expect(libRender.container).toHaveTextContent('Domain-Driven Design');
      expect(libRender.container).toHaveTextContent('Condoned');

      mockGetUserBorrowingHistory.mockResolvedValueOnce({ success: true, data: page1History });
      const dueSort = libRender.container.querySelector('button[aria-label^="Sort by Due"]');
      await clickElement(dueSort);
      expect(mockGetUserBorrowingHistory).toHaveBeenLastCalledWith({
        userId: 'patron-9', page: 1, pageSize: 10, sort: 'due_asc',
      });
      expect(dueSort?.closest('th')).toHaveAttribute('aria-sort', 'ascending');
      expect(libRender.container).toHaveTextContent('Refactoring');

      mockGetUserBorrowingHistory.mockClear();
      mockGetUserBorrowingHistory.mockResolvedValueOnce({ success: true, data: page1History });
      await libRender.rerender(
        <UserDetailClient initialUser={patronUser} currentRole="librarian" initialHistory={{ ...page1History }} />,
      );
      expect(mockGetUserBorrowingHistory).toHaveBeenCalledExactlyOnceWith({
        userId: 'patron-9', page: 1, pageSize: 10, sort: 'due_asc',
      });
      expect(dueSort?.closest('th')).toHaveAttribute('aria-sort', 'ascending');

      // Hidden/denied for library_staff (library staff)
      cleanupClients();
      mockGetUserBorrowingHistory.mockClear();
      const staffRender = await renderClient(
        <UserDetailClient initialUser={patronUser} currentRole="library_staff" />
      );
      expect(staffRender.container).not.toHaveTextContent('Borrowing History');
      expect(mockGetUserBorrowingHistory).not.toHaveBeenCalled();

      // Server page redirects library_staff away from /users/[id]
      mockGetMe.mockResolvedValueOnce({
        user: { id: 'sa-1' },
        profile: { id: 'sa-1', role: 'library_staff', status: 'ACTIVE' },
        role: 'library_staff',
        supabase: {},
      });
      const el = UserDetailPage({ params: Promise.resolve({ id: 'patron-9' }) });
      const suspenseEl = (el.props as { children: React.ReactElement }).children;
      const loaderEl = (suspenseEl.props as { children: React.ReactElement }).children;
      const LoaderFn = loaderEl.type as (p: { params: Promise<{ id: string }> }) => Promise<unknown>;
      await expect(LoaderFn({ params: Promise.resolve({ id: 'patron-9' }) })).rejects.toThrow('NEXT_REDIRECT:/dashboard');
    });

    it.each([
      ['librarian', 'super_admin', false],
      ['librarian', 'librarian', true],
      ['librarian', 'patron', true],
      ['super_admin', 'super_admin', true],
    ] as const)('%s opening a %s profile by its link: allowed=%s', async (viewer, target, allowed) => {
      const id = '50929073-d7bc-449c-9a8e-dd7188d3c4d3';
      const query = createMockQueryBuilder({ id, full_name: 'Target User', role: target, status: 'ACTIVE', library_cards: [] }, null);
      mockGetMe.mockResolvedValueOnce({
        user: { id: 'viewer-1' },
        profile: { id: 'viewer-1', role: viewer, status: 'ACTIVE' },
        role: viewer,
        supabase: { from: () => query },
      });
      const el = UserDetailPage({ params: Promise.resolve({ id }) });
      const loaderEl = ((el.props as { children: React.ReactElement }).children.props as { children: React.ReactElement }).children;
      const LoaderFn = loaderEl.type as (p: { params: Promise<{ id: string }> }) => Promise<React.ReactElement>;
      const load = LoaderFn({ params: Promise.resolve({ id }) });
      if (allowed) expect((await load).props).toMatchObject({ currentRole: viewer, initialUser: { role: target } });
      else await expect(load).rejects.toThrow('NEXT_NOT_FOUND');
    });
  });

  // ─── 6. Authenticated Layout Helpers ──────────────────────────────────────

  describe('Authenticated shell, SWRProvider & DashboardLoading', () => {
    it('redirects unauthenticated visitors before rendering the shell', async () => {
      mockGetMe.mockResolvedValueOnce(null);
      await expect(ProtectedLayout({ children: <p>Page body</p> })).rejects.toThrow('NEXT_REDIRECT:/');
    });

    it('renders the administrative navigation for a super admin', async () => {
      const user = { id: 'u-1', email: 'admin@alabang.sti.edu.ph', user_metadata: {} };
      const profile = {
        id: 'u-1',
        full_name: 'Admin User',
        role: 'super_admin' as const,
        status: 'ACTIVE',
        student_id: null,
        department: 'Library',
        avatar_url: null,
        address: null,
        phone: null,
      };
      mockGetMe.mockResolvedValueOnce({ user, profile, role: 'super_admin' });
      mockGetPreferences.mockResolvedValueOnce({ compact: true });

      const shell = await ProtectedLayout({ children: <p>Page body</p> });
      const { container } = await renderClient(shell);
      expect(container).toHaveTextContent('Dashboard');
      expect(container).toHaveTextContent('User Directory');
      expect(container).toHaveTextContent('Audit Logs');
      const content = container.querySelector<HTMLElement>('#main-content');
      expect(container.querySelector('a[href="#main-content"]')).toHaveTextContent('Skip to main content');
      expect(content).toHaveAttribute('tabindex', '-1');
      expect(content).toHaveTextContent('Page body');
      expect(content).toHaveClass('app-content-frame');
      expect(container.querySelector('main > header .app-content-frame h1')).toBeInTheDocument();
      expect(container.querySelectorAll('main')).toHaveLength(1);
    });

    it.each(['SUSPENDED', 'INACTIVE', 'GRADUATED', 'DELETED', 'ARCHIVED'])('blocks %s patrons before rendering the shell', async (status) => {
      const profile = { id: 'u-blocked', status, onboarding_completed: false, phone: null, address: null };
      mockGetMe.mockResolvedValue({ user: { id: profile.id }, profile, role: 'patron' });
      mockGetPreferences.mockResolvedValue({});
      const shell = await ProtectedLayout({ children: <p>Page body</p> });
      expect(shell.props.status).toBe(status);
      expect(shell.props.profile).toEqual(profile);
    });

    it('gates active patrons who have not finished onboarding', async () => {
      const profile = { id: 'u-active', status: 'ACTIVE', onboarding_completed: false };
      mockGetMe.mockResolvedValue({ user: { id: profile.id }, profile, role: 'patron' });
      mockGetPreferences.mockResolvedValue({});
      const shell = await ProtectedLayout({ children: <p>Page body</p> });
      expect(shell.props.profile).toEqual(profile);
      expect(shell.props.isStudent).toBe(true);
    });

    it('authenticated shell keeps the account menu in the sidebar only, not in the mobile header', async () => {
      const user = { id: 'u-2', email: 'student@alabang.sti.edu.ph', user_metadata: {} };
      const profile = {
        id: 'u-2',
        full_name: 'Maria Clara',
        role: 'patron' as const,
        status: 'ACTIVE',
        student_id: '2024-0002',
        department: 'BSIT',
        avatar_url: null,
        address: null,
        phone: null,
      };
      mockGetMe.mockResolvedValue({ user, profile, role: 'patron' });
      mockGetPreferences.mockResolvedValue({});

      const shell = await ProtectedLayout({ children: <p>Page body</p> });
      const { container } = await renderClient(<Suspense fallback={null}>{shell}</Suspense>);
      expect(container.querySelectorAll('header h1')).toHaveLength(1);
      expect(container.querySelectorAll('button[aria-label="Notifications"]')).toHaveLength(1);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(container).toHaveTextContent('Page body');
      // The mobile header keeps the sidebar trigger...
      expect(container.querySelector('[data-sidebar="trigger"]')).toBeInTheDocument();
      // ...but no longer carries its own avatar/account button (UserNav labels it with the name).
      expect(container.querySelector('button[aria-label*="Maria Clara"]')).toBeNull();
      // The sidebar footer is the single account menu.
      const accountMenus = Array.from(container.querySelectorAll('button')).filter((b) =>
        b.textContent?.includes('Account menu for Maria Clara')
      );
      expect(accountMenus).toHaveLength(1);
      expect(mockGetMe).toHaveBeenCalledTimes(1);
      expect(mockGetPreferences).toHaveBeenCalledTimes(1);
    });

    it('SWRProvider configures expected SWR defaults', async () => {
      function SwrInspector() {
        const config = useSWRConfig();
        return (
          <div data-testid="swr-values">
            {String(config.revalidateOnFocus)}|{String(config.revalidateOnReconnect)}|
            {String(config.dedupingInterval)}
          </div>
        );
      }

      const { container } = await renderClient(
        <SWRProvider>
          <SwrInspector />
        </SWRProvider>
      );
      expect(container.querySelector('[data-testid="swr-values"]')).toHaveTextContent(
        'false|true|5000'
      );
    });

    it('DashboardLoading renders stat, feed, and sidebar skeleton placeholders', async () => {
      const { container } = await renderClient(<DashboardLoading />);
      expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThanOrEqual(8);
    });
  });

  // ─── 7. All Route loading.tsx Skeletons ───────────────────────────────────

  describe('Route loading.tsx Skeletons', () => {
    const loadingComponents: Array<{ name: string; Component: React.ComponentType }> = [
      { name: '(authenticated)', Component: AuthenticatedLoading },
      { name: 'dashboard', Component: DashboardRouteLoading },
      { name: 'inventory', Component: InventoryLoading },
      { name: 'inventory/add', Component: InventoryAddLoading },
      { name: 'circulation', Component: CirculationLoading },
      { name: 'history', Component: HistoryLoading },
      { name: 'attendance', Component: AttendanceLoading },
      { name: 'users', Component: UsersLoading },
      { name: 'users/[id]', Component: UsersDetailLoading },
      { name: 'audit', Component: AuditLoading },
      { name: 'student-catalog', Component: StudentCatalogLoading },
      { name: 'student-catalog/[id]', Component: StudentCatalogDetailLoading },
      { name: 'policies', Component: PoliciesLoading },
      { name: 'analytics', Component: AnalyticsLoading },
      { name: 'profile', Component: ProfileLoading },
    ];

    it.each(loadingComponents)('renders $name/loading.tsx cleanly', async ({ name, Component }) => {
      const { container } = await renderClient(<Component />);
      expect(container.firstElementChild).not.toBeNull();
      if (name === 'student-catalog/[id]') {
        expect(container).toHaveTextContent('Book Details');
      } else if (name === 'analytics') {
        expect(container.querySelector('svg.animate-spin')).toBeInTheDocument();
      } else {
        expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
      }
    });
  });

  // ─── 8. Authenticated SSR Pages ───────────────────────────────────────────

  describe('Authenticated SSR Pages (attendance, audit, student-catalog, users)', () => {
    it('AttendancePage redirects unauthenticated users, isolates student personal logs, and enables staff/SA system logs', async () => {
      const skel = await renderClient(<AttendanceSkeleton />);
      expect(skel.container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
      cleanupClients();

      // 1. Unauthenticated -> redirect('/')
      mockGetMe.mockResolvedValueOnce(null);
      await expect(
        AttendancePage({ searchParams: Promise.resolve({}) })
      ).rejects.toThrow('NEXT_REDIRECT:/');

      // 2. Student -> personal logs only
      mockGetMe.mockResolvedValueOnce({
        user: { id: 'stu-1' },
        role: 'patron',
        hasPermission: () => false,
      });
      mockGetMyAttendance.mockResolvedValue([]);
      const studentRender = await renderClient(await AttendancePage({ searchParams: Promise.resolve({ view: 'logs' }) }));
      expect(mockGetMyAttendance).toHaveBeenCalledOnce();
      expect(mockGetAttendanceHistoryPage).not.toHaveBeenCalled();
      expect(studentRender.container).toHaveTextContent('All-Time History');
      cleanupClients();

      // 3. Librarian -> one page of everyone's logs, and nothing else
      vi.clearAllMocks();
      mockGetMe.mockResolvedValueOnce({
        user: { id: 'lib-1' },
        role: 'librarian',
        hasPermission: (p: string) => p === 'manage_attendance',
      });
      mockGetAttendanceHistoryPage.mockResolvedValueOnce(attendancePage());
      const staffRender = await renderClient(await AttendancePage({ searchParams: Promise.resolve({}) }));
      expect(mockGetAttendanceHistoryPage).toHaveBeenCalledExactlyOnceWith({ page: 1 });
      expect(mockGetMyAttendance).not.toHaveBeenCalled();
      expect(findButtonByText(staffRender.container, 'Date range')).toHaveAttribute('aria-expanded', 'false');
      expect(staffRender.container.querySelector('[aria-label="Attendance period"]')).not.toBeInTheDocument();
      cleanupClients();

      // 4. Student assistant with manage_attendance & view=logs vs deactivated SA
      vi.clearAllMocks();
      mockGetMe.mockResolvedValueOnce({
        user: { id: 'sa-1' },
        role: 'library_staff',
        hasPermission: (p: string) => p === 'manage_attendance',
      });
      mockGetAttendanceHistoryPage.mockResolvedValueOnce(attendancePage());
      const saRender = await renderClient(await AttendancePage({ searchParams: Promise.resolve({ view: 'logs' }) }));
      expect(findButtonByText(saRender.container, 'Date range')).toHaveAttribute('aria-expanded', 'false');
      cleanupClients();

      vi.clearAllMocks();
      mockGetMe.mockResolvedValueOnce({
        user: { id: 'sa-2' },
        role: 'library_staff',
        hasPermission: () => false,
      });
      const deactivatedRender = await renderClient(await AttendancePage({ searchParams: Promise.resolve({ view: 'logs' }) }));
      expect(mockGetAttendanceHistoryPage).not.toHaveBeenCalled();
      expect(deactivatedRender.container).toHaveTextContent('All-Time History');
    });

    it('AuditPage redirects student/library_staff and renders AuditLogClient for librarian and super_admin', async () => {
      const skel = await renderClient(<AuditSkeleton />);
      expect(skel.container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
      cleanupClients();

      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const gateEl = AuditPage();
      expect(gateEl.type).toBe(Suspense);
      const gateChild = (gateEl.props as { children: React.ReactElement }).children;
      const GateFn = gateChild.type as () => Promise<React.ReactElement>;

      // student & library_staff redirect to /dashboard?error=unauthorized
      mockGetUserRole.mockResolvedValueOnce('patron');
      await expect(GateFn()).rejects.toThrow('NEXT_REDIRECT:/dashboard?error=unauthorized');

      mockGetUserRole.mockResolvedValueOnce('library_staff');
      await expect(GateFn()).rejects.toThrow('NEXT_REDIRECT:/dashboard?error=unauthorized');

      // librarian renders AuditLogClient (with userRole="librarian", export only)
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({ logs: [], total: 0 }),
        })
      );
      mockGetUserRole.mockResolvedValueOnce('librarian');
      const libGateResult = await GateFn();
      const libRender = await renderClient(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          {libGateResult}
        </SWRConfig>
      );
      await vi.waitFor(() => {
        expect(libRender.container).toHaveTextContent('0 matching records');
      });
      expect(findButtonByText(libRender.container, 'Export')).toBeDefined();
      expect(libRender.container).not.toHaveTextContent('Import');
      cleanupClients();

      // super_admin gets the same export-only toolbar
      mockGetUserRole.mockResolvedValueOnce('super_admin');
      const adminGateResult = await GateFn();
      const { container } = await renderClient(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          {adminGateResult}
        </SWRConfig>
      );
      await vi.waitFor(() => {
        expect(container).toHaveTextContent('0 matching records');
      });
      expect(findButtonByText(container, 'Export')).toBeDefined();
      expect(container).not.toHaveTextContent('Import');
      consoleErrorSpy.mockRestore();
    });

    it('InventoryPage and AddBookPage enforce WP4 role & manage_inventory gates', async () => {
      // hasPermission is false for a patron or a suspended account whatever is saved (see auth-and-permissions.test.ts).
      // InventoryPage gate: rejects without manage_inventory (including circulation/attendance-only), patron, and suspended staff with permission; allows active staff with manage_inventory
      const invEl = InventoryPage({ searchParams: Promise.resolve({}) });
      const invChildren = (invEl.props as { children: React.ReactElement[] }).children;
      expect(invEl.type).toBe(React.Fragment);
      const invSuspense = invChildren[1];
      expect(invSuspense.type).toBe(Suspense);
      const invChild = (invSuspense.props as { children: React.ReactElement }).children;
      const InvGate = invChild.type as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;

      mockGetMe.mockResolvedValueOnce({
        role: 'library_staff',
        profile: { status: 'ACTIVE', permissions: { manage_circulation: true, manage_attendance: true, manage_inventory: false } },
        hasPermission: () => false,
      });
      await expect(InvGate({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT:/dashboard');

      mockGetMe.mockResolvedValueOnce({
        role: 'patron',
        profile: { status: 'ACTIVE', permissions: { manage_inventory: true } },
        hasPermission: () => false,
      });
      await expect(InvGate({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT:/dashboard');

      mockGetMe.mockResolvedValueOnce({
        role: 'library_staff',
        profile: { status: 'SUSPENDED', permissions: { manage_inventory: true } },
        hasPermission: () => false,
      });
      await expect(InvGate({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT:/dashboard');

      mockGetMe.mockResolvedValueOnce({
        role: 'library_staff',
        profile: { status: 'ACTIVE', permissions: { manage_inventory: true } },
        hasPermission: () => true,
      });
      const allowedInv = await InvGate({ searchParams: Promise.resolve({}) });
      expect(allowedInv).toBeTruthy();

      // AddBookPage gate: rejects without manage_inventory, patron, and suspended staff with permission; allows active staff with manage_inventory and librarian
      const addEl = AddBookPage();
      const addSuspense = (addEl.props as { children: React.ReactElement }).children;
      const addChild = (addSuspense.props as { children: React.ReactElement }).children;
      const AddGate = addChild.type as () => Promise<React.ReactElement>;

      mockGetMe.mockResolvedValueOnce({
        role: 'library_staff',
        profile: { status: 'ACTIVE', permissions: { manage_circulation: true, manage_attendance: true, manage_inventory: false } },
      });
      await expect(AddGate()).rejects.toThrow('NEXT_REDIRECT:/dashboard');

      mockGetMe.mockResolvedValueOnce({
        role: 'patron',
        profile: { status: 'ACTIVE', permissions: { manage_inventory: true } },
      });
      await expect(AddGate()).rejects.toThrow('NEXT_REDIRECT:/dashboard');

      mockGetMe.mockResolvedValueOnce({
        role: 'library_staff',
        profile: { status: 'SUSPENDED', permissions: { manage_inventory: true } },
      });
      await expect(AddGate()).rejects.toThrow('NEXT_REDIRECT:/dashboard');

      mockGetMe.mockResolvedValueOnce({
        role: 'library_staff',
        profile: { status: 'ACTIVE', permissions: { manage_inventory: true } },
      });
      await expect(AddGate()).rejects.toThrow('NEXT_REDIRECT:/dashboard');

      mockGetMe.mockResolvedValueOnce({
        role: 'librarian',
        profile: { status: 'ACTIVE', permissions: {} },
      });
      const libAdd = await AddGate();
      expect(libAdd).toBeTruthy();
    });

    it('renders faculty profiles without an academic program and student profiles with one', async () => {
      const page = ProfilePage();
      const child = (page.props as { children: React.ReactElement }).children;
      const content = child.type as () => Promise<React.ReactElement>;
      for (const patron_type of ['faculty', 'student'] as const) {
        mockGetMe.mockResolvedValueOnce({ role: 'patron', profile: { role: 'patron', status: 'ACTIVE', patron_type, full_name: 'Reader' } });
        const rendered = await renderClient(await content());
        if (patron_type === 'faculty') expect(rendered.container).not.toHaveTextContent('Academic Program');
        else expect(rendered.container).toHaveTextContent('Academic Program');
        cleanupClients();
      }
    });

    it('gates standalone Inventory details and renders copy editing only for managers', async () => {
      const id = '20000000-0000-4000-8000-000000000042';
      const showBook = (bookId = id) => InventoryBookDetailPage({ params: Promise.resolve({ id: bookId }) });
      mockGetMe.mockResolvedValueOnce(null);
      await expect(showBook()).rejects.toThrow('NEXT_REDIRECT:/');

      for (const [role, status, manage_inventory] of [
        ['patron', 'ACTIVE', true],
        ['library_staff', 'ACTIVE', false],
        ['library_staff', 'SUSPENDED', true],
      ] as const) {
        mockGetMe.mockResolvedValueOnce({ role, profile: { status, permissions: { manage_inventory } }, hasPermission: () => false });
        await expect(showBook()).rejects.toThrow('NEXT_REDIRECT:/dashboard');
      }

      mockGetMe.mockResolvedValue({ role: 'librarian', profile: { status: 'ACTIVE' }, hasPermission: () => true });
      await expect(showBook('not-a-book-id')).rejects.toThrow('NEXT_NOT_FOUND');
      expect(mockGetBookAdminDetails).not.toHaveBeenCalled();
      mockGetBookAdminDetails.mockResolvedValueOnce({ book: null, copies: [], queue: [] });
      await expect(showBook()).rejects.toThrow('NEXT_NOT_FOUND');

      mockGetBookAdminDetails.mockResolvedValue({
        book: { id, title: 'Inventory title', author: 'Author', available_copies: 1, total_copies: 1 },
        copies: [{ id: 'copy-1', qr_string: 'QR-1', accession_number: 'ACC-1', status: 'AVAILABLE', reservation: null }],
        queue: [],
      });
      const manager = await renderClient(await showBook());
      expect(manager.container).toHaveTextContent('Inventory title');
      expect(manager.container.querySelector('[role="dialog"]')).toBeNull();
      expect(manager.container.querySelector('button[aria-label="Edit acquisition for ACC-1"]')).toBeVisible();
      expect(mockGetBookAdminDetails).toHaveBeenLastCalledWith(id);
      cleanupClients();

      mockGetMe.mockResolvedValueOnce({ role: 'library_staff', profile: { status: 'ACTIVE', permissions: { manage_inventory: true } }, hasPermission: () => true });
      const assistant = await renderClient(await showBook());
      expect(assistant.container).toHaveTextContent('ACC-1');
      expect(assistant.container.querySelector('button[aria-label="Edit acquisition for ACC-1"]')).toBeNull();
    });

    it('StudentCatalogPage resolves searchParams, defaults sortBy, and passes props to StudentCatalogClient', async () => {
      const skel = await renderClient(<CatalogSkeletonView />);
      expect(skel.container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
      cleanupClients();

      mockGetPublicBooksCached.mockResolvedValue({ books: [], total: 0, hasMore: false });
      mockGetCategoriesCached.mockResolvedValue([{ id: 'cat-1', name: 'Science' }]);
      mockGetMyReservations.mockResolvedValue([]);

      // Default params -> sortBy 'newest'
      const pageEl1 = StudentCatalogPage({ searchParams: Promise.resolve({}) });
      expect(pageEl1.type).toBe(Suspense);
      const loaderEl1 = (pageEl1.props as { children: React.ReactElement }).children;
      const Loader1 = loaderEl1.type as (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
      const clientEl1 = await Loader1({ searchParams: Promise.resolve({}) });
      expect(mockGetPublicBooksCached).toHaveBeenCalledWith('', '', '', false, 1, 24, 'newest');
      const r1 = await renderClient(
        <Suspense fallback={<div>Loading</div>}>{clientEl1}</Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(r1.container).toHaveTextContent('No matching books found');
      cleanupClients();

      // Search query -> sortBy 'relevance', plus category, available, page
      vi.clearAllMocks();
      mockGetPublicBooksCached.mockResolvedValue({ books: [], total: 0, hasMore: false });
      mockGetCategoriesCached.mockResolvedValue([]);
      mockGetMyReservations.mockResolvedValue([]);
      await Loader1({
        searchParams: Promise.resolve({
          q: 'clean',
          category: 'cat-1',
          section: 'Reference',
          available: 'true',
          page: '2',
          perPage: '48',
        }),
      });
      expect(mockGetPublicBooksCached).toHaveBeenCalledWith(
        'clean',
        'cat-1',
        'Reference',
        true,
        2,
        48,
        'relevance'
      );

      // Explicit sort overrides default
      await Loader1({
        searchParams: Promise.resolve({ q: 'clean', sort: 'title', perPage: '999' }),
      });
      expect(mockGetPublicBooksCached).toHaveBeenCalledWith(
        'clean',
        '',
        '',
        false,
        1,
        24,
        'title'
      );
    });

    it('changes Catalog page size, preserving filters and returning to the first page', async () => {
      mockSearchParams = new URLSearchParams('category=cat-1&available=true&page=2&perPage=12');
      const books = Array.from({ length: 12 }, (_, index) => ({
        id: `catalog-title-${index}`, title: `Catalog title ${index + 1}`, author: 'Author', available_copies: 1, total_copies: 1,
      }));
      const { container } = await renderClient(
        <Suspense fallback="Loading Catalog">
          <StudentCatalogClient
            booksPromise={Promise.resolve({ books, total: 65, hasMore: true })}
            categoriesPromise={Promise.resolve([{ id: 'cat-1', name: 'Science' }])}
            reservationsPromise={Promise.resolve([])}
          />
        </Suspense>
      );
      const sizeControl = container.querySelector('[aria-label="Items per page"]');
      expect(sizeControl).toHaveTextContent('12');
      expect(container).toHaveTextContent(/Showing\s*13-24\s*of\s*65/);
      await pressKey(sizeControl, 'Enter');
      await clickElement(Array.from(document.querySelectorAll('[role="option"]')).find((option) => option.textContent === '48'));
      expect(mockRouterReplace).toHaveBeenCalledWith('?category=cat-1&available=true&perPage=48', { scroll: false });
    });

    it('StudentBookDetailPage renders Book Details shell and forwards book/availability promises', async () => {
      const skel = await renderClient(<BookDetailSkeleton />);
      expect(skel.container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
      cleanupClients();

      const book: BookDetail = {
        id: '20000000-0000-4000-8000-000000000042',
        title: 'The Pragmatic Programmer',
        author: 'Andy Hunt',
        isbn: '9780135957059',
        available_copies: 2,
        total_copies: 3,
        section: 'CS',
        location: 'Floor 1',
        cover_url: null,
        categories: { name: 'Software' },
        tags: [],
      };
      mockGetPublicBookById.mockResolvedValueOnce(book);
      mockGetBookAvailabilityStatus.mockResolvedValueOnce({
        hasReservation: false,
        isReady: false,
        queuePosition: null,
        holdExpiresAt: null,
        nextAvailableDate: null,
        reservationId: null,
      });

      const pageEl = StudentBookDetailPage({ params: Promise.resolve({ id: '20000000-0000-4000-8000-000000000042' }) });
      const suspenseEl = (pageEl.props as { children: React.ReactElement }).children;
      const loaderEl = (suspenseEl.props as { children: React.ReactElement }).children;
      const LoaderFn = loaderEl.type as (p: { params: Promise<{ id: string }> }) => Promise<React.ReactElement>;
      const detailClientEl = await LoaderFn({ params: Promise.resolve({ id: '20000000-0000-4000-8000-000000000042' }) });

      expect(mockGetPublicBookById).toHaveBeenCalledWith('20000000-0000-4000-8000-000000000042');
      expect(mockGetBookAvailabilityStatus).toHaveBeenCalledWith('20000000-0000-4000-8000-000000000042');

      const { container } = await renderClient(
        <Suspense fallback={<div>Loading</div>}>{detailClientEl}</Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(container).toHaveTextContent('The Pragmatic Programmer');
      expect(container).toHaveTextContent('Andy Hunt');
    });

    it('StudentBookDetailPage shows not-found for a non-UUID id without querying the database', async () => {
      mockGetPublicBookById.mockClear();
      mockGetBookAvailabilityStatus.mockClear();
      const pageEl = StudentBookDetailPage({ params: Promise.resolve({ id: 'not-a-uuid' }) });
      const suspenseEl = (pageEl.props as { children: React.ReactElement }).children;
      const loaderEl = (suspenseEl.props as { children: React.ReactElement }).children;
      const LoaderFn = loaderEl.type as (p: { params: Promise<{ id: string }> }) => Promise<React.ReactElement>;

      await expect(LoaderFn({ params: Promise.resolve({ id: 'not-a-uuid' }) })).rejects.toThrow('NEXT_NOT_FOUND');
      await expect(LoaderFn({ params: Promise.resolve({ id: '123' }) })).rejects.toThrow('NEXT_NOT_FOUND');
      expect(mockGetPublicBookById).not.toHaveBeenCalled();
      expect(mockGetBookAvailabilityStatus).not.toHaveBeenCalled();
    });

    it('UsersPage redirects unauthenticated/non-staff users and loads directory for super_admin', async () => {
      const skel = await renderClient(<UsersSkeleton />);
      expect(skel.container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
      cleanupClients();

      // 1. Unauthenticated -> redirect('/')
      mockGetMe.mockResolvedValueOnce(null);
      const searchParams = Promise.resolve({});
      const directory = (UsersPage({ searchParams }).props as { children: React.ReactElement }).children;
      const loadDirectory = directory.type as (props: { searchParams: typeof searchParams }) => Promise<React.ReactElement>;
      await expect(loadDirectory({ searchParams })).rejects.toThrow('NEXT_REDIRECT:/');

      // 2. Student -> redirect('/dashboard')
      mockGetMe.mockResolvedValueOnce({ role: 'patron' });
      await expect(loadDirectory({ searchParams })).rejects.toThrow('NEXT_REDIRECT:/dashboard');
      expect(mockGetUsers).not.toHaveBeenCalled();

      // 3. Super admin -> calls getUsers and renders UsersContent
      mockGetMe.mockResolvedValueOnce({ role: 'super_admin' });
      mockGetUsers.mockResolvedValueOnce({
        users: [
          {
            id: 'u-10',
            name: 'Ana Reyes',
            email: 'ana@alabang.sti.edu.ph',
            role: 'patron',
            status: 'ACTIVE',
            department: 'BSIT',
            student_id: '2025-0010',
            avatarUrl: null,
            address: null,
            phone: null,
            joined: '2026-01-01',
            updatedAt: '2026-01-01',
          },
        ],
        total: 1,
      });

      const adminRender = await renderClient(await loadDirectory({ searchParams }));
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(mockGetUsers).toHaveBeenCalledWith({ tab: 'all', page: 1, pageSize: 12 });
      expect(adminRender.container).toHaveTextContent('Ana Reyes');
    });

    it.each(['super_admin', 'librarian'] as const)('opens Pending Review directly for %s', async (role) => {
      mockGetMe.mockResolvedValueOnce({ role });
      mockGetUsers.mockResolvedValueOnce({ users: [], total: 0 });
      const searchParams = Promise.resolve({ tab: 'review' });
      const directory = (UsersPage({ searchParams }).props as { children: React.ReactElement }).children;
      const loadDirectory = directory.type as (props: { searchParams: typeof searchParams }) => Promise<React.ReactElement>;
      const { container } = await renderClient(await loadDirectory({ searchParams }));
      expect(mockGetUsers).toHaveBeenCalledTimes(1);
      expect(mockGetUsers).toHaveBeenCalledWith({ tab: 'review', page: 1, pageSize: 12 });
      expect(findButtonByText(container, 'Pending Review')).toBeDefined();
    });
  });

  // ─── 9. Analytics Charts Clicks, Custom Date Range & Detail Modal ─────────

  describe('AnalyticsCharts, AnalyticsClient Custom Dates & AnalyticsDetailModal', () => {
    it('invokes chart onSelect callbacks when clicking LineChart, Pie, and Bar elements', async () => {
      const onTrendSelect = vi.fn();
      const onCategorySelect = vi.fn();
      const onBarSelect = vi.fn();

      const { container } = await renderClient(
        <div>
          <TrendChart
            title="Circulation"
            color="#111"
            onSelect={onTrendSelect}
            data={[{ label: 'Mon', count: 5, from: '2026-11-01', to: '2026-11-01' }]}
          />
          <CategoryPieChart
            title="Genres"
            onSelect={onCategorySelect}
            data={[{ name: 'History', value: 3 }]}
          />
          <PeakHoursBarChart
            title="Hours"
            color="#333"
            onSelect={onBarSelect}
            data={[{ hour: '10:00', count: 8 }]}
          />
        </div>
      );

      await clickElement(container.querySelector('[data-testid="recharts-line-chart"]'));
      expect(onTrendSelect).toHaveBeenCalledWith({
        label: 'Mon',
        count: 5,
        from: '2026-11-01',
        to: '2026-11-01',
      });

      await clickElement(container.querySelector('[data-testid="recharts-pie"]'));
      expect(onCategorySelect).toHaveBeenCalledWith('History');

      await clickElement(container.querySelector('[data-testid="recharts-bar"]'));
      expect(onBarSelect).toHaveBeenCalledWith('10:00');

      expect(container).toHaveTextContent('5 borrows');
      expect(container).toHaveTextContent('5 visits');
    });

    it('counts one borrow and one visit in the singular', async () => {
      tooltip.value = 1;
      try {
        const { container } = await renderClient(
          <div>
            <TrendChart title="Circulation" color="#111" data={[{ label: 'Mon', count: 1 }]} />
            <PeakHoursBarChart title="Hours" color="#333" onSelect={vi.fn()} data={[{ hour: '10:00', count: 1 }]} />
          </div>
        );
        const tips = Array.from(container.querySelectorAll('[data-testid="recharts-tooltip"]'), (tip) => tip.textContent);
        expect(tips).toEqual(['Mon1 borrow', 'Mon1 visit']);
        // Without a records view behind it, the trend chart does not promise one
        expect(container).not.toHaveTextContent('Select a point for details');
      } finally {
        tooltip.value = 5;
      }
    });

    it('validates custom date form, resets custom range, opens AnalyticsDetailModal from charts, and refreshes on realtime', async () => {
      const summary: AnalyticsSummary = {
        borrowingTrends: [{ label: 'Nov 1', count: 5, from: '2026-11-01', to: '2026-11-01' }],
        attendanceTrends: [{ label: 'Nov 1', count: 10 }],
        categoryDistribution: [{ name: 'Fiction', value: 5 }],
        peakHours: [{ hour: '10:00', count: 8 }],
        popularBooks: [],
      };
      mockGetAnalyticsSummary.mockResolvedValue(summary);
      mockGetAnalyticsDetail.mockResolvedValue({ rows: [], total: 0 });

      const statsPromise = Promise.resolve({
        activeBorrows: 4,
        pendingApprovals: 1,
        myActiveBorrows: 0,
        recentBooks: [],
        attendanceToday: 12,
        totalBooks: 100,
        totalUsers: 50,
      });

      const { container } = await renderClient(withLive(
        <Suspense fallback={<div>Loading</div>}>
          <AnalyticsClient statsPromise={statsPromise} role="super_admin" />
        </Suspense>
      ));
      await act(async () => {
        await Promise.resolve();
      });

      // Open custom date form and test invalid date order
      const details = container.querySelector('details') as HTMLDetailsElement;
      details.open = true;
      const fromInput = details.querySelector('input[name="from"]') as HTMLInputElement;
      const toInput = details.querySelector('input[name="to"]') as HTMLInputElement;

      await typeIntoInput(fromInput, '2026-11-10');
      await typeIntoInput(toInput, '2026-11-05');
      await submitForm(details.querySelector('form'));
      expect(container.querySelector('[role="alert"]')).toHaveTextContent(
        'Choose valid dates in order, within one year.'
      );

      // Submit valid custom date range
      await typeIntoInput(fromInput, '2026-11-01');
      await typeIntoInput(toInput, '2026-11-10');
      await submitForm(details.querySelector('form'));
      expect(container).toHaveTextContent('2026-11-01 – 2026-11-10');
      expect(mockGetAnalyticsSummary).toHaveBeenCalledWith('30d', {
        from: '2026-11-01',
        to: '2026-11-10',
      });

      // Reset custom range from the period picker
      await clickElement(details.querySelector('summary'));
      await clickElement(findButtonByText(container, '30 Days'));
      expect(container).not.toHaveTextContent('2026-11-01 – 2026-11-10');

      // Clicking peak hours bar opens AnalyticsDetailModal
      await clickElement(container.querySelector('[data-testid="recharts-bar"]'));
      await act(async () => {
        await Promise.resolve();
      });
      expect(document.body).toHaveTextContent('Visits at 10:00');
      expect(mockGetAnalyticsDetail).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'hour', key: '10:00' }),
        1
      );

      // Trigger realtime callback with fake timers
      vi.useFakeTimers();
      const beforeCount = mockGetAnalyticsSummary.mock.calls.length;
      await deliverLive('borrowing_records');
      await act(async () => {
        vi.advanceTimersByTime(800);
      });
      vi.useRealTimers();
      expect(mockGetAnalyticsSummary.mock.calls.length).toBeGreaterThan(beforeCount);
    });

    it('AnalyticsDetailModal handles loading, error retry, empty state, book/borrower drilldown, and pagination', async () => {
      const onClose = vi.fn();
      const selection = {
        kind: 'genre' as const,
        key: 'Fiction',
        title: 'Fiction borrowings',
        from: '2026-11-01',
        to: '2026-11-14',
      };

      // 1. Rejection -> error alert + Retry
      mockGetAnalyticsDetail.mockRejectedValueOnce(new Error('Network down'));
      await renderClient(<AnalyticsDetailModal selection={selection} onClose={onClose} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(document.body.querySelector('[role="alert"]')).toHaveTextContent(
        'Records could not be loaded.'
      );

      // 2. Retry succeeds with 25 records (page 1 has book + borrower and visit-only row)
      mockGetAnalyticsDetail.mockResolvedValueOnce({
        total: 25,
        rows: [
          {
            id: 'r-1',
            occurred_at: '2026-11-10T09:00:00Z',
            borrower_id: 'stu-1',
            borrower_name: 'Maria Clara',
            email: 'maria@alabang.sti.edu.ph',
            student_id: '2024-0001',
            book_id: 'book-1',
            book_title: 'Noli Me Tangere',
            status: 'CHECKED_OUT',
          },
          {
            id: 'r-2',
            occurred_at: '2026-11-10T10:00:00Z',
            borrower_id: null,
            borrower_name: null,
            email: null,
            student_id: null,
            book_id: null,
            book_title: null,
            status: 'VISIT_COMPLETED',
          },
        ],
      });
      mockGetBookPublicDetails.mockResolvedValueOnce({
        book: {
          id: 'book-1',
          title: 'Noli Me Tangere',
          author: 'Jose Rizal',
          isbn: '9780143039693',
          available_copies: 1,
          total_copies: 2,
          categories: { name: 'Fiction' },
          tags: [],
        },
        availability: {
          hasReservation: false,
          isReady: false,
          queuePosition: null,
          holdExpiresAt: null,
          nextAvailableDate: null,
          reservationId: null,
        },
      });

      await clickElement(findButtonByText(document.body, 'Retry'));
      await act(async () => {
        await Promise.resolve();
      });

      expect(document.body).toHaveTextContent('25 records');
      expect(document.body).toHaveTextContent('Noli Me Tangere');
      expect(document.body).toHaveTextContent('Library visit');
      expect(document.body).toHaveTextContent('Unavailable borrower');
      expect(document.body).toHaveTextContent('Page 1 of 2');

      // Open borrower modal
      await clickElement(findButtonByText(document.body, 'Maria Clara'));
      expect(document.body).toHaveTextContent('maria@alabang.sti.edu.ph');

      // Open book modal (read_only -> getBookPublicDetails)
      await clickElement(findButtonByText(document.body, 'Noli Me Tangere'));
      expect(mockGetBookPublicDetails).toHaveBeenCalledWith('book-1');

      // Paginate to Next page (returns empty rows) and then Previous page
      mockGetAnalyticsDetail.mockResolvedValueOnce({ total: 25, rows: [] });
      await clickElement(document.body.querySelector('button[aria-label="Next page"]'));
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockGetAnalyticsDetail).toHaveBeenLastCalledWith(selection, 2);
      expect(document.body).toHaveTextContent('No records for this selection.');
      expect(document.body).toHaveTextContent('Page 2 of 2');

      mockGetAnalyticsDetail.mockResolvedValueOnce({ total: 25, rows: [] });
      await clickElement(document.body.querySelector('button[aria-label="Previous page"]'));
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockGetAnalyticsDetail).toHaveBeenLastCalledWith(selection, 1);
    });
  });

  // ─── 10. Attendance Staff & Personal Views ────────────────────────────────

  describe('Attendance screens', () => {
    const makeRecord = (
      id: string,
      name: string,
      studentId: string,
      checkedOut = false
    ): AttendanceRecord => ({
      id,
      user_id: `u-${id}`,
      check_in_at: '2026-11-14T08:00:00.000Z',
      check_out_at: checkedOut ? '2026-11-14T10:00:00.000Z' : null,
      profiles: {
        full_name: name,
        student_id: studentId,
      },
    });

    it('shows staff history by default and supports search, recording, paging through older records, and camera flows', async () => {
      const maria = makeRecord('2', 'Maria Santos', '2024-0002', true);
      const allRecords = Array.from({ length: 301 }, (_, i) =>
        makeRecord(`a-${i}`, `Patron ${i}`, `2024-${1000 + i}`, i % 2 === 0)
      );

      mockGetAttendanceHistoryPage.mockImplementation(async ({ page, search }: { page: number; search?: string }) =>
        attendancePage(search === 'Maria' ? [maria] : allRecords, page));

      const { container } = await renderClient(withLive(<StaffAttendance initialHistory={attendancePage(allRecords)} />));

      expect(container).toHaveTextContent('Patron 0');
      expect(container).toHaveTextContent('Still in library');
      expect(container).not.toHaveTextContent('closed today');

      // Search the complete history through the server.
      const searchInput = container.querySelector(
        'input[aria-label="Search attendance by patron name or ID"]'
      ) as HTMLInputElement;
      vi.useFakeTimers();
      await typeIntoInput(searchInput, 'Maria');
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      vi.useRealTimers();
      expect(container).toHaveTextContent('Maria Santos');
      expect(container).not.toHaveTextContent('Patron 0');
      await typeIntoInput(searchInput, '');
      expect(container).toHaveTextContent('Patron 0');

      // Manual card entry: success IN, error result, and rejection
      mockRecordAttendanceByCard.mockResolvedValueOnce({
        success: true,
        data: {
          status: 'IN',
          outcome: 'CHECKED_IN',
          userId: 'stu-9',
          userName: 'Pedro Reyes',
          recordedAt: '2026-11-14T09:00:00.000Z',
          message: 'Checked in Pedro Reyes',
          description: 'Timed in successfully.',
        },
      });
      const cardInput = container.querySelector('#attendance-card-id') as HTMLInputElement;
      await typeIntoInput(cardInput, 'LC-9001');
      await submitForm(container.querySelector('form[aria-label="Log attendance"]') as HTMLFormElement);
      expect(mockRecordAttendanceByCard).toHaveBeenCalledWith({
        cardNumber: 'LC-9001',
        mode: 'in',
        isManual: true,
      });
      expect(mockPlayScanCue).toHaveBeenCalledWith('success');
      // The inline banner carries the outcome; no duplicate toast.
      expect(container.querySelector('[aria-label="Attendance controls"] [role="status"], [aria-label="Attendance controls"] [role="alert"]')).toHaveTextContent('Checked in Pedro Reyes');
      expect(mockToastSuccess).not.toHaveBeenCalled();
      expect(cardInput.value).toBe('');

      mockRecordAttendanceByCard.mockResolvedValueOnce({
        success: false,
        error: 'Unknown card ID',
      });
      await typeIntoInput(cardInput, 'BAD-CARD');
      await submitForm(container.querySelector('form[aria-label="Log attendance"]') as HTMLFormElement);
      expect(mockPlayScanCue).toHaveBeenCalledWith('error');
      expect(container.querySelector('[aria-label="Attendance controls"] [role="alert"]')).toHaveTextContent('Unknown card ID');
      expect(mockToastError).not.toHaveBeenCalled();

      mockRecordAttendanceByCard.mockRejectedValueOnce(new Error('Network error'));
      await typeIntoInput(cardInput, 'ERR-CARD');
      await submitForm(container.querySelector('form[aria-label="Log attendance"]') as HTMLFormElement);
      expect(container.querySelector('[aria-label="Attendance controls"] [role="alert"]')).toHaveTextContent('Could not verify this entry');
      expect(mockToastError).not.toHaveBeenCalled();

      const pageInput = container.querySelector<HTMLInputElement>('input[aria-label="Go to page, 1 to 31"]');
      await typeIntoInput(pageInput, '30');
      await pressKey(pageInput, 'Enter');
      await clickElement(container.querySelector('[aria-label="Next page"]'));
      expect(mockGetAttendanceHistoryPage).toHaveBeenLastCalledWith({ page: 31 });
      expect(container).toHaveTextContent('Showing 301-301 of 301');
      expect(container).toHaveTextContent('Patron 300');
      expect(container.querySelector('[aria-label="Next page"]')).toBeDisabled();
      expect(findButtonByText(container, 'Load older records')).toBeUndefined();

      vi.useFakeTimers();
      mockGetAttendanceHistoryPage.mockResolvedValueOnce(attendancePage([makeRecord('s-1', 'Searched User', '2024-7777', true)]));
      await typeIntoInput(searchInput, 'Searched');
      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      vi.useRealTimers();
      expect(mockGetAttendanceHistoryPage).toHaveBeenLastCalledWith({
        page: 1,
        search: 'Searched',
      });
      expect(container).toHaveTextContent('Searched User');

      // Open camera scanner modal -> Discard & Register Check-Out + cameraIssue/cameraOpen states
      mockScannerRef.isInitializing = true;
      await clickElement(container.querySelector('button[aria-haspopup="dialog"]'));
      expect(document.body).toHaveTextContent('Gate Attendance Scanner');
      expect(document.body).toHaveTextContent('Starting camera…');
      mockScannerRef.isInitializing = false;
      mockScannerRef.cameraIssue = 'Camera permission denied';
      await clickElement(findButtonByText(document.body, 'Check-Out'));
      await clickElement(findButtonByText(document.body, 'Check-In'));
      expect(document.body).not.toHaveTextContent('Starting camera…');
      expect(document.body).toHaveTextContent('Camera permission denied');
      await clickElement(findButtonByText(document.body, 'Retry camera'));
      expect(mockScannerStart).toHaveBeenCalled();

      // Switch to Check-Out mode inside the scanner
      const scannerModeGroup = document.body.querySelector('[aria-label="Scanner attendance mode"]')!;
      await clickElement(findButtonByText(scannerModeGroup, 'Check-Out'));

      // Scan a card -> Discard it -> Scan again -> Register Check-Out
      await act(async () => {
        await mockScannerRef.onScan('LC-SCAN-1');
      });
      expect(document.body).toHaveTextContent('LC-SCAN-1');
      await clickElement(findButtonByText(document.body, 'Discard'));
      expect(document.body).not.toHaveTextContent('LC-SCAN-1');

      await act(async () => {
        await mockScannerRef.onScan('LC-SCAN-2');
      });
      mockRecordAttendanceByCard.mockResolvedValueOnce({
        success: true,
        data: {
          status: 'OUT',
          outcome: 'CHECKED_OUT',
          userId: 'stu-10',
          userName: 'Elena Cruz',
          recordedAt: '2026-11-14T11:30:00.000Z',
          message: 'Checked out Elena Cruz',
          description: 'Timed out successfully.',
        },
      });
      await clickElement(findButtonByText(document.body, 'Register Check-Out'));
      expect(mockRecordAttendanceByCard).toHaveBeenCalledWith({
        cardNumber: 'LC-SCAN-2',
        mode: 'out',
        isManual: false,
      });
      expect(document.body).toHaveTextContent('Elena Cruz');

      // Trigger realtime update
      mockGetAttendanceHistoryPage.mockClear();
      await deliverLive('attendance');
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 350));
      });
      expect(mockGetAttendanceHistoryPage).toHaveBeenCalledExactlyOnceWith({ page: 1, search: 'Searched' });
    });

    it('renders camera controls when cameraOpen is true and renders the personal view', async () => {
      mockScannerRef.cameraOpen = true;
      mockScannerRef.hasMultipleCameras = true;

      const staffRender = await renderClient(withLive(<StaffAttendance initialHistory={attendancePage()} />));

      await clickElement(staffRender.container.querySelector('button[aria-haspopup="dialog"]'));
      await clickElement(document.body.querySelector('button[aria-label="Switch camera"]'));
      expect(mockScannerSwitch).toHaveBeenCalledTimes(1);
      await clickElement(findButtonByText(document.body, 'Stop camera'));
      expect(mockScannerStop).toHaveBeenCalled();
      cleanupClients();

      // Personal student view with pagination & records
      const personalRecords = Array.from({ length: 12 }, (_, i) =>
        makeRecord(`p-${i}`, 'Student Self', '2024-0001', i > 0)
      );
      const personalRender = await renderClient(withLive(<PersonalAttendance records={personalRecords} />));
      expect(personalRender.container).toHaveTextContent('All-Time History');
      expect(personalRender.container).toHaveTextContent('Still in library');
      expect(personalRender.container).toHaveTextContent('Showing 1-10 of 12');

      // A live change reloads the page data; the screen asks for nothing itself.
      mockRouterRefresh.mockClear();
      await deliverLive('attendance');
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 800));
      });
      expect(mockRouterRefresh).toHaveBeenCalledOnce();
      expect(mockGetMyAttendance).not.toHaveBeenCalled();
    });
  });

  // ─── 11. StudentCatalogClient & StudentBookDetailClient Uncovered Paths ───

  describe('StudentCatalogClient & StudentBookDetailClient Edge Paths', () => {
    it('supports debounced typing, clear search button, category dropdown toggle/clear, Reset button, and realtime refresh', async () => {
      const books: Book[] = [
        {
          id: 'sb-2',
          title: 'Pragmatic Thinking',
          author: 'Andy Hunt',
          isbn: '9781934356050',
          available_copies: 1,
          total_copies: 1,
          tags: [],
          section: 'CS',
          location: 'Floor 1',
          is_active: true,
        },
      ];
      const categories: Category[] = [
        { id: 'cat-1', name: 'Computer Science' },
        { id: 'cat-2', name: 'Literature' },
      ];

      mockSearchParams = new URLSearchParams('category=cat-1');
      const { container } = await renderClient(withLive(
        <Suspense fallback={<div>Loading</div>}>
          <StudentCatalogClient
            booksPromise={Promise.resolve({ books, total: 20, hasMore: true })}
            categoriesPromise={Promise.resolve(categories)}
            reservationsPromise={Promise.resolve([])}
          />
        </Suspense>
      ));
      await act(async () => {
        await Promise.resolve();
      });

      // Category label displays single selected category name
      expect(container).toHaveTextContent('Computer Science');

      // Debounced search typing -> calls router.replace
      vi.useFakeTimers();
      const searchInput = container.querySelector('input[aria-label="Search the catalog"]') as HTMLInputElement;
      await typeIntoInput(searchInput, 'Pragmatic');
      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      vi.useRealTimers();
      expect(mockRouterReplace).toHaveBeenCalledWith('?category=cat-1&q=Pragmatic', { scroll: false });

      // Clear search (X button)
      await clickElement(container.querySelector('button[aria-label="Clear search"]'));
      expect(searchInput.value).toBe('');

      // Reset button clears active filters
      await clickElement(findButtonByText(container, 'Reset'));
      expect(mockRouterReplace).toHaveBeenCalledWith('?', { scroll: false });

      // Realtime subscription triggers router.refresh after debounce
      vi.useFakeTimers();
      await deliverLive('books');
      await act(async () => {
        vi.advanceTimersByTime(800);
      });
      vi.useRealTimers();
      expect(mockRouterRefresh).toHaveBeenCalled();
    });

    it('supports Cards/Table toggle and persists/restores catalogView preference on StudentCatalogClient, and redirects /login', async () => {
      expect(() => LoginRedirectPage()).toThrow('NEXT_REDIRECT:/');

      const fetchMock = vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ ok: true, preferences: { catalogView: 'table' } }), { status: 200 })
        )
      );
      vi.stubGlobal('fetch', fetchMock);

      const books: Book[] = [
        {
          id: 'sb-tbl-1',
          title: 'Designing Data-Intensive Applications',
          author: 'Martin Kleppmann',
          isbn: '9781449373320',
          category_id: 'cat-1',
          categories: { name: 'Computer Science' },
          available_copies: 2,
          total_copies: 3,
          tags: ['Systems'],
          section: 'CS',
          location: 'Floor 2',
          is_active: true,
        },
      ];
      const categories: Category[] = [{ id: 'cat-1', name: 'Computer Science' }];

      // 1. Clicking Table updates URL and persists catalogView
      mockSearchParams = new URLSearchParams('');
      const { container } = await renderClient(
        <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="patron">
          <Suspense fallback={<div>Loading</div>}>
            <StudentCatalogClient
              booksPromise={Promise.resolve({ books, total: 1, hasMore: false })}
              categoriesPromise={Promise.resolve(categories)}
              reservationsPromise={Promise.resolve([])}
            />
          </Suspense>
        </PreferencesProvider>
      );
      await act(async () => {
        await Promise.resolve();
      });

      const tableBtn = findButtonByText(container, 'Table');
      expect(tableBtn).toHaveAttribute('aria-pressed', 'false');
      const previousUrl = window.location.href;
      window.history.replaceState(null, '', '/student-catalog?available=true&page=2#results');
      try {
        await clickElement(tableBtn);
        expect(window.location.search).toBe('?available=true&page=2&view=table');
        expect(window.location.hash).toBe('#results');
        expect(mockRouterReplace).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState(null, '', previousUrl);
      }
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/ui-preferences',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ catalogView: 'table' }),
        })
      );

      // 2. Returning to Catalog without ?view= restores table from saved preference
      cleanupClients();
      mockSearchParams = new URLSearchParams('');
      const tableRender = await renderClient(
        <PreferencesProvider initialPreferences={{ catalogView: 'table' }} initialRole="patron">
          <Suspense fallback={<div>Loading</div>}>
            <StudentCatalogClient
              booksPromise={Promise.resolve({ books, total: 1, hasMore: false })}
              categoriesPromise={Promise.resolve(categories)}
              reservationsPromise={Promise.resolve([{ status: 'READY', queue_position: 1, books: { id: 'sb-tbl-1' } }])}
            />
          </Suspense>
        </PreferencesProvider>
      );
      await act(async () => {
        await Promise.resolve();
      });

      const table = tableRender.container.querySelector('table');
      expect(table).not.toBeNull();
      expect(table).toHaveTextContent('Designing Data-Intensive Applications');
      expect(table).toHaveTextContent('Martin Kleppmann');
      expect(table).toHaveTextContent('9781449373320');
      expect(table).toHaveTextContent('Computer Science');
      expect(table).toHaveTextContent('2 / 3');
      expect(table).toHaveTextContent('Ready');
    });

    it('StudentBookDetailClient renders queue badge, nextAvailableDate hint, image fallback, and cancel error toast', async () => {
      const book: BookDetail = {
        id: 'sb-12',
        title: 'Operating Systems',
        author: 'Silberschatz',
        isbn: '9781118063330',
        available_copies: 0,
        total_copies: 1,
        section: 'Tech',
        location: 'Floor 3',
        cover_url: 'https://example.com/broken.jpg',
        categories: { name: 'Systems' },
        tags: ['OS'],
      };
      const availability: AvailabilityStatus = {
        hasReservation: false,
        reservationId: null,
        isReady: false,
        queuePosition: null,
        holdExpiresAt: null,
        nextAvailableDate: '2026-11-25T12:00:00Z',
      };

      const { container } = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <StudentBookDetailClient
            id="sb-12"
            bookPromise={Promise.resolve(book)}
            availabilityPromise={Promise.resolve(availability)}
          />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(container).toHaveTextContent(/Expected return Nov.*25/i);

      // Cover image onError falls back to default cover
      const img = container.querySelector('img') as HTMLImageElement;
      expect(img.getAttribute('src')).toBe('https://example.com/broken.jpg');
      await act(async () => {
        img.dispatchEvent(new Event('error'));
      });
      expect(container.querySelector('img')).toHaveAttribute('src', '/images/default-book-cover.webp');

      // Queue reservation state + cancel error toast
      cleanupClients();
      mockCancelReservation.mockRejectedValueOnce(new Error('Cancel failed'));
      const queuedRender = await renderClient(
        <Suspense fallback={<div>Loading</div>}>
          <StudentBookDetailClient
            id="sb-13"
            bookPromise={Promise.resolve(book)}
            availabilityPromise={Promise.resolve({
              hasReservation: true,
              reservationId: 'res-13',
              isReady: false,
              queuePosition: 3,
              holdExpiresAt: null,
              nextAvailableDate: null,
            })}
          />
        </Suspense>
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(queuedRender.container).toHaveTextContent('Queue position #3');

      await clickElement(findButtonByText(queuedRender.container, 'Cancel Reservation'));
      await clickElement(findButtonByText(document.body, 'Yes, Cancel'));
      expect(mockToastError).toHaveBeenCalledWith('Cancel failed', { id: 'reservation-toast' });
    });
  });

  describe('System Configuration page', () => {
    type Result = { data: unknown; error: unknown };
    const openPage = async (role: string | null, results: { settings?: Result; categories?: Result } = {}) => {
      const answers: Record<string, Result> = {
        system_settings: results.settings ?? { data: [{ key: 'library_closing_time', value: '18:30' }], error: null },
        categories: results.categories ?? { data: [{ id: 'c1', name: 'Science', slug: 'science', is_active: true }], error: null },
      };
      const from = vi.fn((table: string) => ({
        select: () => Object.assign(Promise.resolve(answers[table]), { order: async () => answers[table] }),
      }));
      mockGetMe.mockResolvedValue(role && { role, supabase: { from } });
      const content = (PoliciesPage().props as { children: React.ReactElement }).children;
      const element = (content.type as (props: object) => Promise<React.ReactElement>)({});
      return { from, element };
    };

    it.each([['patron', '/dashboard'], ['library_staff', '/dashboard'], [null, '/']])('sends %s to %s without reading any setting', async (role, target) => {
      const { from, element } = await openPage(role);
      await expect(element).rejects.toThrow(`NEXT_REDIRECT:${target}`);
      expect(from).not.toHaveBeenCalled();
    });

    it('shows a librarian the saved settings, without the lifecycle tools', async () => {
      const { container } = await renderClient(await (await openPage('librarian')).element);
      expect(container.querySelector('input[aria-label="Library Closing Time"]')).toHaveValue('18:30');
      expect(findButtonByText(container, 'Lifecycle')).toBeUndefined();
    });

    it('fails instead of showing the defaults as if they were saved', async () => {
      const failed = { data: null, error: new Error('database is down') };
      await expect((await openPage('super_admin', { settings: failed })).element).rejects.toThrow('database is down');
      await expect((await openPage('super_admin', { categories: failed })).element).rejects.toThrow('database is down');
    });
  });
});
