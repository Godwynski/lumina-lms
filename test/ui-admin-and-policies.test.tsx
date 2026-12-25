import * as React from 'react';
import { act } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  renderClient,
  cleanupClients,
  clickElement,
  typeIntoInput,
  pressKey,
} from './helpers/render';
import { liveSocket, withLive } from './helpers/realtime';

// --- External boundary mocks ---
const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
const mockRouterRefresh = vi.fn();

function useReactiveSearchParams() {
  const [search, setSearch] = React.useState(() =>
    typeof window !== 'undefined' ? window.location.search : ''
  );
  React.useEffect(() => {
    const origReplace = window.history.replaceState.bind(window.history);
    const notify = () => setSearch(window.location.search);
    window.history.replaceState = (...args) => {
      origReplace(...args);
      notify();
    };
    window.addEventListener('popstate', notify);
    return () => {
      window.history.replaceState = origReplace;
      window.removeEventListener('popstate', notify);
    };
  }, []);
  return React.useMemo(() => new URLSearchParams(search), [search]);
}

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterReplace,
    refresh: mockRouterRefresh,
  }),
  useSearchParams: () => useReactiveSearchParams(),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockToastWarning = vi.fn();
const mockToastInfo = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
    warning: (...args: unknown[]) => mockToastWarning(...args),
    info: (...args: unknown[]) => mockToastInfo(...args),
  },
}));

const mockCreateClient = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => mockCreateClient(),
}));

const mockGetBookPublicDetails = vi.fn();
vi.mock('@/lib/actions/catalog', () => ({
  getBookPublicDetails: (...args: unknown[]) => mockGetBookPublicDetails(...args),
  getBookAdminDetails: vi.fn(),
  getCategories: vi.fn(),
}));

import { IdentityListManager } from '@/components/admin/policies/IdentityListManager';
import { SupportFAQManager } from '@/components/admin/policies/SupportFAQManager';
import { PolicyField } from '@/components/admin/policies/PolicyField';
import { PolicyLayout } from '@/components/admin/policies/PolicyLayout';
import { PolicyCommitModal } from '@/components/admin/PolicyCommitModal';
import { AuditLogClient } from '@/components/admin/AuditLogClient';
// AuditLogClient loads this window on demand. Loading it here keeps a slow disk out of the tests' 1-second waits.
import '@/components/catalog/BookDetailModal';
import { readAuditFilters } from '@/components/admin/audit-filters';
import { AuditLogExportModal } from '@/components/admin/AuditLogExportModal';
import { AuditSubjectFilter, AuditSubjectChip } from '@/components/admin/AuditSubjectFilter';
import { CategoryManagement } from '@/components/admin/CategoryManagement';
import { CategoryDialog } from '@/components/admin/categories/CategoryDialog';
import { CategoryItem, CategoryRowEditor } from '@/components/admin/categories/CategoryItem';
import { EMPTY_ANNOUNCEMENT, SystemAnnouncement } from '@/components/admin/system-announcement';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Category, PolicySetting } from '@/types/admin';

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

const auditFilters = (set: Record<string, string> = {}) => readAuditFilters(new URLSearchParams(set));

describe('Admin & Policies UI Components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateClient.mockReturnValue({
      channel: vi.fn().mockReturnValue({
        on: vi.fn().mockReturnThis(),
        subscribe: vi.fn().mockReturnThis(),
      }),
      removeChannel: vi.fn(),
    });
  });

  afterEach(() => {
    cleanupClients();
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 1. IdentityListManager
  // ───────────────────────────────────────────────────────────────────────────
  describe('IdentityListManager', () => {
    it('renders JSON and comma-separated lists, New badges, and empty state', async () => {
      const initial = JSON.stringify(['BS Computer Science']);
      const current = JSON.stringify(['BS Computer Science', 'BS Data Science']);

      const handle = await renderClient(
        <IdentityListManager
          value={current}
          initialValue={initial}
          onChange={vi.fn()}
          disabled={false}
        />
      );

      expect(handle.container).toHaveTextContent('2 Registered Programs');
      expect(handle.container).toHaveTextContent('BS Computer Science');
      expect(handle.container).toHaveTextContent('BS Data Science');
      expect(handle.container).toHaveTextContent('New');

      await handle.rerender(
        <IdentityListManager
          value="BSIT, BSIS"
          initialValue="BSIT"
          onChange={vi.fn()}
          disabled={false}
        />
      );
      expect(handle.container).toHaveTextContent('BSIT');
      expect(handle.container).toHaveTextContent('BSIS');

      await handle.rerender(
        <IdentityListManager value="[]" initialValue="[]" onChange={vi.fn()} disabled={false} />
      );
      expect(handle.container).toHaveTextContent('0 Registered Programs');
      expect(handle.container).toHaveTextContent('No Academic Programs');
    });

    it('adds, edits, validates duplicates/length, and removes entries', async () => {
      const onChange = vi.fn();
      const initial = JSON.stringify(['BS Computer Science']);

      const handle = await renderClient(
        <IdentityListManager
          value={initial}
          initialValue={initial}
          onChange={onChange}
          disabled={false}
        />
      );

      // Open Add dialog
      await clickElement(findButtonByText(handle.container, 'Add Program'));
      expect(document.body).toHaveTextContent('Add Academic Program');

      const dialogInput = document.body.querySelector(
        'input[placeholder="e.g. BS Computer Science"]'
      ) as HTMLInputElement;
      const submitAddBtn = Array.from(document.body.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Add Program' && b.closest('[role="dialog"]')
      ) as HTMLButtonElement;

      // Empty is invalid (disabled)
      expect(submitAddBtn).toBeDisabled();

      // Over 60 chars disables submit
      await typeIntoInput(dialogInput, 'A'.repeat(61));
      expect(document.body).toHaveTextContent('61/60');
      expect(submitAddBtn).toBeDisabled();

      // A duplicate is explained under the field and does not call onChange
      await typeIntoInput(dialogInput, 'BS Computer Science');
      expect(submitAddBtn).not.toBeDisabled();
      await clickElement(submitAddBtn);
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('"BS Computer Science" is already in the list');
      expect(dialogInput).toHaveAttribute('aria-invalid', 'true');
      expect(document.activeElement).toBe(dialogInput);
      expect(onChange).not.toHaveBeenCalled();

      // Valid new entry; Enter submits the form
      await typeIntoInput(dialogInput, 'BS Information Systems');
      await act(async () => dialogInput.form!.requestSubmit());
      expect(onChange).toHaveBeenCalledWith(
        JSON.stringify(['BS Computer Science', 'BS Information Systems'])
      );

      // Edit existing entry
      const editBtn = handle.container.querySelector('button[aria-label="Edit program name"]');
      await clickElement(editBtn);
      expect(document.body).toHaveTextContent('Edit Program');

      const editInput = document.body.querySelector(
        'input[placeholder="e.g. BS Computer Science"]'
      ) as HTMLInputElement;
      const saveChangesBtn = findButtonByText(document.body, 'Save Changes')!;
      // Unchanged name keeps Save Changes disabled
      expect(saveChangesBtn).toBeDisabled();

      await typeIntoInput(editInput, 'BS Computer Engineering');
      expect(saveChangesBtn).not.toBeDisabled();
      await clickElement(saveChangesBtn);
      expect(onChange).toHaveBeenCalledWith(JSON.stringify(['BS Computer Engineering']));

      // Remove entry
      const removeBtn = handle.container.querySelector('button[aria-label="Remove program"]');
      await clickElement(removeBtn);
      expect(onChange).toHaveBeenCalledWith(JSON.stringify([]));
      // Nothing is saved until the changes are reviewed, so no step claims success
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    it('gives the focus back to the button that opened the pop-up, also when a field takes it first', async () => {
      const handle = await renderClient(
        <IdentityListManager value="[]" initialValue="[]" onChange={vi.fn()} disabled={false} />
      );
      const add = findButtonByText(handle.container, 'Add Program')!;
      // jsdom has no layout; the dialog only returns to a control that is on screen.
      add.getClientRects = () => [{ width: 100, height: 36 }] as unknown as DOMRectList;
      const field = () => document.body.querySelector('[role="dialog"] input') as HTMLInputElement;

      add.focus();
      await clickElement(add);
      expect(document.activeElement).toBe(field());
      await typeIntoInput(field(), 'BS Nursing');
      await act(async () => field().form!.requestSubmit());
      await vi.waitFor(() => expect(document.activeElement).toBe(add));

      // Again, closed without saving
      await clickElement(add);
      expect(document.activeElement).toBe(field());
      await pressKey(field(), 'Escape');
      await vi.waitFor(() => expect(document.activeElement).toBe(add));
    });

    it('supports bulk editing: add row, edit, remove, discard, and save deduplicated', async () => {
      const onChange = vi.fn();
      const initial = JSON.stringify(['BSCS', 'BSIT']);

      const handle = await renderClient(
        <IdentityListManager
          value={initial}
          initialValue={initial}
          onChange={onChange}
          disabled={false}
        />
      );

      await clickElement(findButtonByText(handle.container, 'Bulk Management'));
      expect(handle.container).toHaveTextContent('Edit course and program names directly');

      // Nothing to save until something changes, as in Categories
      expect(findButtonByText(handle.container, 'Save Changes')).toBeDisabled();

      // Add a blank row and type a duplicate + discard
      await clickElement(findButtonByText(handle.container, 'Add Row'));
      let inputs = handle.container.querySelectorAll('input');
      expect(inputs).toHaveLength(3);
      await clickElement(findButtonByText(handle.container, 'Discard'));
      expect(handle.container).not.toHaveTextContent('Edit course and program names directly');

      // Re-enter bulk edit, add duplicate + blank, and save
      await clickElement(findButtonByText(handle.container, 'Bulk Management'));
      await clickElement(findButtonByText(handle.container, 'Add Row'));
      await clickElement(findButtonByText(handle.container, 'Add Row'));
      inputs = handle.container.querySelectorAll('input');
      await typeIntoInput(inputs[2] as HTMLInputElement, '  BSCS  ');
      await typeIntoInput(inputs[3] as HTMLInputElement, '  BSIS  ');

      expect(findButtonByText(handle.container, 'Save Changes')).toBeEnabled();
      await clickElement(findButtonByText(handle.container, 'Save Changes'));
      expect(onChange).toHaveBeenCalledWith(JSON.stringify(['BSCS', 'BSIT', 'BSIS']));
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });

    it('treats names differing only in letter case as the same program, like the server does', async () => {
      const onChange = vi.fn();
      const initial = JSON.stringify(['BSIT', 'BS Computer Science']);
      const handle = await renderClient(
        <IdentityListManager value={initial} initialValue={initial} onChange={onChange} disabled={false} />
      );
      const input = () => document.body.querySelector('input[placeholder="e.g. BS Computer Science"]') as HTMLInputElement;
      const dialogBtn = (text: string) => Array.from(document.body.querySelectorAll('[role="dialog"] button'))
        .find((b) => b.textContent?.trim() === text) as HTMLButtonElement;

      // Add: case/space-only variant is refused and names the existing entry.
      await clickElement(findButtonByText(handle.container, 'Add Program'));
      await typeIntoInput(input(), '  bsit ');
      await clickElement(dialogBtn('Add Program'));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('"BSIT" is already in the list');
      expect(onChange).not.toHaveBeenCalled();
      expect(document.body).toHaveTextContent('Add Academic Program');
      await pressKey(input(), 'Escape');

      // Edit: renaming one program onto another (different case) is refused.
      const editBtns = handle.container.querySelectorAll('button[aria-label="Edit program name"]');
      await clickElement(editBtns[1]);
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toBeNull();
      await typeIntoInput(input(), 'Bsit');
      await clickElement(dialogBtn('Save Changes'));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('"BSIT" is already in the list');
      expect(onChange).not.toHaveBeenCalled();

      // Edit: fixing the case of the same program is allowed.
      await typeIntoInput(input(), 'BS COMPUTER SCIENCE');
      await clickElement(dialogBtn('Save Changes'));
      expect(onChange).toHaveBeenCalledWith(JSON.stringify(['BSIT', 'BS COMPUTER SCIENCE']));

      // Bulk save keeps only the first of case-only duplicates.
      await clickElement(findButtonByText(handle.container, 'Bulk Management'));
      await clickElement(findButtonByText(handle.container, 'Add Row'));
      await clickElement(findButtonByText(handle.container, 'Add Row'));
      const rows = handle.container.querySelectorAll('input');
      await typeIntoInput(rows[2] as HTMLInputElement, 'bsit');
      await typeIntoInput(rows[3] as HTMLInputElement, 'BS Nursing');
      await clickElement(findButtonByText(handle.container, 'Save Changes'));
      expect(onChange).toHaveBeenLastCalledWith(JSON.stringify(['BSIT', 'BS Computer Science', 'BS Nursing']));
      expect(mockToastSuccess).not.toHaveBeenCalled();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 2. SupportFAQManager
  // ───────────────────────────────────────────────────────────────────────────
  describe('SupportFAQManager', () => {
    const initialFaqs = [
      { question: 'How do I borrow?', answer: 'Present your QR card.' },
      { question: 'What is the fine?', answer: '5 PHP per day.' },
    ];

    it('renders FAQs, badges for New/Edited, and empty state', async () => {
      const modifiedFaqs = [
        { question: 'How do I borrow?', answer: 'Present your digital card.' },
        { question: 'Where is the desk?', answer: 'Ground floor.' },
      ];

      const handle = await renderClient(
        <SupportFAQManager
          value={JSON.stringify(modifiedFaqs)}
          initialValue={JSON.stringify(initialFaqs)}
          onChange={vi.fn()}
          disabled={false}
        />
      );

      expect(handle.container).toHaveTextContent('2 questions');
      expect(handle.container).toHaveTextContent('Edited');
      expect(handle.container).toHaveTextContent('New');
      expect(handle.container).toHaveTextContent('Removed when you save');
      expect(handle.container).toHaveTextContent('Q: What is the fine?');
      // Edit and Remove drop below the answer before they push the row off a narrow screen.
      const row = handle.container.querySelector('button[aria-label="Edit FAQ"]')!.closest('li')!;
      expect(row).toHaveClass('flex-wrap');
      expect(row.firstElementChild).toHaveClass('min-w-0', 'flex-1', 'basis-36');

      await handle.rerender(
        <SupportFAQManager value="[]" initialValue="[]" onChange={vi.fn()} disabled={false} />
      );
      expect(handle.container).toHaveTextContent('No FAQs yet. Add a question that patrons often ask.');
    });

    it('adds, edits, removes, and restores FAQ entries with validation', async () => {
      const onChange = vi.fn();
      const handle = await renderClient(
        <SupportFAQManager
          value={JSON.stringify([initialFaqs[0]])}
          initialValue={JSON.stringify(initialFaqs)}
          onChange={onChange}
          disabled={false}
        />
      );

      // Add FAQ
      await clickElement(findButtonByText(handle.container, 'Add FAQ'));
      const qInput = document.body.querySelector(
        'input[placeholder="How do I borrow a book?"]'
      ) as HTMLInputElement;
      const aTextarea = document.body.querySelector(
        'textarea[placeholder="Enter the detailed answer here..."]'
      ) as HTMLTextAreaElement;
      const modalAddBtn = Array.from(document.body.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Add FAQ' && b.closest('[role="dialog"]')
      ) as HTMLButtonElement;

      expect(modalAddBtn).toBeDisabled();
      await typeIntoInput(qInput, 'Can I renew?');
      expect(modalAddBtn).toBeDisabled();
      await typeIntoInput(aTextarea, 'Yes, up to 2 times.');
      expect(modalAddBtn).not.toBeDisabled();

      // Exceeding max length disables save
      await typeIntoInput(qInput, 'Q'.repeat(121));
      expect(modalAddBtn).toBeDisabled();

      await typeIntoInput(qInput, 'Can I renew?');
      await clickElement(modalAddBtn);
      expect(onChange).toHaveBeenCalledWith(
        JSON.stringify([initialFaqs[0], { question: 'Can I renew?', answer: 'Yes, up to 2 times.' }])
      );

      // Edit FAQ
      const editBtn = handle.container.querySelector('button[aria-label="Edit FAQ"]');
      await clickElement(editBtn);
      expect(document.body).toHaveTextContent('Edit FAQ');
      const editAnswer = document.body.querySelector(
        'textarea[placeholder="Enter the detailed answer here..."]'
      ) as HTMLTextAreaElement;
      await typeIntoInput(editAnswer, 'Show your QR code at the desk.');
      await clickElement(findButtonByText(document.body, 'Save Changes'));
      expect(onChange).toHaveBeenCalledWith(
        JSON.stringify([{ question: 'How do I borrow?', answer: 'Show your QR code at the desk.' }])
      );

      // Remove FAQ
      const removeBtn = handle.container.querySelector('button[aria-label="Remove FAQ"]');
      await clickElement(removeBtn);
      expect(onChange).toHaveBeenCalledWith(JSON.stringify([]));

      // Restore pending removal FAQ
      const restoreBtn = handle.container.querySelector('button[aria-label="Restore FAQ"]');
      await clickElement(restoreBtn);
      expect(onChange).toHaveBeenCalledWith(JSON.stringify([initialFaqs[0], initialFaqs[1]]));
    });

    it('hides mutation controls when disabled', async () => {
      const handle = await renderClient(
        <SupportFAQManager
          value={JSON.stringify([initialFaqs[0]])}
          initialValue={JSON.stringify(initialFaqs)}
          onChange={vi.fn()}
          disabled={true}
        />
      );

      expect(findButtonByText(handle.container, 'Add FAQ')).toBeUndefined();
      expect(handle.container.querySelector('button[aria-label="Edit FAQ"]')).toBeNull();
      expect(handle.container.querySelector('button[aria-label="Remove FAQ"]')).toBeNull();
      expect(handle.container.querySelector('button[aria-label="Restore FAQ"]')).toBeNull();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 3. PolicyCommitModal
  // ───────────────────────────────────────────────────────────────────────────
  describe('PolicyCommitModal', () => {
    it('renders scalar and JSON array diffs, validates 10-char audit reason, and submits', async () => {
      const onConfirm = vi.fn();
      const onClose = vi.fn();

      await renderClient(
        <PolicyCommitModal
          isOpen={true}
          onClose={onClose}
          onConfirm={onConfirm}
          changedKeys={['borrow_period_days', 'academic_programs', 'student_faq_list']}
          initialValues={{
            borrow_period_days: '14',
            academic_programs: JSON.stringify(['BSCS', 'BSIT']),
            student_faq_list: JSON.stringify([
              { question: 'Q1', answer: 'A1' },
              { question: 'Q2', answer: 'A2' },
            ]),
          }}
          formData={{
            borrow_period_days: '21',
            academic_programs: JSON.stringify(['BSCS', 'BSIS']),
            student_faq_list: JSON.stringify([
              { question: 'Q2', answer: 'A2' },
              { question: 'Q1', answer: 'A1' },
            ]),
          }}
          loading={false}
        />
      );

      expect(document.body).toHaveTextContent('Review Updates');
      expect(document.body).toHaveTextContent('3 changes to the system configuration');
      expect(document.body).toHaveTextContent('14');
      expect(document.body).toHaveTextContent('21');
      expect(document.body).toHaveTextContent('Added: BSIS');
      expect(document.body).toHaveTextContent('Removed: BSIT');
      expect(document.body).toHaveTextContent('Reordered collection items');

      const confirmBtn = findButtonByText(document.body, 'Confirm & Commit')!;
      const textarea = document.body.querySelector('textarea') as HTMLTextAreaElement;

      expect(document.body).toHaveTextContent('10 more characters needed.');
      expect(confirmBtn).toBeDisabled();

      await typeIntoInput(textarea, 'Too short');
      expect(document.body).toHaveTextContent('1 more character needed.');
      expect(confirmBtn).toBeDisabled();

      await typeIntoInput(textarea, 'Extending borrow period for midterms');
      expect(document.body).toHaveTextContent('This reason is kept in the audit log.');
      expect(confirmBtn).not.toBeDisabled();

      await clickElement(confirmBtn);
      expect(onConfirm).toHaveBeenCalledWith('Extending borrow period for midterms');

      await clickElement(findButtonByText(document.body, 'Cancel'));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('shows Processing spinner and disables buttons while loading', async () => {
      await renderClient(
        <PolicyCommitModal
          isOpen={true}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
          changedKeys={['borrow_period_days']}
          initialValues={{ borrow_period_days: '14' }}
          formData={{ borrow_period_days: '15' }}
          loading={true}
        />
      );

      expect(document.body).toHaveTextContent('Processing');
      expect(findButtonByText(document.body, 'Cancel')).toBeDisabled();
      expect(findButtonByText(document.body, 'Processing')).toBeDisabled();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. PolicyLayout
  // ───────────────────────────────────────────────────────────────────────────
  describe('PolicyLayout', () => {
    const baseSettings: PolicySetting[] = [
      { id: 'set-1', key: 'max_borrow_limit', value: '2', description: 'Max books', updated_at: '2026-01-01T00:00:00Z' },
      { id: 'set-2', key: 'hold_expiry_days', value: '3', description: 'Hold days', updated_at: '2026-01-01T00:00:00Z' },
      { id: 'set-3', key: 'library_closing_time', value: '17:00', description: 'Closing', updated_at: '2026-01-01T00:00:00Z' },
    ];
    const sampleCategories: Category[] = [
      { id: 'cat-1', name: 'Science', slug: 'science', description: 'Natural sciences', is_active: true },
    ];

    it('renders role-gated sidebar, switches sections, refreshes on live settings changes, and leaves the connection on unmount', async () => {
      liveSocket.reset();
      mockCreateClient.mockReturnValue({
        channel: liveSocket.channel,
        removeChannel: liveSocket.removeChannel,
      });

      const handle = await renderClient(withLive(
        <PolicyLayout
          settings={baseSettings}
          role="admin"
          categories={sampleCategories}
        />
      ));

      expect(handle.container.querySelector('main')).toBeNull();
      expect(handle.container.querySelector('h2')).toHaveTextContent('Borrowing Duration');

      // Admin does not see Lifecycle, and Reservations is a separate tab under System Core without Simulation Engine
      expect(findButtonByText(handle.container, 'Lifecycle')).toBeUndefined();
      expect(findButtonByText(handle.container, 'Reservations')).toBeDefined();
      expect(handle.container).toHaveTextContent('Borrowing Duration');
      expect(handle.container).not.toHaveTextContent('Pickup Hold Window');
      expect(handle.container).not.toHaveTextContent('Maximum Active Holds');

      // Switch to Reservations -> lists Pickup Hold Window and Maximum Active Holds as fixed outputs
      await clickElement(findButtonByText(handle.container, 'Reservations'));
      expect(handle.container).not.toHaveTextContent('Simulation Engine');
      expect(handle.container).toHaveTextContent('Pickup Hold Window');
      expect(handle.container).toHaveTextContent('Maximum Active Holds');
      expect(handle.container.querySelector('output[aria-label="Pickup Hold Window (days)"]')).toHaveTextContent('3');
      expect(handle.container.querySelector('output[aria-label="Maximum Active Holds (books)"]')).toHaveTextContent('2');

      // Switch to Categories -> resolves categoriesPromise
      await clickElement(findButtonByText(handle.container, 'Categories'));
      await act(async () => {
        await Promise.resolve();
      });
      expect(handle.container).toHaveTextContent('1 Registered Category');
      expect(handle.container).toHaveTextContent('Science');

      // Switch to Broadcasts -> Announcement + Automatic Reminders
      await clickElement(findButtonByText(handle.container, 'Broadcasts'));
      expect(handle.container).toHaveTextContent('Sends a notification right away to the people you choose.');
      expect(handle.container).toHaveTextContent('Automatic Reminders');

      // Rerender as super_admin -> Lifecycle becomes visible
      await handle.rerender(withLive(
        <PolicyLayout
          settings={baseSettings}
          role="super_admin"
          categories={sampleCategories}
        />
      ));
      await clickElement(findButtonByText(handle.container, 'Lifecycle'));
      expect(handle.container).toHaveTextContent('Semestral Account Reset');

      // A settings change made elsewhere refreshes the page once; an unrelated table does not.
      vi.useFakeTimers();
      mockRouterRefresh.mockClear();
      await liveSocket.send('lumina:staff', 'borrowing_records', 'INSERT');
      await act(async () => { vi.advanceTimersByTime(800); });
      expect(mockRouterRefresh).not.toHaveBeenCalled();
      await liveSocket.send('lumina:catalog', 'system_settings', 'UPDATE', [{ key: 'fine_per_day' }]);
      await liveSocket.send('lumina:catalog', 'categories', 'INSERT');
      await act(async () => { vi.advanceTimersByTime(800); });
      vi.useRealTimers();
      expect(mockRouterRefresh).toHaveBeenCalledTimes(1);

      handle.unmount();
      expect(liveSocket.channels.size).toBe(0);
    });

    it('tracks unsaved edits, confirms navigation discard, and commits changes via fetch', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const handle = await renderClient(
        <PolicyLayout
          settings={baseSettings}
          role="admin"
          categories={sampleCategories}
        />
      );

      // The book limit, durations and fine are fixed, so the closing time is the editable Circulation field.
      expect(handle.container.querySelector('input[aria-label="Maximum Books Allowed (books)"]')).toBeNull();
      const closingInput = handle.container.querySelector(
        'input[aria-label="Library Closing Time"]'
      ) as HTMLInputElement;
      await typeIntoInput(closingInput, '18:00');

      expect(handle.container).toHaveTextContent('1 unsaved change');
      expect(handle.container.querySelector('p[role="status"].sr-only')).toHaveTextContent('1 unsaved change');

      // Trying to switch section prompts Unsaved Policy Changes dialog
      await clickElement(findButtonByText(handle.container, 'Broadcasts'));
      expect(document.body).toHaveTextContent('Unsaved Policy Changes');
      await clickElement(findButtonByText(document.body, 'Cancel'));
      expect(handle.container).toHaveTextContent('Borrowing Duration');

      // Review Changes -> Commit Modal -> POST /api/admin/policy-settings
      await clickElement(findButtonByText(handle.container, 'Review Changes'));
      expect(document.body).toHaveTextContent('Review Updates');

      const reasonTextarea = document.body.querySelector('textarea') as HTMLTextAreaElement;
      await typeIntoInput(reasonTextarea, 'Adjusting standard term borrowing duration');
      await clickElement(findButtonByText(document.body, 'Confirm & Commit'));

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/policy-settings',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            key: 'library_closing_time',
            value: '18:00',
            description:
              'Daily closing time (Asia/Manila) used to automatically close forgotten attendance check-outs.',
            reason: 'Adjusting standard term borrowing duration',
          }),
        })
      );
      expect(mockRouterRefresh).toHaveBeenCalled();
      expect(mockToastSuccess).toHaveBeenCalledWith('Changes saved');
    });

    it('asks before a link leaves unsaved edits, and does not call its own saved value a conflict', async () => {
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const screen = (settings: Pick<PolicySetting, 'key' | 'value'>[]) => (
        <div>
          <a href="/dashboard">Dashboard</a>
          <PolicyLayout settings={settings} role="librarian" categories={sampleCategories} />
        </div>
      );
      const handle = await renderClient(screen(baseSettings));
      const follow = async () => {
        const event = new MouseEvent('click', { bubbles: true, cancelable: true });
        await act(async () => { handle.container.querySelector('a')!.dispatchEvent(event); });
        return !event.defaultPrevented;
      };
      expect(await follow()).toBe(true);
      expect(confirmSpy).not.toHaveBeenCalled();

      await typeIntoInput(handle.container.querySelector('input[aria-label="Library Closing Time"]') as HTMLInputElement, '18:00');
      expect(await follow()).toBe(false);
      expect(confirmSpy).toHaveBeenCalledTimes(1);

      // The saved value arrives through the live refresh while the edit is still held.
      await handle.rerender(screen([{ key: 'library_closing_time', value: '18:00' }]));
      expect(handle.container.querySelector('[role="alert"]')).toBeNull();
      expect(handle.container).not.toHaveTextContent('unsaved change');
    });

    it('detects concurrent server updates as conflicts and lets user keep or discard', async () => {
      const handle = await renderClient(
        <PolicyLayout
          settings={baseSettings}
          role="admin"
          categories={sampleCategories}
        />
      );

      // The book limit, durations and fine are fixed, so the closing time is the editable Circulation field.
      expect(handle.container.querySelector('input[aria-label="Maximum Books Allowed (books)"]')).toBeNull();
      const closingInput = handle.container.querySelector(
        'input[aria-label="Library Closing Time"]'
      ) as HTMLInputElement;
      await typeIntoInput(closingInput, '18:00');

      // Server pushes new value for library_closing_time while user has local edit
      await handle.rerender(
        <PolicyLayout
          settings={[
            { key: 'library_closing_time', value: '19:00' },
          ]}
          role="admin"
          categories={sampleCategories}
        />
      );

      const alert = handle.container.querySelector('[role="alert"]');
      expect(alert).toHaveTextContent('Another administrator changed');
      expect(findButtonByText(handle.container, 'Review Changes')).toBeDisabled();

      await clickElement(findButtonByText(handle.container, 'Keep my edit'));
      expect(handle.container.querySelector('[role="alert"]')).toBeNull();
      expect(findButtonByText(handle.container, 'Review Changes')).not.toBeDisabled();

      // Discard clears edits
      await clickElement(findButtonByText(handle.container, 'Discard'));
      expect(mockToastSuccess).toHaveBeenCalledWith('All unsaved changes discarded');
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 6. AuditLogClient
  // ───────────────────────────────────────────────────────────────────────────
  describe('AuditLogClient', () => {
    const sampleLog = {
      id: 'log-1',
      admin_id: 'admin-1',
      entity_type: 'book',
      entity_id: 'book-1',
      action: 'update',
      reason: 'Updated catalog metadata',
      details: {
        added: [{ title: 'Clean Code' }],
        removed: ['Old Edition'],
        source: 'manual',
      },
      old_value: { title: 'Clean Cod', copies: 2 },
      new_value: { title: 'Clean Code', copies: 3 },
      created_at: '2026-11-14T00:00:00.000Z',
      profiles: { full_name: 'Elena Reyes', email: 'elena@lumina.edu', role: 'admin' },
    };

    function renderAuditLogs() {
      return renderClient(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <AuditLogClient />
        </SWRConfig>
      );
    }

    it('renders loading skeletons, fetched rows with Manila timestamps, and expands diff details', async () => {
      let resolveFetch!: (val: Response) => void;
      const pendingPromise = new Promise<Response>((res) => {
        resolveFetch = res;
      });
      const fetchMock = vi.fn().mockReturnValue(pendingPromise);
      vi.stubGlobal('fetch', fetchMock);

      const handle = await renderAuditLogs();
      expect(handle.container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

      await act(async () => {
        resolveFetch({
          ok: true,
          json: async () => ({ logs: [sampleLog], total: 25 }),
        } as Response);
      });

      expect(handle.container).toHaveTextContent('2026-11-14 08:00:00');
      expect(handle.container).toHaveTextContent('Elena Reyes');
      expect(handle.container).toHaveTextContent('Updated catalog metadata');
      expect(handle.container).toHaveTextContent('Showing 1-20 of 25');

      // Expand diff row
      const viewBtn = handle.container.querySelector('button[aria-label^="View details"]');
      await clickElement(viewBtn);
      expect(handle.container).toHaveTextContent('Added Elements');
      expect(handle.container).toHaveTextContent('Clean Code');
      expect(handle.container).toHaveTextContent('Removed Elements');
      expect(handle.container).toHaveTextContent('Old Edition');
      expect(handle.container).toHaveTextContent('Value Changes');

      // Collapse diff row
      const hideBtn = handle.container.querySelector('button[aria-label^="Hide details"]');
      await clickElement(hideBtn);
      expect(handle.container).not.toHaveTextContent('Added Elements');
    });

    it('shows empty state and surfaces 403 error toast', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ logs: [], total: 0 }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const handle = await renderAuditLogs();
      await vi.waitFor(() => {
        expect(handle.container).toHaveTextContent('No entries yet');
      });
      // Nothing is filtered yet, so there is nothing to adjust or clear
      expect(handle.container).not.toHaveTextContent('Try adjusting');
      expect(findButtonByText(handle.container, 'Clear all filters')).toBeFalsy();

      await typeIntoInput(handle.container.querySelector<HTMLInputElement>('input[type="search"]')!, 'zzz');
      await vi.waitFor(() => {
        expect(handle.container).toHaveTextContent('No Entries Found');
      });
      expect(handle.container).toHaveTextContent('Try adjusting your search or filters.');
      expect(findButtonByText(handle.container, 'Clear all filters')).toBeTruthy();

      cleanupClients();

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 403,
          json: async () => ({ error: 'Forbidden' }),
        })
      );
      await renderAuditLogs();
      await vi.waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith(
          'Your session may have ended, or your account cannot view audit logs. Sign in again.'
        );
      });
    });

    it('debounces search, validates advanced filter dates, clears filters, and opens Export modal', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ logs: [sampleLog], total: 1 }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const handle = await renderAuditLogs();
      await vi.waitFor(() => {
        expect(handle.container).toHaveTextContent('Elena Reyes');
      });

      vi.useFakeTimers();
      const searchInput = handle.container.querySelector(
        'input[placeholder="Search records, names, or actions…"]'
      ) as HTMLInputElement;
      await typeIntoInput(searchInput, 'catalog');
      await act(async () => {
        vi.advanceTimersByTime(450);
      });
      vi.useRealTimers();

      await vi.waitFor(() => {
        expect(
          fetchMock.mock.calls.some(([url]) => String(url).includes('query=catalog'))
        ).toBe(true);
      });

      // Open Advanced Filters modal and validate date bounds
      await clickElement(findButtonByText(handle.container, 'Filters'));
      expect(document.body).toHaveTextContent('Advanced Audit Filters');

      const startInput = document.body.querySelector('#audit-start-date') as HTMLInputElement;
      const endInput = document.body.querySelector('#audit-end-date') as HTMLInputElement;

      await typeIntoInput(startInput, '2026-11-10');
      await typeIntoInput(endInput, '2026-11-05');
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('End date cannot be before start date');

      await typeIntoInput(endInput, '2026-11-14');
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toBeNull();

      // Clear all filters via modal Clear all button, then close modal
      await clickElement(findButtonByText(document.body, 'Clear all'));
      expect(startInput).toHaveValue('');
      expect(endInput).toHaveValue('');
      expect(mockToastSuccess).not.toHaveBeenCalled();
      await clickElement(findButtonByText(document.body, 'Done'));

      // Open Export modal
      await clickElement(findButtonByText(handle.container, 'Export'));
      expect(document.body).toHaveTextContent('Export Audit Logs');
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 7. AuditLogExportModal
  // ───────────────────────────────────────────────────────────────────────────
  describe('AuditLogExportModal', () => {
    it('configures export format, date range, sort order & columns, triggers download, and validates empty columns', async () => {
      const onClose = vi.fn();

      await renderClient(
        <AuditLogExportModal
          onClose={onClose}
          totalCount={1068}
          sort="newest"
          filters={auditFilters({ query: 'book', entityType: 'book', startDate: '2026-11-01' })}
        />
      );

      expect(document.body).toHaveTextContent('Export Audit Logs');
      expect(document.body).toHaveTextContent('Search: "book"');
      expect(document.body).toHaveTextContent('1,068 matching records');
      expect(document.body).toHaveTextContent('Customize Columns (16 / 16)');
      expect(document.body).toHaveTextContent('Copy barcode');
      expect(document.body).toHaveTextContent('Accession Number');
      expect(document.body).toHaveTextContent('Patron ID');

      // Switch format to Developer JSON and sort order to Oldest first
      await clickElement(findButtonByText(document.body, 'Developer JSON'));
      expect(findButtonByText(document.body, 'Developer JSON')).toHaveAttribute('aria-pressed', 'true');
      await clickElement(findButtonByText(document.body, 'Oldest first'));
      expect(findButtonByText(document.body, 'Oldest first')).toHaveAttribute('aria-pressed', 'true');

      // Override end date inside the modal
      const endInput = document.body.querySelector('#export-end-date') as HTMLInputElement;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(endInput, '2026-11-15');
        endInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(document.body).toHaveTextContent('2026-11-01 to 2026-11-15');
      expect(document.body).toHaveTextContent('Custom date range selected');

      // Clear columns disables Download; Select All re-enables it
      await clickElement(
        Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent === 'Clear')
      );
      expect(document.body).toHaveTextContent('Customize Columns (0 / 16)');
      expect(findButtonByText(document.body, 'Download')).toBeDisabled();

      await clickElement(findButtonByText(document.body, 'Select All'));
      expect(document.body).toHaveTextContent('Customize Columns (16 / 16)');

      let capturedHref = '';
      const createElementOrig = document.createElement.bind(document);
      const anchorSpy = vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
        const el = createElementOrig(tagName);
        if (tagName.toLowerCase() === 'a') {
          vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
            capturedHref = (el as HTMLAnchorElement).getAttribute('href') || '';
          });
        }
        return el;
      });

      await clickElement(findButtonByText(document.body, 'Download'));
      expect(capturedHref).toContain('format=json');
      expect(capturedHref).toContain('sort=oldest');
      expect(capturedHref).toContain('startDate=2026-11-01');
      expect(capturedHref).toContain('endDate=2026-11-15');
      expect(capturedHref).toContain('copy_accession');
      expect(mockToastSuccess).toHaveBeenCalledWith('Exporting customized JSON logs...');

      anchorSpy.mockRestore();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('offers export only: no import tab, file picker, or restore action', async () => {
      await renderClient(
        <AuditLogExportModal onClose={vi.fn()} sort="newest" filters={auditFilters()} />
      );
      expect(document.body).toHaveTextContent('Download');
      expect(document.body).not.toHaveTextContent('Import');
      expect(document.body).not.toHaveTextContent('Restoration');
      expect(document.body.querySelector('input[type="file"]')).toBeNull();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 8. CategoryManagement & CategoryItem
  // ───────────────────────────────────────────────────────────────────────────
  describe('CategoryManagement & CategoryItem', () => {
    const initialCategories: Category[] = [
      { id: 'c1', name: 'Fiction', slug: 'fiction', description: 'Novels and stories', is_active: true },
      { id: 'c2', name: 'Rare Books', slug: 'rare-books', description: 'Vault collection', is_active: false },
    ];

    it('renders empty state and active/archived CategoryItems with action callbacks', async () => {
      const onEdit = vi.fn();
      const onArchive = vi.fn();
      const onRestore = vi.fn();

      const handle = await renderClient(
        <TooltipProvider>
          <div>
            <CategoryItem
              category={initialCategories[0]}
              onEdit={onEdit}
              onArchive={onArchive}
              onRestore={onRestore}
            />
            <CategoryItem
              category={initialCategories[1]}
              onEdit={onEdit}
              onArchive={onArchive}
              onRestore={onRestore}
            />
          </div>
        </TooltipProvider>
      );

      expect(handle.container).toHaveTextContent('Fiction');
      expect(handle.container).toHaveTextContent('fiction');
      expect(handle.container).toHaveTextContent('Archived');

      await clickElement(handle.container.querySelector('button[aria-label="Edit category"]'));
      expect(onEdit).toHaveBeenCalledWith(initialCategories[0]);

      await clickElement(handle.container.querySelector('button[aria-label="Archive category"]'));
      expect(onArchive).toHaveBeenCalledWith('c1');

      await clickElement(handle.container.querySelector('button[aria-label="Restore category"]'));
      expect(onRestore).toHaveBeenCalledWith('c2');
    });

    it('creates, edits, archives, restores, and bulk-saves categories via fetch', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url === '/api/admin/categories' && method === 'POST') {
          const body = JSON.parse(String(init?.body));
          return new Response(
            JSON.stringify({ id: 'c3', ...body, is_active: true }),
            { status: 201 }
          );
        }
        if (url === '/api/admin/categories/c1' && method === 'PUT') {
          const body = JSON.parse(String(init?.body));
          return new Response(
            JSON.stringify({ ...initialCategories[0], ...body }),
            { status: 200 }
          );
        }
        if (url === '/api/admin/categories/c2' && method === 'PUT') {
          const body = JSON.parse(String(init?.body));
          return new Response(
            JSON.stringify({ ...initialCategories[1], ...body }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const emptyHandle = await renderClient(<CategoryManagement initialCategories={[]} />);
      expect(emptyHandle.container).toHaveTextContent('No categories defined');
      emptyHandle.unmount();

      const handle = await renderClient(
        <CategoryManagement initialCategories={initialCategories} />
      );
      expect(handle.container).toHaveTextContent('2 Registered Categories');

      // Add Category
      await clickElement(findButtonByText(handle.container, 'Add Category'));
      await typeIntoInput(document.body.querySelector('#name') as HTMLInputElement, 'History');
      await typeIntoInput(
        document.body.querySelector('#description') as HTMLInputElement,
        'World history'
      );
      const modalAddBtn = Array.from(document.body.querySelectorAll('button')).find(
        (b) => b.textContent?.includes('Add Category') && b.closest('[role="dialog"]')
      ) as HTMLButtonElement;
      await clickElement(modalAddBtn);

      expect(handle.container).toHaveTextContent('3 Registered Categories');
      expect(handle.container).toHaveTextContent('History');
      expect(mockToastSuccess).toHaveBeenCalledWith('Category added successfully');

      // Archive first category: asks first, and does nothing when declined
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
      const archiveBtns = handle.container.querySelectorAll('button[aria-label="Archive category"]');
      const putsBefore = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').length;
      await clickElement(archiveBtns[0]);
      expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Archive "'));
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').length).toBe(putsBefore);
      expect(mockToastSuccess).not.toHaveBeenCalledWith('Category archived');

      confirmSpy.mockReturnValueOnce(true);
      await clickElement(handle.container.querySelectorAll('button[aria-label="Archive category"]')[0]);
      expect(mockToastSuccess).toHaveBeenCalledWith('Category archived');
      confirmSpy.mockRestore();

      // Restore second category
      const restoreBtns = handle.container.querySelectorAll('button[aria-label="Restore category"]');
      await clickElement(restoreBtns[1]);
      expect(mockToastSuccess).toHaveBeenCalledWith('Category restored');

      // Edit first category
      const editBtns = handle.container.querySelectorAll('button[aria-label="Edit category"]');
      await clickElement(editBtns[0]);
      await typeIntoInput(
        document.body.querySelector('#name') as HTMLInputElement,
        'Literary Fiction'
      );
      await clickElement(findButtonByText(document.body, 'Save Changes'));
      expect(handle.container).toHaveTextContent('Literary Fiction');
      expect(mockToastSuccess).toHaveBeenCalledWith('Category updated successfully');

      // Bulk management: edit inline row & save
      await clickElement(findButtonByText(handle.container, 'Bulk Management'));
      const firstRowNameInput = handle.container.querySelector(
        'input[placeholder="Category Name"]'
      ) as HTMLInputElement;
      await typeIntoInput(firstRowNameInput, 'Modern Fiction');

      expect(handle.container).toHaveTextContent('1 changed');
      expect(handle.container).toHaveTextContent('Modified');

      await clickElement(findButtonByText(handle.container, 'Save Changes'));
      expect(handle.container).toHaveTextContent('Modern Fiction');
      expect(mockToastSuccess).toHaveBeenCalledWith('Updated 1 category');
    });

    it('shows a refreshed list, and keeps unsaved bulk edits when one save fails', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => String(input).endsWith('/c1')
        ? Response.json({ ...initialCategories[0], ...JSON.parse(String(init?.body)) })
        : Response.json({ error: 'A category with this name or slug already exists.' }, { status: 409 }));
      vi.stubGlobal('fetch', fetchMock);
      const handle = await renderClient(<CategoryManagement initialCategories={[initialCategories[0]]} />);
      await handle.rerender(<CategoryManagement initialCategories={initialCategories} />);
      expect(handle.container).toHaveTextContent('2 Registered Categories');

      await clickElement(findButtonByText(handle.container, 'Bulk Management'));
      const names = () => Array.from(handle.container.querySelectorAll<HTMLInputElement>('input[placeholder="Category Name"]'));
      await typeIntoInput(names()[0], 'Novels');
      await typeIntoInput(names()[1], 'Fiction');
      expect(handle.container).toHaveTextContent('2 changed');
      await clickElement(findButtonByText(handle.container, 'Save Changes'));

      // The first is saved; the refused one is still there to correct, with one message.
      expect(mockToastError.mock.calls).toEqual([['A category with this name or slug already exists.']]);
      expect(handle.container).toHaveTextContent('1 changed');
      expect(names().map((input) => input.value)).toEqual(['Novels', 'Fiction']);
      // Bulk editing never sends the archived state, so it cannot restore a category.
      expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ name: 'Fiction', slug: 'rare-books', description: 'Vault collection' });
      await clickElement(findButtonByText(handle.container, 'Discard'));
      expect(handle.container).toHaveTextContent('Novels');
      expect(handle.container).toHaveTextContent('Rare Books');
    });

    it('shows the server reason when a category save is refused, else a generic message', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response(
          JSON.stringify({ error: 'A category with this name or slug already exists.' }), { status: 409 }))
        .mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 }));
      vi.stubGlobal('fetch', fetchMock);
      const handle = await renderClient(<CategoryManagement initialCategories={[]} />);

      const submit = async () => {
        await clickElement(Array.from(document.body.querySelectorAll('[role="dialog"] button'))
          .find((b) => b.textContent?.includes('Add Category')) as HTMLButtonElement);
      };
      await clickElement(findButtonByText(handle.container, 'Add Category'));
      await typeIntoInput(document.body.querySelector('#name') as HTMLInputElement, 'History');
      await submit();
      expect(mockToastError).toHaveBeenCalledWith('A category with this name or slug already exists.');
      expect(mockToastSuccess).not.toHaveBeenCalled();
      // Dialog stays open with the typed name so the librarian can correct it.
      expect((document.body.querySelector('#name') as HTMLInputElement).value).toBe('History');

      await submit();
      expect(mockToastError).toHaveBeenLastCalledWith('Failed to create category');
      expect(handle.container).toHaveTextContent('No categories defined');
      handle.unmount();
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 9. SystemAnnouncement
  // ───────────────────────────────────────────────────────────────────────────
  describe('SystemAnnouncement', () => {
    it('validates fields, discards draft, confirms broadcast, and displays recipient count', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, count: 42 }),
      });
      vi.stubGlobal('fetch', fetchMock);

      function Announcement() {
        const [draft, setDraft] = React.useState(EMPTY_ANNOUNCEMENT);
        return <SystemAnnouncement draft={draft} onDraftChange={setDraft} />;
      }
      const handle = await renderClient(<Announcement />);

      const subjectInput = handle.container.querySelector(
        'input[placeholder="e.g. Scheduled Library Maintenance This Weekend"]'
      ) as HTMLInputElement;
      const bodyTextarea = handle.container.querySelector('textarea') as HTMLTextAreaElement;
      const sendBtn = findButtonByText(handle.container, 'Send Announcement')!;

      expect(sendBtn).toBeDisabled();
      expect(handle.container).toHaveTextContent('0/500');

      await typeIntoInput(subjectInput, 'Holiday Closure');
      expect(sendBtn).toBeDisabled();
      expect(findButtonByText(handle.container, 'Discard Draft')).toBeDefined();

      // Discard Draft resets inputs
      await clickElement(findButtonByText(handle.container, 'Discard Draft'));
      expect(subjectInput.value).toBe('');

      // Fill both fields and send
      await typeIntoInput(subjectInput, 'Library Hours');
      await typeIntoInput(bodyTextarea, 'Open until 8 PM.');
      expect(handle.container).toHaveTextContent('16/500');
      expect(sendBtn).not.toBeDisabled();

      await clickElement(sendBtn);
      expect(document.body).toHaveTextContent('Send this announcement?');
      expect(document.body).toHaveTextContent('Library Hours');
      expect(document.body).toHaveTextContent('Patrons & Library Staff');

      await clickElement(findButtonByText(document.body, 'Confirm & Send'));

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/notifications/bulk',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            target: 'students',
            title: 'Library Hours',
            content: 'Open until 8 PM.',
            type: 'SYSTEM',
            priority: 'high',
            metadata: { announcement: true },
          }),
        })
      );
      expect(document.body).toHaveTextContent('Announcement Sent');
      expect(document.body).toHaveTextContent('Sent to 42 users');

      await clickElement(findButtonByText(document.body, 'Done'));
      expect(subjectInput.value).toBe('');
      expect(bodyTextarea.value).toBe('');
    });

    it('supports controlled draft props and shows toast error on API failure', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          json: async () => ({ error: 'Broadcast service unavailable' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: false, count: 0 }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const onDraftChange = vi.fn();

      const handle = await renderClient(
        <SystemAnnouncement
          draft={{ title: 'System Alert', content: 'Maintenance tonight', target: 'all' }}
          onDraftChange={onDraftChange}
        />
      );

      const subjectInput = handle.container.querySelector(
        'input[placeholder="e.g. Scheduled Library Maintenance This Weekend"]'
      ) as HTMLInputElement;
      await typeIntoInput(subjectInput, 'Updated Alert');
      expect(onDraftChange).toHaveBeenCalledWith({
        title: 'Updated Alert',
        content: 'Maintenance tonight',
        target: 'all',
      });

      await clickElement(findButtonByText(handle.container, 'Send Announcement'));
      expect(document.body).toHaveTextContent('All Users (Everyone)');
      await clickElement(findButtonByText(document.body, 'Confirm & Send'));

      expect(mockToastError).toHaveBeenCalledWith('Broadcast service unavailable');
      expect(onDraftChange).not.toHaveBeenCalledWith(EMPTY_ANNOUNCEMENT);

      // Unconfirmed delivery keeps draft and surfaces error toast
      await clickElement(findButtonByText(document.body, 'Confirm & Send'));
      expect(mockToastError).toHaveBeenCalledWith(
        'Delivery was not confirmed. Your draft has been kept.'
      );
      expect(onDraftChange).not.toHaveBeenCalledWith(EMPTY_ANNOUNCEMENT);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 10. Coverage Expansion: Audit Export, AuditLogClient, AuditSubjectFilter,
  //     PolicyField, PolicyLayout, CategoryDialog & CategoryItem
  // ───────────────────────────────────────────────────────────────────────────
  describe('Uncovered Admin & Policies Branches', () => {
    it('AuditLogExportModal shows active filters, switches formats, toggles columns, and cancels', async () => {
      const onClose = vi.fn();

      await renderClient(
        <AuditLogExportModal
          onClose={onClose}
          sort="newest"
          filters={auditFilters({
            actionType: 'update',
            endDate: '2026-11-14',
            bookId: 'b-1',
            studentId: 's-1',
            copyId: 'c-1',
            userId: 'u-1',
          })}
        />
      );

      // Export tab filter indicators and format switches + column checkbox toggle
      expect(document.body).toHaveTextContent('Action: Update / Edit');
      expect(document.body).toHaveTextContent('... to 2026-11-14');
      expect(document.body).toHaveTextContent('Selected book, student, copy, and staff filters are included.');

      await clickElement(findButtonByText(document.body, 'Excel XLSX'));
      expect(findButtonByText(document.body, 'Excel XLSX')).toHaveAttribute('aria-pressed', 'true');
      await clickElement(findButtonByText(document.body, 'Spreadsheet CSV'));
      expect(findButtonByText(document.body, 'Spreadsheet CSV')).toHaveAttribute('aria-pressed', 'true');

      const firstCheckbox = document.body.querySelector('input[type="checkbox"]') as HTMLInputElement;
      await clickElement(firstCheckbox);
      expect(document.body).toHaveTextContent('Customize Columns (15 / 16)');

      // Cancel calls onClose
      await clickElement(findButtonByText(document.body, 'Cancel'));
      expect(onClose).toHaveBeenCalled();
    });

    it('AuditLogClient renders creation/deletion DataDiffs, string details, subject links, quick dates, chips, and generic error', async () => {
      mockGetBookPublicDetails.mockResolvedValue({
        book: {
          id: 'book-42',
          title: 'Clean Architecture',
          author: 'Uncle Bob',
          isbn: '9780134494166',
          available_copies: 1,
          total_copies: 1,
          categories: { name: 'CS' },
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

      const logs = [
        {
          id: 'log-create',
          admin_id: 'admin-1',
          entity_type: 'book',
          entity_id: 'book-42',
          action: 'create',
          reason: null,
          details: JSON.stringify({ added: ['TagA'], source: 'import' }),
          old_value: null,
          new_value: { title: 'Clean Architecture', active: true, tags: ['Arch'], meta: { a: 1, b: 2, c: 3 } },
          created_at: '2026-11-14T01:00:00.000Z',
          subject_book_id: 'book-42',
          subject_student_id: 'stu-7',
          book_title: 'Clean Architecture',
          student_name: 'Pedro Penduko',
          student_number: '2024-0007',
          copy_barcode: 'BC-42',
          copy_accession: 'ACC-42',
          profiles: { full_name: null, email: 'admin@lumina.edu', role: 'super_admin' },
        },
        {
          id: 'log-delete',
          admin_id: 'admin-1',
          entity_type: 'category',
          entity_id: 'cat-9',
          action: 'delete',
          reason: 'Cleanup',
          details: null,
          old_value: { name: 'Obsolete', items: [] },
          new_value: null,
          created_at: '2026-11-14T02:00:00.000Z',
          profiles: null,
        },
      ];

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/admin/audit-logs/options')) {
          return new Response(
            JSON.stringify({
              options: [{ id: 'book-42', label: 'Clean Architecture', description: 'ISBN 9780134494166' }],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ logs, total: 2 }), { status: 200 });
      });
      vi.stubGlobal('fetch', fetchMock);

      window.history.replaceState(
        null,
        '',
        '/?bookId=book-42&studentId=stu-7&copyId=copy-1&userId=u-1&query=clean&entityType=book&actionType=create&startDate=2026-11-01&endDate=2026-11-14'
      );

      const handle = await renderClient(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <AuditLogClient />
        </SWRConfig>
      );
      await vi.waitFor(() => {
        expect(handle.container).toHaveTextContent('Clean Architecture');
      });

      expect(handle.container).toHaveTextContent('admin@lumina.edu');
      expect(handle.container).toHaveTextContent('System');
      expect(handle.container).toHaveTextContent('Pedro Penduko · 2024-0007');
      expect(handle.container).toHaveTextContent('BC-42 · ACC-42');
      expect(handle.container).toHaveTextContent('No reason');

      // Expand first row via table row click
      const rows = handle.container.querySelectorAll('tbody tr');
      await clickElement(rows[0]);
      expect(handle.container).toHaveTextContent('TagA');
      expect(handle.container).toHaveTextContent('Yes');

      // Expand second row (deletion state)
      await clickElement(handle.container.querySelectorAll('button[aria-label^="View details"]')[0]);
      expect(handle.container).toHaveTextContent('Obsolete');
      expect(handle.container).toHaveTextContent('Empty');

      // Click book title in table body opens BookDetailModal
      await clickElement(findButtonByText(handle.container.querySelector('tbody')!, 'Clean Architecture'));
      await vi.waitFor(() => expect(mockGetBookPublicDetails).toHaveBeenCalledWith('book-42'));

      // Open Advanced Filters modal -> quick date buttons + start > end validation
      await clickElement(findButtonByText(handle.container, 'Filters'));
      await clickElement(findButtonByText(document.body, 'Today'));
      await clickElement(findButtonByText(document.body, 'Last 7 days'));
      await clickElement(findButtonByText(document.body, 'This month'));

      const startInput = document.body.querySelector('#audit-start-date') as HTMLInputElement;
      await typeIntoInput(startInput, '2026-12-31');
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('Start date cannot be after end date');

      await clickElement(findButtonByText(document.body, 'Done'));

      // Remove an active filter chip
      const removeSearchChip = handle.container.querySelector(
        'button[aria-label="Remove search filter"]'
      );
      await clickElement(removeSearchChip);
      expect(handle.container.querySelector('button[aria-label="Remove search filter"]')).toBeNull();

      cleanupClients();

      // Generic 500 error triggers error toast
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 500,
          json: async () => ({ error: 'Database offline' }),
        })
      );
      await renderClient(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <AuditLogClient />
        </SWRConfig>
      );
      await vi.waitFor(() => {
        expect(mockToastError).toHaveBeenCalledWith('Database offline');
      });
    });

    it('AuditSubjectFilter opens, searches with debounce, selects/clears option, handles Escape & error, and AuditSubjectChip removes', async () => {
      const onChange = vi.fn();
      const onRemove = vi.fn();

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('query=fail')) {
          return new Response(JSON.stringify({}), { status: 500 });
        }
        return new Response(
          JSON.stringify({
            options: [
              { id: 'stu-1', label: 'Juan Dela Cruz', description: '2024-0001 · BSCS' },
            ],
          }),
          { status: 200 }
        );
      });
      vi.stubGlobal('fetch', fetchMock);

      const handle = await renderClient(
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <div>
            <AuditSubjectChip
              kind="student"
              label="Student"
              value="stu-1"
              onRemove={onRemove}
            />
            <AuditSubjectFilter
              kind="student"
              label="Student"
              value="stu-1"
              onChange={onChange}
            />
          </div>
        </SWRConfig>
      );

      await vi.waitFor(() => {
        expect(handle.container).toHaveTextContent('Juan Dela Cruz · 2024-0001');
      });

      await clickElement(handle.container.querySelector('button[aria-label="Remove student filter"]'));
      expect(onRemove).toHaveBeenCalledTimes(1);

      // Open details dropdown
      const details = handle.container.querySelector('details') as HTMLDetailsElement;
      await act(async () => {
        details.open = true;
        details.dispatchEvent(new Event('toggle'));
      });
      await vi.waitFor(() => {
        expect(handle.container).toHaveTextContent('2024-0001 · BSCS');
      });

      // Select option inside details dropdown
      await clickElement(findButtonByText(details, 'Juan Dela Cruz'));
      expect(onChange).toHaveBeenCalledWith({
        id: 'stu-1',
        label: 'Juan Dela Cruz',
        description: '2024-0001 · BSCS',
      });

      // Reopen, search with debounced failure query, then clear selection
      await act(async () => {
        details.open = true;
        details.dispatchEvent(new Event('toggle'));
      });
      const searchInput = handle.container.querySelector(
        'input[aria-label="Search student"]'
      ) as HTMLInputElement;
      vi.useFakeTimers();
      await typeIntoInput(searchInput, 'fail');
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      vi.useRealTimers();
      await vi.waitFor(() => {
        expect(handle.container.querySelector('[role="alert"]')).toHaveTextContent(
          'Could not load choices. Reopen to retry.'
        );
      });

      await clickElement(findButtonByText(handle.container, 'Clear student selection'));
      expect(onChange).toHaveBeenCalledWith(null);

      // Escape key closes details
      await act(async () => {
        details.open = true;
        details.dispatchEvent(new Event('toggle'));
      });
      await pressKey(details, 'Escape');
      expect(details.open).toBe(false);
    });

    it('PolicyField renders reminder days as a number box, Modified badge, and onBlur cleanup; PolicyLayout handles broadcast discard, server conflict keep, and commit failure', async () => {
      const onChange = vi.fn();
      const fieldHandle = await renderClient(
        <TooltipProvider>
          <div>
            <PolicyField
              policyKey="due_soon_reminder_days"
              value="3"
              initialValue="1"
              onChange={onChange}
              disabled={false}
            />
            <PolicyField
              policyKey="max_reservations_per_student"
              value="2"
              initialValue="2"
              onChange={onChange}
              onInvalidChange={vi.fn()}
              disabled={false}
            />
          </div>
        </TooltipProvider>
      );

      expect(fieldHandle.container).toHaveTextContent('Modified');

      // Reminder timing is a plain number box with a "Days" unit, not a slider.
      expect(fieldHandle.container.querySelector('[role="slider"]')).toBeNull();
      const reminderInput = fieldHandle.container.querySelector(
        'input[aria-label="Due Date Reminder Timing (days)"]'
      ) as HTMLInputElement;
      expect(reminderInput).not.toBeNull();
      expect(reminderInput.type).toBe('number');
      expect(reminderInput.value).toBe('3');
      expect(reminderInput.min).toBe('1');
      expect(reminderInput.max).toBe('7');

      // Typing past the maximum snaps back to the maximum, with no error.
      await typeIntoInput(reminderInput, '8');
      expect(reminderInput.value).toBe('7');
      expect(onChange).toHaveBeenLastCalledWith('7');
      expect(onChange).not.toHaveBeenCalledWith('8');
      expect(fieldHandle.container.querySelector('[role="alert"]')).toBeNull();
      await typeIntoInput(reminderInput, '9999');
      expect(reminderInput.value).toBe('7');
      expect(onChange).toHaveBeenLastCalledWith('7');
      // Below the minimum is not clamped while typing (the user may still be typing)...
      await typeIntoInput(reminderInput, '0');
      expect(reminderInput.value).toBe('0');
      expect(fieldHandle.container).toHaveTextContent('Minimum is 1.');
      expect(onChange).not.toHaveBeenCalledWith('0');
      // ...but on blur it snaps up to the minimum and the error clears.
      await act(async () => {
        reminderInput.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      });
      expect(onChange).toHaveBeenLastCalledWith('1');
      expect(fieldHandle.container).not.toHaveTextContent('Minimum is 1.');
      // Non-numbers still show the error and are not clamped on blur.
      await typeIntoInput(reminderInput, '');
      expect(fieldHandle.container).toHaveTextContent('Enter a value.');
      await act(async () => {
        reminderInput.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      });
      expect(fieldHandle.container).toHaveTextContent('Enter a value.');
      await typeIntoInput(reminderInput, '5');
      expect(onChange).toHaveBeenLastCalledWith('5');
      expect(fieldHandle.container.querySelector('[role="alert"]')).toBeNull();

      // Maximum Active Holds is fixed at 2 books with no input element
      expect(
        fieldHandle.container.querySelector('input[aria-label="Maximum Active Holds (books)"]')
      ).toBeNull();
      const maxHoldsOutput = fieldHandle.container.querySelector(
        'output[aria-label="Maximum Active Holds (books)"]'
      ) as HTMLOutputElement;
      expect(maxHoldsOutput).toHaveTextContent('2');
      expect(maxHoldsOutput.parentElement).toHaveTextContent('Books');
      expect(maxHoldsOutput.parentElement).toHaveTextContent('Fixed');
      cleanupClients();

      // PolicyLayout: broadcasts unsaved draft Discard & Move, server conflict "Use their value", and failed commit
      const fetchMock = vi.fn().mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: 'Save failed' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const layoutHandle = await renderClient(
        <PolicyLayout
          settings={[{ key: 'library_closing_time', value: '17:00' }]}
          role="super_admin"
          categories={[{ id: 'c1', name: 'Fiction', slug: 'fiction', is_active: true }]}
        />
      );

      // Switch to Broadcasts, type announcement draft, then try switching to Support -> Discard & Move
      await clickElement(findButtonByText(layoutHandle.container, 'Broadcasts'));
      const subjectInput = layoutHandle.container.querySelector(
        'input[placeholder="e.g. Scheduled Library Maintenance This Weekend"]'
      ) as HTMLInputElement;
      await typeIntoInput(subjectInput, 'Maintenance');
      expect(layoutHandle.container).toHaveTextContent('Unsaved Draft');

      await clickElement(findButtonByText(layoutHandle.container, 'Support'));
      expect(document.body).toHaveTextContent('Unsaved Announcement Draft');
      await clickElement(findButtonByText(document.body, 'Discard & Move'));
      expect(mockToastSuccess).toHaveBeenCalledWith('Changes discarded');

      // Go back to Circulation, edit the closing time, simulate conflict, choose "Use their value"
      await clickElement(findButtonByText(layoutHandle.container, 'Circulation'));
      const closingInput = layoutHandle.container.querySelector(
        'input[aria-label="Library Closing Time"]'
      ) as HTMLInputElement;
      await typeIntoInput(closingInput, '18:00');

      await layoutHandle.rerender(
        <PolicyLayout
          settings={[{ key: 'library_closing_time', value: '19:00' }]}
          role="super_admin"
          categories={[{ id: 'c1', name: 'Fiction', slug: 'fiction', is_active: true }]}
        />
      );
      await clickElement(findButtonByText(layoutHandle.container, 'Use their value'));
      expect(layoutHandle.container.querySelector('[role="alert"]')).toBeNull();
      expect(layoutHandle.container).not.toHaveTextContent('unsaved change');

      // Make another edit and test failed commit toast
      await typeIntoInput(closingInput, '18:30');
      await clickElement(findButtonByText(layoutHandle.container, 'Review Changes'));
      await typeIntoInput(document.body.querySelector('textarea') as HTMLTextAreaElement, 'Test commit failure reason');
      await clickElement(findButtonByText(document.body, 'Confirm & Commit'));
      expect(mockToastError).toHaveBeenCalledWith('Save failed');
    });

    it('CategoryDialog and CategoryRowEditor cover manual slug editing and bulk inputs', async () => {
      const onDraftChange = vi.fn();
      const itemHandle = await renderClient(
        <CategoryRowEditor
          fields={{ name: 'Fiction', slug: 'fiction', description: 'Desc' }}
          isChanged={true}
          disabled={false}
          onChange={onDraftChange}
        />
      );

      const bulkSlug = itemHandle.container.querySelector('input[placeholder="e.g. physics"]') as HTMLInputElement;
      const bulkDesc = itemHandle.container.querySelector('input[placeholder="Optional description"]') as HTMLInputElement;
      await typeIntoInput(bulkSlug, 'new-fiction');
      await typeIntoInput(bulkDesc, 'Updated desc');
      expect(onDraftChange).toHaveBeenCalledWith({ slug: 'new-fiction' });
      expect(onDraftChange).toHaveBeenCalledWith({ description: 'Updated desc' });
      expect(itemHandle.container).toHaveTextContent('Modified');
      cleanupClients();

      const onOpenChange = vi.fn();
      const setFormData = vi.fn();
      await renderClient(
        <CategoryDialog
          isOpen={true}
          onOpenChange={onOpenChange}
          editingId={null}
          formData={{ name: 'Sci Fi', slug: 'sci-fi', description: 'Space' }}
          setFormData={setFormData}
          onSave={vi.fn()}
          loading={false}
        />
      );
      const slugInput = document.body.querySelector('#slug') as HTMLInputElement;
      await typeIntoInput(slugInput, 'Science Fiction!');
      expect(setFormData).toHaveBeenCalled();

      await clickElement(findButtonByText(document.body, 'Cancel'));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it('explains a category name that cannot make a web link, and does not save it', async () => {
      const onSave = vi.fn();
      const dialog = (name: string, slug = '') => (
        <CategoryDialog isOpen onOpenChange={vi.fn()} editingId={null} formData={{ name, slug, description: '' }} setFormData={vi.fn()} onSave={onSave} loading={false} />
      );
      const view = await renderClient(dialog('???'));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('Use at least one letter or number.');
      expect(findButtonByText(document.body, 'Add Category')).toBeDisabled();
      await act(async () => (document.body.querySelector('[role="dialog"] form') as HTMLFormElement).requestSubmit());
      expect(onSave).not.toHaveBeenCalled();

      await view.rerender(dialog('Sci-Fi', 'sci-fi'));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toBeNull();
      await clickElement(findButtonByText(document.body, 'Add Category'));
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });
});
