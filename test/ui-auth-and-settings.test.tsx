import * as React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  renderClient,
  cleanupClients,
  clickElement,
  typeIntoInput,
  submitForm,
  pressKey,
} from './helpers/render';

// --- External boundary mocks ---
const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
const mockRouterRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterReplace,
    refresh: mockRouterRefresh,
  }),
  useSearchParams: () => new URLSearchParams(''),
  usePathname: () => '/',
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

const mockCreateBrowserClient = vi.fn();
vi.mock('@/lib/actions/sign-out', () => ({ recordSignOut: async () => {} }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => mockCreateBrowserClient(),
}));

const mockCreateServerClient = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => mockCreateServerClient(),
}));

const mockGetUserRole = vi.fn();
vi.mock('@/lib/auth-helpers', () => ({
  getUserRole: () => mockGetUserRole(),
}));

const mockGetAcademicPrograms = vi.fn();
const mockSubmitOnboarding = vi.fn();
vi.mock('@/lib/actions/onboarding', () => ({
  getAcademicPrograms: (...args: unknown[]) => mockGetAcademicPrograms(...args),
  submitOnboarding: (...args: unknown[]) => mockSubmitOnboarding(...args),
}));

const mockUpdateAvatarUrl = vi.fn();
vi.mock('@/lib/actions/profile', () => ({
  updateAvatarUrl: (...args: unknown[]) => mockUpdateAvatarUrl(...args),
  removeAvatar: vi.fn().mockResolvedValue({ success: true }),
}));

// Components under test
import { AuthPageShell } from '@/components/auth/auth-page-shell';
import { AuthButton } from '@/components/auth/AuthButton';
import { OnboardingForm } from '@/components/auth/OnboardingForm';
import { AccountPendingScreen } from '@/components/auth/AccountPendingScreen';
import { SettingsShell } from '@/components/settings/SettingsShell';
import {
  Section,
  AnnualResetTool,
  ArchiveLogsTool,
  RunMaintenanceTool,
  TestEmailTool,
} from '@/components/settings/SettingsShared';
import { getSchoolYearCutoffOptions } from '@/lib/archive';
import { ImageCropper } from '@/components/settings/profile/ImageCropper';
import { AvatarManager } from '@/components/settings/profile/AvatarManager';
import { PersonalInfoForm } from '@/components/settings/profile/PersonalInfoForm';
import { ProfileSection } from '@/components/settings/sections/ProfileSection';
import { PoliciesSection } from '@/components/settings/sections/PoliciesSection';
import { PreferencesProvider } from '@/components/providers/PreferencesProvider';
import { DEFAULT_POLICIES } from '@/lib/actions/policy-constants';
import type { Category, PolicySetting } from '@/types/admin';
import { Shield } from 'lucide-react';

// Polyfill DOM APIs missing in jsdom for Radix primitives & react-easy-crop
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

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((btn) =>
    btn.textContent?.toLowerCase().includes(text.toLowerCase())
  ) as HTMLButtonElement | undefined;
}

function createDefaultBrowserSupabase() {
  return {
    auth: {
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'user-1', email: 'student@lumina.edu' } },
      }),
    },
    storage: {
      from: vi.fn().mockReturnValue({
        upload: vi.fn().mockResolvedValue({ error: null }),
        getPublicUrl: vi.fn().mockReturnValue({
          data: { publicUrl: 'https://example.com/avatars/user-1/new.jpg' },
        }),
        list: vi.fn().mockResolvedValue({ data: [] }),
        remove: vi.fn().mockResolvedValue({ error: null }),
      }),
    },
    channel: vi.fn().mockReturnValue({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    }),
    removeChannel: vi.fn(),
  };
}

describe('Auth & Settings UI Components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateBrowserClient.mockReturnValue(createDefaultBrowserSupabase());
    mockGetAcademicPrograms.mockResolvedValue([
      'BS Information Technology',
      'BS Computer Science',
    ]);
    mockSubmitOnboarding.mockResolvedValue({ success: true });
    mockUpdateAvatarUrl.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    cleanupClients();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('AuthPageShell', () => {
    it('renders brand header, main content, footer, and optional title/description', async () => {
      const handle = await renderClient(
        <AuthPageShell title="Sign in" description="Access your library account">
          <div data-testid="child">Form Body</div>
        </AuthPageShell>
      );

      expect(handle.container).toHaveTextContent('Lumina LMS');
      expect(handle.container).toHaveTextContent('© 2026 Lumina LMS');
      expect(handle.container.querySelector('h1')).toHaveTextContent('Sign in');
      expect(handle.container).toHaveTextContent('Access your library account');
      expect(handle.container.querySelector('main')).toHaveTextContent('Form Body');

      await handle.rerender(
        <AuthPageShell>
          <div data-testid="child">Only Child</div>
        </AuthPageShell>
      );

      expect(handle.container.querySelector('h1')).toBeNull();
      expect(handle.container.querySelector('main')).toHaveTextContent('Only Child');
    });
  });

  describe('AuthButton', () => {
    it('returns null when no user is authenticated', async () => {
      mockCreateServerClient.mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({ data: { user: null } }),
        },
      });

      const ui = await AuthButton();
      expect(ui).toBeNull();
    });

    it('fetches role and profile in parallel and renders UserNav when authenticated', async () => {
      const singleMock = vi.fn().mockResolvedValue({
        data: { full_name: 'Maria Clara', avatar_url: null },
      });
      const eqMock = vi.fn().mockReturnValue({ single: singleMock });
      const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
      const fromMock = vi.fn().mockReturnValue({ select: selectMock });

      mockCreateServerClient.mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: { id: 'u-42', email: 'maria@lumina.edu' } },
          }),
        },
        from: fromMock,
      });
      mockGetUserRole.mockResolvedValue('librarian');

      const ui = await AuthButton();
      const { container } = await renderClient(ui as React.ReactElement);

      expect(fromMock).toHaveBeenCalledWith('profiles');
      expect(eqMock).toHaveBeenCalledWith('id', 'u-42');
      const trigger = container.querySelector('button[aria-label*="Maria Clara"]');
      expect(trigger).toBeInTheDocument();
      expect(trigger).toHaveAttribute('aria-label', 'MC — account menu for Maria Clara');
    });
  });

  describe('OnboardingForm', () => {
    it('loads academic programs, sanitizes phone input to <= 11 digits, and validates required fields', async () => {
      const { container } = await renderClient(<OnboardingForm />);
      await act(async () => {
        await Promise.resolve();
      });

      expect(mockGetAcademicPrograms).toHaveBeenCalledTimes(1);

      const phoneInput = container.querySelector('#phone') as HTMLInputElement;
      await typeIntoInput(phoneInput, '09ab12-3456789');
      expect(phoneInput.value).toBe('09123456789');
      // Typing a 12th digit is ignored by the 11-digit cap
      await typeIntoInput(phoneInput, '091234567899');
      expect(phoneInput.value).toBe('09123456789');

      // Submit without address / department -> toast error, no server action call
      await typeIntoInput(container.querySelector('#address') as HTMLInputElement, '');
      await submitForm(container.querySelector('form'));

      expect(mockToastError).toHaveBeenCalledWith('Please fill in all required fields');
      expect(mockSubmitOnboarding).not.toHaveBeenCalled();
    });

    it('submits valid onboarding form, shows success screen, and reloads page', async () => {
      vi.useFakeTimers();
      const reloadSpy = vi.fn();
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...window.location, reload: reloadSpy },
      });

      const { container } = await renderClient(
        <OnboardingForm
          initialData={{
            address: '123 Rizal St',
            phone: '09171234567',
            department: 'BS Computer Science',
          }}
        />
      );
      await act(async () => {
        await Promise.resolve();
      });

      await submitForm(container.querySelector('form'));

      expect(mockSubmitOnboarding).toHaveBeenCalledWith({
        address: '123 Rizal St',
        phone: '09171234567',
        patron_type: 'student',
        department: 'BS Computer Science',
      });
      expect(mockToastSuccess).toHaveBeenCalledWith('Profile submitted successfully!');
      expect(container).toHaveTextContent('Information Received');

      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    });

    it('selects an academic program from Radix Select and surfaces submission errors', async () => {
      mockSubmitOnboarding.mockRejectedValueOnce(new Error('Network unavailable'));

      const { container } = await renderClient(<OnboardingForm />);
      await act(async () => {
        await Promise.resolve();
      });

      await typeIntoInput(container.querySelector('#address') as HTMLInputElement, '45 Mabini Ave');
      await typeIntoInput(container.querySelector('#phone') as HTMLInputElement, '09181112222');

      const trigger = container.querySelector('#program') as HTMLButtonElement;
      await clickElement(trigger);
      // Radix Select opens via pointerDown or keyboard; press Enter if pointer click didn't open
      if (trigger.getAttribute('aria-expanded') !== 'true') {
        await pressKey(trigger, 'Enter');
      }

      const option = Array.from(document.body.querySelectorAll('[role="option"]')).find((el) =>
        el.textContent?.includes('BS Information Technology')
      );
      expect(option).toBeDefined();
      await clickElement(option);

      await submitForm(container.querySelector('form'));

      expect(mockSubmitOnboarding).toHaveBeenCalledWith({
        address: '45 Mabini Ave',
        phone: '09181112222',
        patron_type: 'student',
        department: 'BS Information Technology',
      });
      expect(mockToastError).toHaveBeenCalledWith('Network unavailable');
    });

    it('hides Academic Program when Faculty is selected and submits without department', async () => {
      const { container } = await renderClient(<OnboardingForm />);
      await act(async () => {
        await Promise.resolve();
      });

      await typeIntoInput(container.querySelector('#address') as HTMLInputElement, '10 Faculty Row');
      await typeIntoInput(container.querySelector('#phone') as HTMLInputElement, '09170002222');

      const typeTrigger = container.querySelector('#patron_type') as HTMLButtonElement;
      await clickElement(typeTrigger);
      if (typeTrigger.getAttribute('aria-expanded') !== 'true') {
        await pressKey(typeTrigger, 'Enter');
      }
      const facultyOpt = Array.from(document.body.querySelectorAll('[role="option"]')).find((el) =>
        el.textContent?.trim() === 'Faculty'
      );
      expect(facultyOpt).toBeDefined();
      await clickElement(facultyOpt);

      expect(container.querySelector('#program')).toBeNull();
      await submitForm(container.querySelector('form'));

      expect(mockSubmitOnboarding).toHaveBeenCalledWith({
        address: '10 Faculty Row',
        phone: '09170002222',
        patron_type: 'faculty',
        department: undefined,
      });
    });

    it('displays and selects saved department when not in academic programs list', async () => {
      const { container } = await renderClient(
        <OnboardingForm
          initialData={{
            address: '123 Rizal St',
            phone: '09171234567',
            patron_type: 'student',
            department: 'BS Nursing',
          }}
        />
      );
      await act(async () => {
        await Promise.resolve();
      });

      const trigger = container.querySelector('#program') as HTMLButtonElement;
      expect(trigger).toHaveTextContent('BS Nursing');

      await clickElement(trigger);
      if (trigger.getAttribute('aria-expanded') !== 'true') {
        await pressKey(trigger, 'Enter');
      }

      const options = Array.from(document.body.querySelectorAll('[role="option"]'));
      const optionTexts = options.map((el) => el.textContent?.trim());
      expect(optionTexts).toContain('BS Nursing');
      expect(optionTexts).toContain('BS Information Technology');
      expect(optionTexts).toContain('BS Computer Science');

      const savedOption = options.find((el) => el.textContent?.trim() === 'BS Nursing');
      expect(savedOption).toHaveAttribute('aria-selected', 'true');
      await clickElement(savedOption);

      expect(trigger).toHaveTextContent('BS Nursing');

      await submitForm(container.querySelector('form'));
      expect(mockSubmitOnboarding).toHaveBeenCalledWith({
        address: '123 Rizal St',
        phone: '09171234567',
        patron_type: 'student',
        department: 'BS Nursing',
      });
    });

    it('displays saved department without duplication when it is in academic programs list', async () => {
      const { container } = await renderClient(
        <OnboardingForm
          initialData={{
            address: '123 Rizal St',
            phone: '09171234567',
            patron_type: 'student',
            department: 'BS Computer Science',
          }}
        />
      );
      await act(async () => {
        await Promise.resolve();
      });

      const trigger = container.querySelector('#program') as HTMLButtonElement;
      expect(trigger).toHaveTextContent('BS Computer Science');

      await clickElement(trigger);
      if (trigger.getAttribute('aria-expanded') !== 'true') {
        await pressKey(trigger, 'Enter');
      }

      const options = Array.from(document.body.querySelectorAll('[role="option"]'));
      const csOptions = options.filter((el) => el.textContent?.trim() === 'BS Computer Science');
      expect(csOptions).toHaveLength(1);
    });

    it('blocks student submit when address and phone are filled but department is empty', async () => {
      const { container } = await renderClient(
        <OnboardingForm
          initialData={{
            address: '123 Rizal St',
            phone: '09171234567',
            patron_type: 'student',
            department: '',
          }}
        />
      );
      await act(async () => {
        await Promise.resolve();
      });

      const trigger = container.querySelector('#program') as HTMLButtonElement;
      expect(trigger).toHaveTextContent('Select your program');

      await submitForm(container.querySelector('form'));

      expect(mockToastError).toHaveBeenCalledWith('Please fill in all required fields');
      expect(mockSubmitOnboarding).not.toHaveBeenCalled();
    });
  });

  describe('AccountPendingScreen', () => {
    it('renders OnboardingForm directly when a student has incomplete onboarding fields', async () => {
      const { container } = await renderClient(
        <AccountPendingScreen
          isStudent={true}
          profile={{ onboarding_completed: false, address: null, phone: null, department: null }}
        />
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(container).toHaveTextContent('Complete Your Profile');
      expect(container).not.toHaveTextContent('Activation Required');
    });

    it('renders activation card for completed student, toggles Edit Info, reloads Status, and signs out', async () => {
      const reloadSpy = vi.fn();
      let assignedHref = '';
      const locationMock = {
        ...window.location,
        reload: reloadSpy,
        get href() {
          return assignedHref || 'http://localhost:3000/';
        },
        set href(val: string) {
          assignedHref = val;
        },
      };
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: locationMock,
      });

      let resolveSignOut!: () => void;
      const signOutMock = vi.fn(
        () =>
          new Promise<{ error: null }>((resolve) => {
            resolveSignOut = () => resolve({ error: null });
          })
      );
      mockCreateBrowserClient.mockReturnValue({
        ...createDefaultBrowserSupabase(),
        auth: { signOut: signOutMock },
      });

      const { container } = await renderClient(
        <AccountPendingScreen
          isStudent={true}
          profile={{
            onboarding_completed: true,
            address: '100 Luna St',
            phone: '09170000000',
            department: 'BS Computer Science',
          }}
        />
      );

      expect(container).toHaveTextContent('Activation Required');
      expect(container).toHaveTextContent('Present your ID');

      // Status button reloads window
      await clickElement(findButtonByText(container, 'Status'));
      expect(reloadSpy).toHaveBeenCalledTimes(1);

      // Edit Info toggles to OnboardingForm + Cancel and Return
      await clickElement(findButtonByText(container, 'Edit Info'));
      await act(async () => {
        await Promise.resolve();
      });
      expect(container).toHaveTextContent('Complete Your Profile');
      const cancelBtn = findButtonByText(container, 'Cancel and Return');
      expect(cancelBtn).toBeInTheDocument();

      await clickElement(cancelBtn);
      expect(container).toHaveTextContent('Activation Required');

      // Sign Out button invokes supabase.auth.signOut and shows loading label
      vi.useFakeTimers();
      const signOutBtn = findButtonByText(container, 'Sign Out')!;
      await act(async () => {
        signOutBtn.click();
      });
      expect(findButtonByText(container, 'Signing out...')).toBeDisabled();
      expect(signOutMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveSignOut();
      });
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      expect(assignedHref).toBe('/');
    });

    it('renders activation card immediately for non-students even without onboarding fields', async () => {
      const { container } = await renderClient(
        <AccountPendingScreen isStudent={false} profile={{}} />
      );
      expect(container).toHaveTextContent('Activation Required');
    });
  });

  describe('SettingsShell & SettingsShared', () => {
    it('SettingsShell wires NavigationGuard to intercept internal links only when isDirty is true', async () => {
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

      const handle = await renderClient(
        <SettingsShell isDirty={true}>
          <a href="/dashboard">Go Dashboard</a>
        </SettingsShell>
      );

      const link = handle.container.querySelector('a[href="/dashboard"]') as HTMLAnchorElement;
      let clickCancelled = false;
      await act(async () => {
        const evt = new MouseEvent('click', { bubbles: true, cancelable: true });
        link.dispatchEvent(evt);
        clickCancelled = evt.defaultPrevented;
      });
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(clickCancelled).toBe(true);

      // beforeunload prevents unload when dirty
      const beforeUnloadEvt = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(beforeUnloadEvt);
      expect(beforeUnloadEvt.defaultPrevented).toBe(true);

      // Clean state does not prompt confirm
      confirmSpy.mockClear();
      await handle.rerender(
        <SettingsShell isDirty={false}>
          <a href="/dashboard">Go Dashboard</a>
        </SettingsShell>
      );
      await act(async () => {
        const evt = new MouseEvent('click', { bubbles: true, cancelable: true });
        link.dispatchEvent(evt);
        clickCancelled = evt.defaultPrevented;
      });
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    it('Section renders title, icon, and danger styling when specified', async () => {
      const { container } = await renderClient(
        <Section title="Danger Zone" icon={Shield} danger hideHeaderOnMobile>
          <div>Section Body</div>
        </Section>
      );
      const heading = container.querySelector('h2');
      expect(heading).toHaveTextContent('Danger Zone');
      expect(heading?.className).toContain('text-red-600');
      expect(container).toHaveTextContent('Section Body');
    });

    it('AnnualResetTool needs the typed RESET phrase (not a browser confirm), then POSTs and handles success/error', async () => {
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      } as Response);

      const { container } = await renderClient(<AnnualResetTool />);
      expect(container).toHaveTextContent('student patron accounts');
      expect(container).toHaveTextContent('Faculty accounts stay active');
      expect(container).toHaveTextContent('Returns all student patron accounts to Pending');
      expect(container).not.toHaveTextContent(/suspend/i);
      const resetBtn = findButtonByText(container, 'Execute Reset')!;
      const confirmBtn = () => findButtonByText(document.body, 'Reset student accounts') as HTMLButtonElement;
      const phraseInput = () => document.getElementById('annual-reset-phrase') as HTMLInputElement;

      // Clicking the button only opens the dialog: an auto-accepted confirm() must not run the reset.
      await clickElement(resetBtn);
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(document.body).toHaveTextContent('Return all student accounts to Pending?');

      // Empty, wrong and lowercase phrases keep the button disabled.
      expect(confirmBtn()).toBeDisabled();
      await typeIntoInput(phraseInput(), 'reset');
      expect(confirmBtn()).toBeDisabled();
      await typeIntoInput(phraseInput(), 'RESE');
      expect(confirmBtn()).toBeDisabled();
      await clickElement(confirmBtn());
      expect(fetchSpy).not.toHaveBeenCalled();

      // Cancel closes without a request.
      await clickElement(findButtonByText(document.body, 'Cancel'));
      expect(document.body).not.toHaveTextContent('Return all student accounts to Pending?');
      expect(fetchSpy).not.toHaveBeenCalled();

      // Reopening clears the earlier text; the exact phrase enables the reset.
      await clickElement(resetBtn);
      expect(phraseInput().value).toBe('');
      await typeIntoInput(phraseInput(), 'RESET');
      expect(confirmBtn()).toBeEnabled();
      await clickElement(confirmBtn());
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy).toHaveBeenCalledWith('/api/admin/annual-reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'RESET' }) });
      expect(mockToastSuccess).toHaveBeenCalledWith('Semestral reset complete.');
      expect(document.body).not.toHaveTextContent('Return all student accounts to Pending?');

      // Server error -> toast, dialog stays open for another try.
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Forbidden' }),
      } as Response);
      await clickElement(resetBtn);
      await typeIntoInput(phraseInput(), 'RESET');
      await clickElement(confirmBtn());
      expect(mockToastError).toHaveBeenCalledWith('Forbidden');
      expect(document.body).toHaveTextContent('Return all student accounts to Pending?');
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    it('ArchiveLogsTool requires cutoff -> counts -> backup download before enabling Archive confirm dialog', async () => {
      const [firstOption, secondOption] = getSchoolYearCutoffOptions();
      const createObjectUrlSpy = vi
        .spyOn(URL, 'createObjectURL')
        .mockReturnValue('blob:archive-test');
      const revokeObjectUrlSpy = vi
        .spyOn(URL, 'revokeObjectURL')
        .mockImplementation(() => {});
      const anchorClickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => {});

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes('preview=true')) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              before: url.includes(secondOption.value) ? secondOption.value : firstOption.value,
              borrowingCount: 3,
              attendanceCount: 5,
              totalCount: 8,
            }),
          } as Response;
        }
        if (init?.method === 'POST') {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              before: secondOption.value,
              borrowingCount: 3,
              attendanceCount: 5,
              totalCount: 8,
            }),
          } as Response;
        }
        return {
          ok: true,
          blob: async () => new Blob(['xlsx-bytes']),
        } as Response;
      });

      const { container } = await renderClient(<ArchiveLogsTool />);
      const downloadBtn = findButtonByText(container, 'Download backup')!;
      const archiveBtn = findButtonByText(container, 'Archive')!;

      // Initially disabled with no cutoff picked
      expect(downloadBtn).toBeDisabled();
      expect(archiveBtn).toBeDisabled();

      // Pick first school-year cutoff -> shows counts, enables Download backup, keeps Archive disabled
      await clickElement(findButtonByText(container, firstOption.label)!);
      expect(container).toHaveTextContent(
        '8 records will be archived: 3 borrowing records, 5 attendance logs.'
      );
      expect(container).toHaveTextContent(`Only finished records before ${firstOption.value}.`);
      expect(downloadBtn).not.toBeDisabled();
      expect(archiveBtn).toBeDisabled();

      // Download backup -> enables Archive
      await clickElement(downloadBtn);
      expect(createObjectUrlSpy).toHaveBeenCalled();
      expect(anchorClickSpy).toHaveBeenCalled();
      expect(revokeObjectUrlSpy).toHaveBeenCalled();
      expect(mockToastSuccess).toHaveBeenCalledWith('Backup downloaded.');
      expect(archiveBtn).not.toBeDisabled();

      // Switching cutoff resets backup download requirement
      await clickElement(findButtonByText(container, secondOption.label)!);
      expect(archiveBtn).toBeDisabled();

      // Download for second cutoff, then open confirm dialog and confirm archive
      await clickElement(downloadBtn);
      expect(archiveBtn).not.toBeDisabled();
      await clickElement(archiveBtn);
      const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
      expect(dialog.querySelector('h2')).toHaveTextContent('Archive 8 records?');
      const description = document.getElementById(dialog.getAttribute('aria-describedby')!)!;
      expect(Array.from(description.querySelectorAll('li')).map((li) => li.textContent)).toEqual([
        `3 borrowing records and 5 attendance logs from before ${secondOption.value} will move to archive storage.`,
        'They will disappear from regular screens and reports.',
        'Your Excel backup has a copy.',
        'There is no undo button in the app.',
      ]);

      const confirmBtn = findButtonByText(dialog, 'Yes, archive 8 records')!;
      await clickElement(confirmBtn);
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/admin/archive',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ before: secondOption.value }),
        })
      );
      expect(mockToastSuccess).toHaveBeenCalledWith(
        "Archived 8 records. They're no longer in regular screens; your Excel backup has a copy."
      );

      // Recent (< 1 year) cutoff rejected inline
      const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
      await typeIntoInput(dateInput, today);
      expect(container.querySelector('[role="alert"]')).toHaveTextContent('at least 1 year old');
      expect(downloadBtn).toBeDisabled();
      expect(archiveBtn).toBeDisabled();

      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
      anchorClickSpy.mockRestore();
    });

    it('ArchiveLogsTool explains the steps, the exclusions, and the backup requirement without the tooltip', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
      const { container } = await renderClient(<ArchiveLogsTool />);
      const steps = Array.from(container.querySelectorAll('ol > li')).map((li) => li.textContent);
      expect(steps).toHaveLength(3);
      expect(steps[0]).toContain('Only finished records before that date are included');
      expect(steps[1]).toContain('Excel file (Borrowing Records and Attendance sheets)');
      expect(steps[2]).toContain('kept for audit, not destroyed');
      expect(container).toHaveTextContent(
        'Not included: books still borrowed, lost books, unpaid fines, visits with no check-out, and anything newer than 1 year.'
      );
      const archiveBtn = findButtonByText(container, 'Archive')!;
      expect(archiveBtn).toBeDisabled();
      expect(document.getElementById(archiveBtn.getAttribute('aria-describedby')!)).toHaveTextContent(
        'A backup is required: Archive unlocks after you download it.'
      );
    });

    it('ArchiveLogsTool uses singular wording for one record and keeps the dialog open when archiving fails', async () => {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:archive-test');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      let failPost = true;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        if (init?.method === 'POST') {
          return (failPost
            ? { ok: false, json: async () => ({ error: 'Archive failed' }) }
            : { ok: true, json: async () => ({ borrowingCount: 1, attendanceCount: 0 }) }) as Response;
        }
        if (String(input).includes('preview=true')) {
          return {
            ok: true,
            json: async () => ({ borrowingCount: 1, attendanceCount: 0, totalCount: 1 }),
          } as Response;
        }
        return { ok: true, blob: async () => new Blob(['xlsx-bytes']) } as Response;
      });
      const { container } = await renderClient(<ArchiveLogsTool />);
      await typeIntoInput(container.querySelector('input[type="date"]') as HTMLInputElement, '2015-01-15');
      expect(container).toHaveTextContent('1 record will be archived: 1 borrowing record, 0 attendance logs.');
      await clickElement(findButtonByText(container, 'Download backup'));
      await clickElement(findButtonByText(container, 'Archive'));
      await clickElement(findButtonByText(document.body, 'Yes, archive 1 record'));
      expect(mockToastError).toHaveBeenCalledWith('Archive failed');
      expect(mockToastSuccess).not.toHaveBeenCalledWith(expect.stringContaining('Archived'));
      expect(document.body).toHaveTextContent('Archive 1 record?');

      failPost = false;
      await clickElement(findButtonByText(document.body, 'Yes, archive 1 record'));
      expect(mockToastSuccess).toHaveBeenCalledWith(
        "Archived 1 record. It's no longer in regular screens; your Excel backup has a copy."
      );
    });

    describe('ArchiveLogsTool school-year shortcuts', () => {
      const EMPTY_MESSAGE = 'No records old enough to archive yet.';

      function previewResponse(before: string, totalCount: number) {
        return {
          ok: true,
          json: async () => ({ before, borrowingCount: totalCount, attendanceCount: 0, totalCount }),
        } as Response;
      }

      function shortcutLabels(container: HTMLElement) {
        return Array.from(container.querySelectorAll('button'))
          .map((btn) => btn.textContent ?? '')
          .filter((text) => text.startsWith('Before SY'));
      }

      function beforeParam(input: RequestInfo | URL) {
        return new URL(String(input), 'http://localhost').searchParams.get('before')!;
      }

      it('shows a checking state, then only shortcuts with records and their counts', async () => {
        const [first, second, third] = getSchoolYearCutoffOptions();
        const totals: Record<string, number> = { [first.value]: 42, [second.value]: 1, [third.value]: 0 };
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          await gate;
          return previewResponse(beforeParam(input), totals[beforeParam(input)]);
        });

        const { container } = await renderClient(<ArchiveLogsTool />);
        expect(container).toHaveTextContent('Checking for old records...');
        expect(shortcutLabels(container)).toEqual([]);
        // All three checks start before any of them resolves.
        expect(fetchSpy.mock.calls.map(([input]) => String(input))).toEqual(
          [first, second, third].map((o) => `/api/admin/archive?before=${o.value}&preview=true`)
        );

        await act(async () => { release(); });
        expect(container).not.toHaveTextContent('Checking for old records...');
        expect(shortcutLabels(container)).toEqual([
          `${first.label} · 42 records`,
          `${second.label} · 1 record`,
        ]);
        expect(container).not.toHaveTextContent(EMPTY_MESSAGE);
      });

      it('shows the empty message and keeps the custom date usable when nothing is eligible', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
          previewResponse(beforeParam(input), 0)
        );
        const { container } = await renderClient(<ArchiveLogsTool />);
        expect(shortcutLabels(container)).toEqual([]);
        expect(container).toHaveTextContent(EMPTY_MESSAGE);

        const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
        expect(dateInput.value).toBe('');
        await typeIntoInput(dateInput, '2015-01-15');
        expect(dateInput.value).toBe('2015-01-15');
        expect(container).toHaveTextContent('Nothing to archive: no eligible records before 2015-01-15.');
      });

      it('keeps shortcuts visible without a count when their check fails', async () => {
        const [first, second, third] = getSchoolYearCutoffOptions();
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          const before = beforeParam(input);
          if (before === first.value) throw new Error('network down');
          if (before === second.value) {
            return { ok: false, json: async () => ({ error: 'Forbidden' }) } as Response;
          }
          return { ok: true, json: async () => ({}) } as Response;
        });
        const { container } = await renderClient(<ArchiveLogsTool />);
        expect(shortcutLabels(container)).toEqual([first.label, second.label, third.label]);
        expect(container).not.toHaveTextContent(EMPTY_MESSAGE);
        expect(container.querySelector('[role="alert"]')).toBeNull();
      });

      it('clears a chosen date when its shortcut turns out to be empty', async () => {
        const [first] = getSchoolYearCutoffOptions();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
          await gate;
          return previewResponse(beforeParam(input), 0);
        });
        const { container } = await renderClient(<ArchiveLogsTool />);
        const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
        await typeIntoInput(dateInput, first.value);
        expect(dateInput.value).toBe(first.value);
        await act(async () => { release(); });
        expect(dateInput.value).toBe('');
        expect(findButtonByText(container, 'Download backup')).toBeDisabled();
      });

      it.each(['succeeds', 'fails'])('updates shortcuts correctly when the archive request %s', async (outcome) => {
        const [first, second, third] = getSchoolYearCutoffOptions();
        // Cutoffs are cumulative: archiving before `second` also empties `third`.
        let totals: Record<string, number> = { [first.value]: 10, [second.value]: 4, [third.value]: 2 };
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:archive-test');
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
          if (init?.method === 'POST') {
            if (outcome === 'fails') {
              return { ok: false, json: async () => ({ error: 'Archive failed' }) } as Response;
            }
            totals = { [first.value]: 6, [second.value]: 0, [third.value]: 0 };
            return { ok: true, json: async () => ({ borrowingCount: 4, attendanceCount: 0 }) } as Response;
          }
          if (String(input).includes('preview=true')) {
            return previewResponse(beforeParam(input), totals[beforeParam(input)]);
          }
          return { ok: true, blob: async () => new Blob(['xlsx-bytes']) } as Response;
        });

        const { container } = await renderClient(<ArchiveLogsTool />);
        await clickElement(findButtonByText(container, second.label));
        await clickElement(findButtonByText(container, 'Download backup'));
        await clickElement(findButtonByText(container, 'Archive'));
        await clickElement(findButtonByText(document.body, 'Yes, archive 4 records'));

        const dateInput = container.querySelector('input[type="date"]') as HTMLInputElement;
        if (outcome === 'succeeds') {
          expect(shortcutLabels(container)).toEqual([`${first.label} · 6 records`]);
          expect(dateInput.value).toBe('');
          expect(container).not.toHaveTextContent('Nothing to archive');
        } else {
          expect(mockToastError).toHaveBeenCalledWith('Archive failed');
          expect(shortcutLabels(container)).toHaveLength(3);
          expect(dateInput.value).toBe(second.value);
        }
      });
    });

    it('RunMaintenanceTool dispatches POST /api/notifications/maintenance and toasts outcome', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ remindersSent: 3, overdueTagged: 2 }),
      } as Response);

      const { container } = await renderClient(<RunMaintenanceTool />);
      const runBtn = findButtonByText(container, 'Run Task')!;
      await clickElement(runBtn);

      expect(fetchSpy).toHaveBeenCalledWith('/api/notifications/maintenance', { method: 'POST' });
      expect(mockToastSuccess).toHaveBeenCalledWith(
        'Dispatch complete: 3 reminders and 2 overdue notices processed.'
      );

      fetchSpy.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ remindersSent: 1, overdueTagged: 0, errors: ['Mail timeout'] }),
      } as Response);
      await clickElement(runBtn);
      expect(mockToastError).toHaveBeenCalledWith('Dispatch completed with errors: Mail timeout');

      fetchSpy.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'SMTP down' }),
      } as Response);
      await clickElement(runBtn);
      expect(mockToastError).toHaveBeenCalledWith('SMTP down');
    });

    it('TestEmailTool disables send when email is empty and sends selected email payload', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({ message: 'Dispatched test email' }),
      } as Response);

      const { container } = await renderClient(<TestEmailTool />);
      const sendBtn = findButtonByText(container, 'Send Test Email')!;
      expect(sendBtn).toBeDisabled();

      const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement;
      await typeIntoInput(emailInput, '  admin@lumina.edu  ');
      expect(sendBtn).not.toBeDisabled();

      await clickElement(sendBtn);
      expect(fetchSpy).toHaveBeenCalledWith('/api/test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@lumina.edu', type: 'test' }),
      });
      expect(mockToastSuccess).toHaveBeenCalledWith('Dispatched test email');

      // Failure uses 8000ms toast duration
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Invalid credentials' }),
      } as Response);
      await clickElement(sendBtn);
      expect(mockToastError).toHaveBeenCalledWith('Invalid credentials', { duration: 8000 });
    });
  });

  describe('ImageCropper & AvatarManager', () => {
    function stubCanvasAndImage(options?: { failBlob?: boolean }) {
      const fakeCtx = {
        drawImage: vi.fn(),
      } as unknown as CanvasRenderingContext2D;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
        cb(options?.failBlob ? null : new Blob(['cropped-bytes'], { type: 'image/jpeg' }));
      });

      const OrigImage = globalThis.Image;
      class MockLoadedImage extends OrigImage {
        constructor() {
          super();
          Object.defineProperty(this, 'naturalWidth', { value: 400, configurable: true });
          Object.defineProperty(this, 'naturalHeight', { value: 400, configurable: true });
          Object.defineProperty(this, 'width', { value: 400, configurable: true });
          Object.defineProperty(this, 'height', { value: 400, configurable: true });
          setTimeout(() => {
            if (this.getAttribute('src')) {
              this.dispatchEvent(new Event('load'));
            }
          }, 0);
        }
      }
      vi.stubGlobal('Image', MockLoadedImage);
      return () => {
        vi.stubGlobal('Image', OrigImage);
      };
    }

    it('ImageCropper renders controls, cancels, and invokes onCropComplete with cropped blob', async () => {
      const restoreImage = stubCanvasAndImage();
      try {
        const onCropComplete = vi.fn();
        const onCancel = vi.fn();

        await renderClient(
          <ImageCropper
            image="data:image/png;base64,iVBORw0KGgo="
            onCropComplete={onCropComplete}
            onCancel={onCancel}
          />
        );

        const dialog = document.body.querySelector('[role="dialog"]')!;
        expect(dialog).toHaveTextContent('Adjust Profile Photo');
        expect(dialog).toHaveTextContent('100%');

        // Trigger image load inside react-easy-crop so croppedAreaPixels is populated
        const cropImg = dialog.querySelector('img') as HTMLImageElement;
        expect(cropImg).not.toBeNull();
        Object.defineProperty(cropImg, 'naturalWidth', { value: 400, configurable: true });
        Object.defineProperty(cropImg, 'naturalHeight', { value: 400, configurable: true });
        await act(async () => {
          cropImg.dispatchEvent(new Event('load'));
        });

        // Exercise movement buttons
        await clickElement(findButtonByText(dialog, 'Left'));
        await clickElement(findButtonByText(dialog, 'Right'));

        // Save Changes runs getCroppedImg and returns the blob
        await clickElement(findButtonByText(dialog, 'Save Changes'));
        await act(async () => {
          await new Promise((r) => setTimeout(r, 20));
        });

        expect(onCropComplete).toHaveBeenCalledTimes(1);
        expect(onCropComplete.mock.calls[0][0]).toBeInstanceOf(Blob);

        await clickElement(findButtonByText(dialog, 'Cancel'));
        expect(onCancel).toHaveBeenCalledTimes(1);
      } finally {
        restoreImage();
      }
    });

    it('ImageCropper displays an alert when cropping fails', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const restoreImage = stubCanvasAndImage({ failBlob: true });
      try {
        const onCropComplete = vi.fn();
        await renderClient(
          <ImageCropper
            image="data:image/png;base64,iVBORw0KGgo="
            onCropComplete={onCropComplete}
            onCancel={vi.fn()}
          />
        );

        const dialog = document.body.querySelector('[role="dialog"]')!;
        const cropImg = dialog.querySelector('img') as HTMLImageElement;
        Object.defineProperty(cropImg, 'naturalWidth', { value: 400, configurable: true });
        Object.defineProperty(cropImg, 'naturalHeight', { value: 400, configurable: true });
        await act(async () => {
          cropImg.dispatchEvent(new Event('load'));
        });

        await clickElement(findButtonByText(dialog, 'Save Changes'));
        await act(async () => {
          await new Promise((r) => setTimeout(r, 20));
        });

        expect(onCropComplete).not.toHaveBeenCalled();
        expect(dialog.querySelector('[role="alert"]')).toHaveTextContent(
          'The photo could not be cropped. Try again or choose another image.'
        );
      } finally {
        restoreImage();
        consoleErrorSpy.mockRestore();
      }
    });

    it('AvatarManager rejects non-image files, handles upload errors, and uploads cropped image', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const restoreImage = stubCanvasAndImage();
      try {
        const uploadMock = vi.fn().mockResolvedValue({ error: null });
        const getPublicUrlMock = vi.fn().mockReturnValue({
          data: { publicUrl: 'https://placeholder.supabase.co/storage/v1/object/public/avatars/user-1/new.jpg' },
        });
        const listMock = vi.fn().mockResolvedValue({
          data: [{ name: '1700000000000.jpg' }, { name: 'card.webp' }],
        });
        const removeMock = vi.fn().mockResolvedValue({ error: null });

        mockCreateBrowserClient.mockReturnValue({
          ...createDefaultBrowserSupabase(),
          storage: {
            from: vi.fn().mockReturnValue({
              upload: uploadMock,
              getPublicUrl: getPublicUrlMock,
              list: listMock,
              remove: removeMock,
            }),
          },
        });

        const { container } = await renderClient(
          <PreferencesProvider
            initialPreferences={{ loaded: true }}
            initialRole="patron"
            initialProfile={{
              id: 'user-1',
              full_name: 'Jane Doe',
              avatar_url: null,
              student_id: null,
              department: null,
              address: null,
              phone: null,
              updated_at: '2026-01-01T00:00:00Z',
            }}
          >
            <AvatarManager initialAvatarUrl={null} fullName="Jane Doe" />
          </PreferencesProvider>
        );
        await act(async () => {
          await Promise.resolve();
        });

        expect(container).toHaveTextContent('Profile Identity');
        expect(container).toHaveTextContent('Click to update photo');

        const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

        // 1. Reject non-image file
        const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
        await act(async () => {
          Object.defineProperty(fileInput, 'files', { value: [textFile], configurable: true });
          fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(mockToastError).toHaveBeenCalledWith('Please upload an image file.');
        expect(document.body.querySelector('[role="dialog"]')).toBeNull();

        // 1b. A renamed non-image (right name and type, wrong bytes) is refused before the cropper opens
        const fakePng = new File(['just some notes'], 'avatar.png', { type: 'image/png' });
        await act(async () => {
          Object.defineProperty(fileInput, 'files', { value: [fakePng], configurable: true });
          fileInput.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 30));
        });
        expect(mockToastError).toHaveBeenCalledWith('This file is not a readable image. Choose a JPG, PNG, GIF or WebP photo.');
        expect(document.body.querySelector('[role="dialog"]')).toBeNull();
        expect(fileInput.value).toBe('');

        // 2. Accept image file -> FileReader opens ImageCropper -> Save Changes uploads & updates profile
        const imgFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])], 'avatar.png', { type: 'image/png' });
        await act(async () => {
          Object.defineProperty(fileInput, 'files', { value: [imgFile], configurable: true });
          fileInput.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 30));
        });

        const dialog = document.body.querySelector('[role="dialog"]')!;
        expect(dialog).toBeInTheDocument();

        const cropImg = dialog.querySelector('img') as HTMLImageElement;
        Object.defineProperty(cropImg, 'naturalWidth', { value: 400, configurable: true });
        Object.defineProperty(cropImg, 'naturalHeight', { value: 400, configurable: true });
        await act(async () => {
          cropImg.dispatchEvent(new Event('load'));
        });

        await clickElement(findButtonByText(dialog, 'Save Changes'));
        await act(async () => {
          await new Promise((r) => setTimeout(r, 30));
        });

        expect(uploadMock).toHaveBeenCalledTimes(1);
        expect(mockUpdateAvatarUrl).toHaveBeenCalledWith(
          'https://placeholder.supabase.co/storage/v1/object/public/avatars/user-1/new.jpg'
        );
        expect(removeMock).toHaveBeenCalledWith(['user-1/1700000000000.jpg']);
        expect(mockToastSuccess).toHaveBeenCalledWith('Profile picture updated.');

        // 3. Upload failure surfaces toast.error and skips updateAvatarUrl
        mockUpdateAvatarUrl.mockClear();
        uploadMock.mockResolvedValueOnce({ error: new Error('Bucket quota exceeded') });
        await act(async () => {
          Object.defineProperty(fileInput, 'files', { value: [imgFile], configurable: true });
          fileInput.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 30));
        });
        const retryDialog = document.body.querySelector('[role="dialog"]')!;
        const retryImg = retryDialog.querySelector('img') as HTMLImageElement;
        Object.defineProperty(retryImg, 'naturalWidth', { value: 400, configurable: true });
        Object.defineProperty(retryImg, 'naturalHeight', { value: 400, configurable: true });
        await act(async () => {
          retryImg.dispatchEvent(new Event('load'));
        });
        await clickElement(findButtonByText(retryDialog, 'Save Changes'));
        await act(async () => {
          await new Promise((r) => setTimeout(r, 30));
        });
        expect(mockUpdateAvatarUrl).not.toHaveBeenCalled();
        expect(mockToastError).toHaveBeenCalledWith('Bucket quota exceeded');
      } finally {
        restoreImage();
        consoleErrorSpy.mockRestore();
      }
    });
  });

  describe('PersonalInfoForm & ProfileSection', () => {
    it('PersonalInfoForm renders student academic program and fallback labels for missing fields', async () => {
      const handle = await renderClient(
        <PersonalInfoForm
          role="patron"
          initialProfile={{
            full_name: 'Juan Dela Cruz',
            student_id: '2026-0012',
            email: 'juan@lumina.edu',
            status: 'ACTIVE',
          }}
          addressValue="123 Taft Ave"
          phoneValue="09171234567"
          departmentValue="BS Information Technology"
        />
      );

      expect(handle.container).toHaveTextContent('Juan Dela Cruz');
      expect(handle.container).toHaveTextContent('2026-0012');
      expect(handle.container).toHaveTextContent('juan@lumina.edu');
      expect(handle.container).toHaveTextContent('ACTIVE');
      expect(handle.container).toHaveTextContent('09171234567');
      expect(handle.container).toHaveTextContent('123 Taft Ave');
      expect(handle.container).toHaveTextContent('Academic Program');
      expect(handle.container).toHaveTextContent('BS Information Technology');

      // Non-student hides Academic Program and shows fallbacks when values are null/empty
      await handle.rerender(
        <PersonalInfoForm
          role="librarian"
          initialProfile={{
            full_name: null,
            student_id: null,
            email: null,
            status: 'PENDING',
          }}
          addressValue=""
          phoneValue=""
          departmentValue=""
        />
      );

      expect(handle.container).toHaveTextContent('Not Set');
      expect(handle.container).toHaveTextContent('NOT-ASSIGNED');
      expect(handle.container).toHaveTextContent('No Email');
      expect(handle.container).toHaveTextContent('PENDING');
      expect(handle.container).not.toHaveTextContent('Academic Program');
    });

    it('PersonalInfoForm wraps long institutional email addresses cleanly on small viewports', async () => {
      const { container } = await renderClient(
        <PersonalInfoForm
          role="patron"
          initialProfile={{
            full_name: 'Paolo Ian Bautista',
            student_id: 'STU-20220271',
            email: 'demo.bautista.20220271@alabang.sti.edu.ph',
            status: 'ACTIVE',
          }}
          addressValue="Cupang"
          phoneValue="0917"
          departmentValue="BS Computer Science"
        />
      );

      const emailNode = Array.from(container.querySelectorAll('dd')).find((dd) =>
        dd.textContent?.includes('demo.bautista.20220271@alabang.sti.edu.ph')
      );
      expect(emailNode).toHaveClass('break-all');
    });

    it('ProfileSection uses two responsive equal-height cards, shrink-0 side icons, and displays department', async () => {
      const { container } = await renderClient(
        <PreferencesProvider initialPreferences={{ loaded: true }}>
          <ProfileSection
            role="super_admin"
            initialProfile={{
              full_name: 'Admin User',
              avatar_url: null,
              address: 'Admin Bldg',
              phone: '09170001111',
              department: 'Library Services',
              status: 'ACTIVE',
              student_id: 'ADMIN-01',
              email: 'admin@lumina.edu',
            }}
          />
        </PreferencesProvider>
      );

      expect(container).toHaveTextContent('Admin User');
      expect(container).toHaveTextContent('Current Membership');
      expect(container).toHaveTextContent('Super Admin');
      expect(container).toHaveTextContent('Library Services');
      expect(container).toHaveTextContent('Account Access');
      expect(container).toHaveTextContent('Your account credentials and access permissions are managed by the system.');
      expect(container.querySelector('a[href="/security"]')).toBeNull();
      expect(container.firstElementChild?.className).not.toContain('max-w-3xl');
      const grid = container.querySelector('.lg\\:grid-cols-12')!;
      expect(grid).toHaveClass('grid-cols-1');
      // Two equal-height cards: identity (photo, membership, access) beside details
      expect(grid.className).not.toContain('items-start');
      expect(grid.children).toHaveLength(2);
      expect(grid.children[0]).toHaveTextContent('Profile Identity');
      expect(grid.children[0]).toHaveTextContent('Current Membership');
      expect(grid.children[0]).toHaveTextContent('Account Access');
      expect(grid.children[1].querySelector('dl')).toHaveTextContent('admin@lumina.edu');
      // Label rows share one height whether or not they carry a help button
      for (const dt of container.querySelectorAll('dt')) expect(dt).toHaveClass('min-h-6');
      const iconContainers = container.querySelectorAll('.h-10.w-10');
      expect(iconContainers).toHaveLength(2);
      for (const box of iconContainers) {
        expect(box).toHaveClass('shrink-0');
      }
    });

  });

  describe('PoliciesSection', () => {
    const baseSettings: PolicySetting[] = [
      { id: 'set-1', key: 'borrow_period_days', value: '5', description: 'Borrowing days', updated_at: '' },
      // A stale out-of-range value, so the box can be edited and snapped.
      { id: 'set-2', key: 'max_borrow_limit', value: '14', description: 'Max borrow', updated_at: '' },
      { id: 'set-3', key: 'overdue_fine_per_day', value: '5', description: 'Fine', updated_at: '' },
      { id: 'set-4', key: 'hold_expiry_days', value: '7', description: 'Hold expiry', updated_at: '' },
    ];
    const baseCategories: Category[] = [
      { id: 'cat-1', name: 'Science', slug: 'science', description: 'Science books', created_at: '' },
    ];

    it('renders categories for super_admin, allows editing & committing policies, and blocks invalid drafts', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      } as Response);

      let handle!: Awaited<ReturnType<typeof renderClient>>;
      await act(async () => {
        handle = await renderClient(
          <PoliciesSection
            role="super_admin"
            settingsPromise={Promise.resolve(baseSettings)}
            categoriesPromise={Promise.resolve(baseCategories)}
          />
        );
      });

      expect(handle.container).toHaveTextContent(DEFAULT_POLICIES.borrow_period_days.label);
      expect(handle.container).toHaveTextContent('Lifecycle');

      // Edit Maximum Books Allowed from 14 -> 3
      const inputs = Array.from(handle.container.querySelectorAll('input')) as HTMLInputElement[];
      const borrowInput = inputs.find((inp) => inp.value === '14')!;
      expect(borrowInput).toBeDefined();

      await typeIntoInput(borrowInput, '3');
      expect(handle.container).toHaveTextContent('1 unsaved changes');

      // Attempting to switch category opens Unsaved Policy Changes dialog
      await clickElement(findButtonByText(handle.container, 'Reservations'));
      const unsavedDialog = document.body.querySelector('[role="dialog"]');
      expect(unsavedDialog).toHaveTextContent('Unsaved Policy Changes');
      await clickElement(findButtonByText(unsavedDialog!, 'Cancel'));

      // Review Changes opens PolicyCommitModal
      await clickElement(findButtonByText(handle.container, 'Review Changes'));
      const commitDialog = document.body.querySelector('[role="dialog"]')!;
      expect(commitDialog).toBeInTheDocument();

      const reasonTextarea = commitDialog.querySelector('textarea') as HTMLTextAreaElement;
      await typeIntoInput(reasonTextarea, 'Extend semester borrow period');
      const confirmBtn = Array.from(commitDialog.querySelectorAll('button')).find((b) =>
        b.textContent?.toLowerCase().includes('confirm') || b.textContent?.toLowerCase().includes('commit') || b.textContent?.toLowerCase().includes('apply')
      )!;
      expect(confirmBtn).toBeDefined();
      await clickElement(confirmBtn);

      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/admin/policy-settings',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        })
      );
      expect(mockToastSuccess).toHaveBeenCalledWith('Changes synchronized');
    });

    it('hides Lifecycle for non-super_admin and disables policy inputs for students', async () => {
      let handle!: Awaited<ReturnType<typeof renderClient>>;
      await act(async () => {
        handle = await renderClient(
          <PoliciesSection
            role="patron"
            settingsPromise={Promise.resolve(baseSettings)}
            categoriesPromise={Promise.resolve(baseCategories)}
          />
        );
      });

      expect(handle.container).not.toHaveTextContent('Lifecycle');
      const inputs = Array.from(handle.container.querySelectorAll('input')) as HTMLInputElement[];
      expect(inputs.length).toBeGreaterThan(0);
      expect(inputs.every((inp) => inp.disabled)).toBe(true);
    });

    it('switches to Lifecycle tab for super_admin and renders AnnualResetTool, RunMaintenanceTool, and TestEmailTool', async () => {
      let handle!: Awaited<ReturnType<typeof renderClient>>;
      await act(async () => {
        handle = await renderClient(
          <PoliciesSection
            role="super_admin"
            settingsPromise={Promise.resolve(baseSettings)}
            categoriesPromise={Promise.resolve(baseCategories)}
          />
        );
      });

      await clickElement(findButtonByText(handle.container, 'Lifecycle'));
      expect(handle.container).toHaveTextContent('Semestral Account Reset');
      expect(handle.container).toHaveTextContent('Archive Old Records');
      expect(handle.container).toHaveTextContent('Email Dispatch');
      expect(handle.container).toHaveTextContent('Email Configuration Test');
    });

    it('supports discarding policy edits, Discard & Move across categories, and resolving realtime conflicts', async () => {
      let handle!: Awaited<ReturnType<typeof renderClient>>;
      await act(async () => {
        handle = await renderClient(
          <PoliciesSection
            role="super_admin"
            settingsPromise={Promise.resolve(baseSettings)}
            categoriesPromise={Promise.resolve(baseCategories)}
          />
        );
      });

      const borrowInput = Array.from(handle.container.querySelectorAll('input')).find(
        (inp) => (inp as HTMLInputElement).value === '14'
      ) as HTMLInputElement;

      // 1. Typing past the max snaps back to the max; an invalid (empty) box disables Review Changes
      await typeIntoInput(borrowInput, '2');
      await typeIntoInput(borrowInput, '999');
      expect(borrowInput.value).toBe(borrowInput.max);
      // Snapping to the max (5) differs from the saved 14, so it counts as one change.
      expect(handle.container).toHaveTextContent('1 unsaved changes');
      await typeIntoInput(borrowInput, '2');
      expect(findButtonByText(handle.container, 'Review Changes')).not.toBeDisabled();
      await typeIntoInput(borrowInput, '');
      expect(findButtonByText(handle.container, 'Review Changes')).toBeDisabled();

      // Fix to valid value and Discard
      await typeIntoInput(borrowInput, '3');
      await clickElement(findButtonByText(handle.container, 'Discard'));
      expect(mockToastSuccess).toHaveBeenCalledWith('All unsaved changes discarded');
      expect(handle.container).not.toHaveTextContent('unsaved changes');

      // 2. Edit again and Discard & Move to Reservations
      const refreshedBorrowInput = Array.from(handle.container.querySelectorAll('input')).find(
        (inp) => (inp as HTMLInputElement).value === '14'
      ) as HTMLInputElement;
      await typeIntoInput(refreshedBorrowInput, '4');
      await clickElement(findButtonByText(handle.container, 'Reservations'));
      const unsavedDialog = document.body.querySelector('[role="dialog"]')!;
      await clickElement(findButtonByText(unsavedDialog, 'Discard & Move'));
      expect(mockToastSuccess).toHaveBeenCalledWith('Changes discarded');
      expect(handle.container).toHaveTextContent('Simulation Engine');

      // 3. Conflict resolution when server value updates while an edit is open
      const holdInput = Array.from(handle.container.querySelectorAll('input')).find(
        (inp) => (inp as HTMLInputElement).value === '7'
      ) as HTMLInputElement;
      await typeIntoInput(holdInput, '10');

      const updatedSettings = baseSettings.map((s) =>
        s.key === 'hold_expiry_days' ? { ...s, value: '5' } : s
      );
      await act(async () => {
        await handle.rerender(
          <PoliciesSection
            role="super_admin"
            settingsPromise={Promise.resolve(updatedSettings)}
            categoriesPromise={Promise.resolve(baseCategories)}
          />
        );
      });

      const conflictAlert = handle.container.querySelector('[role="alert"]');
      expect(conflictAlert).toHaveTextContent('Another administrator changed');
      expect(findButtonByText(handle.container, 'Review Changes')).toBeDisabled();

      await clickElement(findButtonByText(handle.container, 'Keep my edit'));
      expect(handle.container.querySelector('[role="alert"]')).toBeNull();
      expect(findButtonByText(handle.container, 'Review Changes')).not.toBeDisabled();
    });
  });
});
