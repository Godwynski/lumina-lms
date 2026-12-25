import * as React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupClients, clickElement, renderClient, submitForm } from './helpers/render';
import { OnboardingForm } from '@/components/auth/OnboardingForm';
import { AccountPendingScreen } from '@/components/auth/AccountPendingScreen';
import { DemoAccess } from '@/components/demo-access';
import AuthErrorPage from '@/app/(auth)/error/page';
import PublicBookDetailPage from '@/app/(public)/book/[id]/page';
import NotFound from '@/app/not-found';
import RootError from '@/app/error';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  signOut: vi.fn(),
  getBook: vi.fn(),
  submitOnboarding: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));
vi.mock('next/image', () => ({ default: ({ alt }: { alt: string }) => <span>{alt}</span> }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { signOut: mocks.signOut } }) }));
vi.mock('@/lib/actions/sign-out', () => ({ recordSignOut: async () => {} }));
vi.mock('@/lib/actions/onboarding', () => ({
  getAcademicPrograms: async () => ['BS Information Technology'],
  submitOnboarding: mocks.submitOnboarding,
}));
vi.mock('@/lib/actions/public-catalog', () => ({ getPublicBookById: mocks.getBook }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: mocks.toastError } }));

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const byText = (root: ParentNode, selector: string, text: string) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector)).find((el) => el.textContent?.trim() === text);

beforeEach(() => {
  vi.clearAllMocks();
  // Sign-out fails at the boundary, so no test navigates jsdom away.
  mocks.signOut.mockResolvedValue({ error: new Error('offline') });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanupClients();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('onboarding form on small screens', () => {
  it('makes both selects as wide as the text inputs', async () => {
    const { container } = await renderClient(<OnboardingForm />);
    expect(container.querySelector('#patron_type')).toHaveClass('w-full');
    // A long program name wraps instead of ending with "…".
    expect(container.querySelector('#program')).toHaveClass('w-full', 'h-auto', 'whitespace-normal');
    expect(container.querySelector('#patron_type')).not.toHaveClass('w-fit');
  });

  it('gives "Return to Landing Page" a finger-sized, focus-visible target that still signs out', async () => {
    const { container } = await renderClient(<OnboardingForm />);
    const back = byText(container, 'button', 'Return to Landing Page')!;
    expect(back).toHaveClass('touch:min-h-11', 'focus-visible:ring-2');
    expect(back).toHaveAttribute('type', 'button');
    await clickElement(back);
    await flush();
    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(mocks.submitOnboarding).not.toHaveBeenCalled();
  });

  it('keeps "Submit for Approval" inside its button on the narrowest phone', async () => {
    const { container } = await renderClient(<OnboardingForm />);
    const submit = byText(container, 'button', 'Submit for Approval')!;
    expect(submit).toHaveClass('px-2', 'h-auto', 'min-h-12', 'whitespace-normal');
    expect(submit.querySelector('svg')).toHaveClass('max-[18.6875rem]:ml-0');
  });

  it('tells a new account what comes after the form', async () => {
    const waiting = await renderClient(<OnboardingForm />);
    expect(waiting.container).toHaveTextContent('All fields are required. Next, show your school ID at the library desk to activate your account.');
    const approved = await renderClient(<OnboardingForm activeAccount />);
    expect(approved.container).toHaveTextContent('All fields are required. Your library card opens right after.');
  });

  it('still refuses to submit an empty form', async () => {
    const { container } = await renderClient(<OnboardingForm />);
    await submitForm(container.querySelector('form'));
    expect([...container.querySelectorAll('[role="alert"]')].map((alert) => alert.id)).toEqual(['address-error', 'phone-error', 'program-error']);
    expect(document.activeElement).toBe(container.querySelector('#address'));
    expect(mocks.submitOnboarding).not.toHaveBeenCalled();
  });
});

describe('account screens', () => {
  it('keeps every pending action and opens the profile form from "Edit Info"', async () => {
    const profile = { onboarding_completed: true, address: 'Alabang', phone: '09123456789', department: 'BSIT' };
    const { container } = await renderClient(<AccountPendingScreen status="PENDING" isStudent profile={profile} />);
    for (const label of ['Status', 'Edit Info', 'Sign Out']) expect(byText(container, 'button', label)).toBeTruthy();
    // Side by side where both labels fit, one under the other where they do not.
    expect(byText(container, 'button', 'Status')!.parentElement).toHaveClass('grid-cols-[repeat(auto-fit,minmax(6rem,1fr))]');
    expect(byText(container, 'a', 'Return to Landing Page')).toHaveAttribute('href', '/');
    await clickElement(byText(container, 'button', 'Edit Info'));
    expect(container).toHaveTextContent('Complete Your Profile');
  });

  it('lets a blocked account sign out and offers no way into the profile form', async () => {
    const { container } = await renderClient(<AccountPendingScreen status="SUSPENDED" isStudent profile={{}} />);
    expect(container).toHaveTextContent('Account Suspended');
    expect(byText(container, 'button', 'Edit Info')).toBeUndefined();
    await clickElement(byText(container, 'button', 'Return to Landing Page'));
    await flush();
    expect(mocks.signOut).toHaveBeenCalledOnce();
  });
});

describe('sign-in error page', () => {
  const renderError = async (error: string) => {
    const view = await renderClient(<AuthErrorPage searchParams={Promise.resolve({ error })} />);
    await flush();
    return view.container;
  };

  it('shows the required email formats in full, wrapping before the "@"', async () => {
    const container = await renderError('unauthorized_domain');
    const codes = Array.from(container.querySelectorAll('code'));
    expect(codes.map((c) => c.textContent)).toEqual([
      'lastname.studentnumber@alabang.sti.edu.ph',
      'firstname.lastname@alabang.sti.edu.ph',
    ]);
    expect(codes.map((c) => c.previousElementSibling?.textContent)).toEqual(['Student', 'Faculty']);
    for (const code of codes) {
      expect(code).not.toHaveClass('truncate');
      expect(code.querySelector('wbr')?.nextSibling?.textContent).toBe('@');
    }
  });

  it('lets an unbroken error code from the address bar wrap inside the card', async () => {
    const code = 'x'.repeat(120);
    const container = await renderError(code);
    const line = byText(container, 'span', code)!;
    expect(line.closest('div')).toHaveClass('[overflow-wrap:anywhere]', 'min-w-0');
  });
});

describe('public book page', () => {
  const renderBook = async () => {
    const view = await renderClient(<PublicBookDetailPage params={Promise.resolve({ id: 'b1' })} />);
    await flush();
    return view.container;
  };

  it('limits the cover on phones and keeps the labels whole next to long values', async () => {
    mocks.getBook.mockResolvedValue({
      title: 'T'.repeat(80), author: 'A', isbn: null, available_copies: 0, cover_url: null, categories: null, tags: [],
    });
    const container = await renderBook();
    const heading = container.querySelector('h1')!;
    const details = heading.parentElement!.parentElement!;
    expect(details).toHaveClass('min-w-0', '[overflow-wrap:anywhere]');
    expect(details.previousElementSibling).toHaveClass('max-w-[14rem]', 'sm:w-1/3', 'sm:max-w-none');
    expect(byText(container, 'span', 'ISBN:')).toHaveClass('shrink-0');
    expect(byText(container, 'span', 'Category:')).toHaveClass('shrink-0');
    expect(container).toHaveTextContent('Currently Borrowed');
    expect(container).toHaveTextContent('ISBN:Not recorded');
  });

  it('still says when the book does not exist', async () => {
    mocks.getBook.mockResolvedValue(null);
    expect(await renderBook()).toHaveTextContent('Book not found.');
  });
});

describe('demo access', () => {
  it('stacks the four buttons below 320px and shows the server error when sign-in is refused', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'Demo is off' }) });
    vi.stubGlobal('fetch', fetchMock);
    const { container } = await renderClient(<DemoAccess />);
    const buttons = container.querySelectorAll('button');
    expect(buttons).toHaveLength(4);
    expect(buttons[0].parentElement).toHaveClass('grid-cols-1', 'min-[20rem]:grid-cols-2');
    await clickElement(buttons[0]);
    await flush();
    expect(mocks.toastError).toHaveBeenCalledWith('Demo is off');
    expect(mocks.push).not.toHaveBeenCalled();
    expect(buttons[0]).not.toBeDisabled();
  });

  it('posts to the hosted demo with the same layout', async () => {
    const { container } = await renderClient(<DemoAccess demoLoginUrl="https://demo.example/api/demo-login" />);
    expect(container.querySelector('form')).toHaveClass('grid-cols-1', 'min-[20rem]:grid-cols-2');
  });
});

describe('full-page messages on short landscape screens', () => {
  it('pads and tightens the not-found page without losing its links', async () => {
    const { container } = await renderClient(<NotFound />);
    expect(container.querySelector('main')).toHaveClass('py-8');
    expect(container.querySelector('h1')!.previousElementSibling).toHaveClass('[@media(max-height:30rem)]:mb-4');
    expect(Array.from(container.querySelectorAll('a'), (a) => a.getAttribute('href'))).toEqual(['/', '/dashboard']);
  });

  it('does the same for the error page and "Try again" still resets', async () => {
    const reset = vi.fn();
    const { container } = await renderClient(<RootError error={new Error('boom')} reset={reset} />);
    expect(container.querySelector('main')).toHaveClass('py-8');
    await clickElement(byText(container, 'button', 'Try again'));
    expect(reset).toHaveBeenCalledOnce();
  });
});
