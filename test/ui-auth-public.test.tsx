import * as React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  renderClient,
  cleanupClients,
  clickElement,
} from './helpers/render';

// --- External boundary mocks ---
const mockRouterPush = vi.fn();
const mockRouterRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    refresh: mockRouterRefresh,
  }),
  useSearchParams: () => new URLSearchParams(''),
  usePathname: () => '/',
  redirect: vi.fn(),
}));

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    onError,
    className,
    unoptimized,
  }: {
    src: string;
    alt?: string;
    onError?: () => void;
    className?: string;
    unoptimized?: boolean;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt ?? ''}
      data-unoptimized={unoptimized ? 'true' : undefined}
      onError={onError}
      className={className}
    />
  ),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
  },
}));

const mockCreateBrowserClient = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => mockCreateBrowserClient(),
}));

const mockCreateServerClient = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => mockCreateServerClient(),
}));

const mockGetMe = vi.fn();
vi.mock('@/lib/auth-helpers', () => ({
  getMe: () => mockGetMe(),
}));

const mockGetPublicBookById = vi.fn();
vi.mock('@/lib/actions/public-catalog', () => ({
  getPublicBookById: (...args: unknown[]) => mockGetPublicBookById(...args),
}));

// Components & pages under test
import AuthErrorPage from '@/app/(auth)/error/page';
import PublicBookDetailPage from '@/app/(public)/book/[id]/page';
import { PublicBookCover } from '@/components/public/PublicBookCover';
import { Hero } from '@/components/hero';
import Home from '@/app/page';
import DemoPage from '@/app/demo/page';
import nextConfig from '../next.config';

if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

if (typeof globalThis.IntersectionObserver === 'undefined') {
  globalThis.IntersectionObserver = class IntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
    root = null;
    rootMargin = '';
    thresholds = [];
  } as unknown as typeof IntersectionObserver;
}

describe('B8 — Auth, Landing & Public Pages UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateBrowserClient.mockReturnValue({
      auth: {
        resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
        updateUser: vi.fn().mockResolvedValue({ error: null }),
        signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
      },
    });
    mockCreateServerClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
      },
    });
    mockGetMe.mockResolvedValue(null);
  });

  afterEach(() => {
    cleanupClients();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('opens /demo directly and submits the selected account without a code', async () => {
    vi.stubEnv('DEMO_PASSWORD', 'test-demo-password');
    vi.stubEnv('DEMO_SITE_ORIGIN', '');
    const demoRequest = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', demoRequest);
    try {
      const { container } = await renderClient(<DemoPage />);
      const choices = [...container.querySelectorAll('button')];
      expect(container.querySelector('h1')).toHaveTextContent('Quick Demo Access');
      expect(container).not.toHaveTextContent('Sign in with Microsoft');
      expect(choices.map((button) => button.textContent)).toEqual([
        'Super Admin', 'Librarian', 'Library Staff', 'Patron',
      ]);
      expect(container.querySelector('input')).toBeNull();
      await clickElement(choices[3]);
      expect(demoRequest).toHaveBeenCalledWith('/api/demo-login', expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'demo.bautista.20220271@alabang.sti.edu.ph' }),
      }));
      expect(mockRouterPush).toHaveBeenCalledWith('/dashboard');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('submits all demo roles to the isolated site from /demo', async () => {
    const origin = 'https://demo.example.com';
    vi.stubEnv('DEMO_SITE_ORIGIN', origin);
    const { container } = await renderClient(<DemoPage />);
    const policies = (await nextConfig.headers!()).map(({ source, headers }) => [
      source,
      headers.find(({ key }) => key === 'Content-Security-Policy')?.value,
    ]);
    expect(policies).toEqual([
      ['/(.*)', expect.stringContaining("form-action 'self';")],
      ['/demo', expect.stringContaining(`form-action 'self' ${origin};`)],
    ]);
    expect(container.querySelector('input')).toBeNull();
    const form = container.querySelector('form');
    expect(form).toHaveAttribute('action', 'https://demo.example.com/api/demo-login');
    expect(form).toHaveAttribute('method', 'post');
    const buttons = [...form!.querySelectorAll('button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['Super Admin', 'Librarian', 'Library Staff', 'Patron']);
    expect(buttons.every((button) => button.name === 'email' && button.type === 'submit')).toBe(true);
  });

  it('shows the disabled state when demo login is unconfigured', async () => {
    vi.stubEnv('DEMO_PASSWORD', '');
    vi.stubEnv('DEMO_SITE_ORIGIN', '');
    vi.stubEnv('LUMINA_LOCAL_DEMO', '');
    const { container } = await renderClient(<DemoPage />);
    expect(container).toHaveTextContent('Demo sign-in is unavailable.');
    expect(container.querySelector('button')).toBeNull();
  });

  it('reports a demo sign-in failure and lets the visitor retry', async () => {
    vi.stubEnv('DEMO_PASSWORD', 'test-demo-password');
    vi.stubEnv('DEMO_SITE_ORIGIN', '');
    vi.stubGlobal('fetch', vi.fn(async () =>
      Response.json({ error: 'Demo sign-in is unavailable.' }, { status: 401 })
    ));
    try {
      const { container } = await renderClient(<DemoPage />);
      const first = container.querySelector('button')!;
      await clickElement(first);
      expect(mockToastError).toHaveBeenCalledWith('Demo sign-in is unavailable.');
      expect(mockRouterPush).not.toHaveBeenCalled();
      expect(first).toBeEnabled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('/error uses AuthPageShell and derives dynamic subtitle per error code', async () => {
    const generic = await renderClient(
      <AuthErrorPage searchParams={Promise.resolve({})} />
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(generic.container).toHaveTextContent('Lumina LMS');
    expect(generic.container).toHaveTextContent('© 2026 Lumina LMS');
    expect(generic.container).toHaveTextContent('An unexpected sign-in error occurred.');
    expect(generic.container.textContent).not.toContain('Lumina LMS Security Protocol');
    generic.unmount();

    const restricted = await renderClient(
      <AuthErrorPage searchParams={Promise.resolve({ error: 'restricted_access' })} />
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(restricted.container).toHaveTextContent('Access is restricted to STI College Alabang accounts.');
  });

  it('/book/[id] renders left-aligned Back to Library, Sign in to Reserve CTA, and cover fallback', async () => {
    mockGetPublicBookById.mockResolvedValue({
      id: 'b-1',
      title: 'Refactoring',
      author: 'Martin Fowler',
      isbn: '9780134757599',
      available_copies: 2,
      section: 'CS-B',
      location: 'Shelf 4',
      cover_url: 'https://example.com/broken-cover.jpg',
      categories: { name: 'Computer Science' },
      tags: ['Engineering'],
    });

    const { container } = await renderClient(
      <PublicBookDetailPage params={Promise.resolve({ id: 'b-1' })} />
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    const backLink = container.querySelector('a[href="/"]') as HTMLAnchorElement;
    expect(backLink).toHaveTextContent('Back to Library');
    expect(backLink.className).toContain('inline-flex');
    expect(backLink.className).not.toMatch(/(^|\s)flex(\s|$)/);

    const reserveCta = Array.from(container.querySelectorAll('a[href="/"]')).find((a) =>
      a.textContent?.includes('Sign in to Reserve')
    );
    expect(reserveCta).toBeDefined();

    const img = container.querySelector('img') as HTMLImageElement;
    expect(img).toHaveAttribute('data-unoptimized', 'true');
    expect(img).toHaveAttribute('src', 'https://example.com/broken-cover.jpg');

    await act(async () => {
      img.dispatchEvent(new Event('error'));
    });
    expect(img).toHaveAttribute('src', '/images/default-book-cover.png');

    await act(async () => {
      img.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('Refactoring');
  });

  it('PublicBookCover falls back cleanly when src is null and default cover errors', async () => {
    const { container } = await renderClient(<PublicBookCover src={null} title="SICP" />);
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img).toHaveAttribute('src', '/images/default-book-cover.png');
    await act(async () => {
      img.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('SICP');
  });

  it.each([
    ['server demo password', 'DEMO_PASSWORD', 'test-demo-password'],
    ['isolated demo site', 'DEMO_SITE_ORIGIN', 'https://demo.example.com'],
  ])('Home landing keeps only normal sign-in with a configured %s', async (_mode, key, value) => {
    vi.stubEnv(key, value);
    mockGetMe.mockResolvedValue(null);
    const { container } = await renderClient(await Home());
    expect(container).toHaveTextContent('Sign in with Microsoft');
    expect(container).not.toHaveTextContent('Quick Demo Access');
    expect(container.querySelector('a[href="/demo"]')).toBeNull();
    for (const label of ['Super Admin', 'Librarian', 'Library Staff', 'Patron']) {
      const btn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === label
      );
      expect(btn).toBeUndefined();
    }
    expect(container).toHaveTextContent('My Borrowing');
  });

  it('Home landing describes the catalog and borrowing rules the system has now', async () => {
    mockGetMe.mockResolvedValue(null);
    const { container } = await renderClient(await Home());
    const steps = Array.from(container.querySelectorAll('[aria-labelledby="how-borrowing-works"] li')).map((li) => li.textContent ?? '');
    expect(steps).toHaveLength(3);
    // The register has no ISBNs, so the page must not send patrons looking for one.
    expect(container.querySelector('main')).not.toHaveTextContent('author or ISBN');
    expect(steps[0]).toContain('publisher or call number, or filter by section');
    expect(steps[0]).toContain('shelf, if recorded');
    expect(steps[1]).toContain('Join Waitlist');
    expect(steps[2]).toContain('Staff scan your card and the QR label on the book');
    const answers = Array.from(container.querySelectorAll('#before-you-sign-in dt')).map((dt) => dt.textContent);
    expect(answers).toEqual([
      'Which account do I use?',
      'Can I reserve books right after my first sign-in?',
      'Where do I check a reservation or a due date?',
      "Why can't I reserve a book?",
    ]);
    expect(container).toHaveTextContent('Overdue or lost books and unpaid fines block new reservations and borrowing');
  });

  it('Home redirects signed-in users to /dashboard except blocked patrons; blocked staff still go in', async () => {
    const { redirect } = await import('next/navigation');
    const cases = [
      { role: 'patron', status: 'ACTIVE', redirects: true },
      { role: 'patron', status: 'SUSPENDED', redirects: false },
      { role: 'librarian', status: 'SUSPENDED', redirects: true },
      { role: 'library_staff', status: 'SUSPENDED', redirects: true },
    ];
    for (const c of cases) {
      vi.mocked(redirect).mockClear();
      mockGetMe.mockResolvedValue({
        user: { id: 'u-1' },
        role: c.role,
        profile: { id: 'u-1', role: c.role, status: c.status, onboarding_completed: true },
      });
      await Home();
      if (c.redirects) expect(redirect).toHaveBeenCalledWith('/dashboard');
      else expect(redirect).not.toHaveBeenCalled();
    }
  });

  it('Hero triggers Microsoft OAuth sign-in when clicked', async () => {
    const signInWithOAuth = vi.fn().mockResolvedValue({ error: null });
    mockCreateBrowserClient.mockReturnValue({ auth: { signInWithOAuth } });

    const { container } = await renderClient(<Hero user={null} role={null} />);
    expect(container).not.toHaveTextContent('Quick Demo Access');
    const msBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Sign in with Microsoft')
    );
    await clickElement(msBtn);
    expect(signInWithOAuth).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'azure' })
    );
  });
});
