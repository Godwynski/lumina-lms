// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  blockNonDecimalKeys,
  blockNonIntegerKeys,
  isValidEmailAddress,
  isValidPhoneNumber,
  sanitizeAccessionInput,
  sanitizeDecimalInput,
  sanitizeIntegerInput,
  sanitizeIsbnInput,
  sanitizePhoneInput,
} from '@/lib/input-sanitizers';
import { OnboardingSchema, UserPatchSchema } from '@/lib/validations/api';
import { BookSchema } from '@/lib/validations/catalog';
import { PolicyField } from '@/components/admin/policies/PolicyField';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Input } from '@/components/ui/input';
import { BookDetailsForm } from '@/components/catalog/add/BookDetailsForm';
import { ISBNLookupBar } from '@/components/catalog/add/ISBNLookupBar';
import { CopyAcquisitionFields } from '@/components/catalog/CopyAcquisitionFields';
import { PolicyCommitModal } from '@/components/admin/PolicyCommitModal';
import { CategoryRowEditor } from '@/components/admin/categories/CategoryItem';
import { TestEmailTool } from '@/components/admin/policies/LifecycleTools';
import { OnboardingForm } from '@/components/auth/OnboardingForm';
import { act } from 'react';
import { clickElement, renderClient, submitForm, typeIntoInput } from './helpers/render';

const { mockSubmitOnboarding, mockGetAcademicPrograms, mockToastError, mockToastSuccess } = vi.hoisted(() => ({
  mockSubmitOnboarding: vi.fn(),
  mockGetAcademicPrograms: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock('@/lib/actions/onboarding', () => ({
  submitOnboarding: (...args: unknown[]) => mockSubmitOnboarding(...args),
  getAcademicPrograms: (...args: unknown[]) => mockGetAcademicPrograms(...args),
}));

vi.mock('@/hooks/use-logout', () => ({
  useLogout: () => ({ logout: vi.fn(), isLoggingOut: false }),
}));

vi.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: (...args: unknown[]) => mockToastSuccess(...args),
  },
}));

describe('lib/input-sanitizers', () => {
  it('blocks e/E/+/-/./, on integer fields and e/E/+/-/, on decimal fields', () => {
    for (const key of ['e', 'E', '+', '-', '.', ',']) {
      const preventDefault = vi.fn();
      blockNonIntegerKeys({ key, preventDefault } as unknown as React.KeyboardEvent<HTMLInputElement>);
      expect(preventDefault).toHaveBeenCalledTimes(1);
    }
    const allowDigit = vi.fn();
    blockNonIntegerKeys({ key: '5', preventDefault: allowDigit } as unknown as React.KeyboardEvent<HTMLInputElement>);
    expect(allowDigit).not.toHaveBeenCalled();

    for (const key of ['e', 'E', '+', '-', ',']) {
      const preventDefault = vi.fn();
      blockNonDecimalKeys({ key, preventDefault } as unknown as React.KeyboardEvent<HTMLInputElement>);
      expect(preventDefault).toHaveBeenCalledTimes(1);
    }
    const allowDot = vi.fn();
    blockNonDecimalKeys({ key: '.', preventDefault: allowDot } as unknown as React.KeyboardEvent<HTMLInputElement>);
    expect(allowDot).not.toHaveBeenCalled();
  });

  it('sanitizes integers, decimals, phones, ISBNs, accessions, and validates emails', () => {
    expect(sanitizeIntegerInput('1e5-2.9abc', 4)).toBe('1529');
    expect(sanitizeIntegerInput('202699', 4)).toBe('2026');

    expect(sanitizeDecimalInput('-123.4567e2')).toBe('123.45');
    expect(sanitizeDecimalInput('12.3.4.5')).toBe('12.34');
    expect(sanitizeDecimalInput('999999999999.99')).toBe('99999999.99');

    expect(sanitizePhoneInput('0917-abc-123456789')).toBe('09171234567');
    expect(sanitizePhoneInput('0917-123-4567')).toBe('09171234567');
    expect(sanitizePhoneInput('+63 917 123 4567')).toBe('09171234567');
    expect(sanitizePhoneInput('639171234567')).toBe('09171234567');
    expect(sanitizePhoneInput('+63')).toBe('0');
    expect(sanitizeDecimalInput('.5')).toBe('0.5');
    expect(isValidPhoneNumber('09171234567')).toBe(true);
    // Only Philippine mobile numbers: 09 followed by 9 digits.
    expect(isValidPhoneNumber('1234567')).toBe(false);
    expect(isValidPhoneNumber('0917123456')).toBe(false);
    expect(isValidPhoneNumber('08171234567')).toBe(false);
    expect(isValidPhoneNumber('19171234567')).toBe(false);
    expect(isValidPhoneNumber('123')).toBe(false);
    expect(isValidPhoneNumber('0917abc4567')).toBe(false);

    expect(sanitizeIsbnInput('978-0-13-235088-4abc', false)).toBe('9780132350884');
    expect(sanitizeIsbnInput('978-0-13-235088-4!', true)).toBe('978-0-13-235088-4');
    // X is stripped if in the middle of digits and preserved only when trailing
    expect(sanitizeIsbnInput('0X306406152', false)).toBe('0306406152');
    expect(sanitizeIsbnInput('030640615x', false)).toBe('030640615X');

    expect(sanitizeAccessionInput('ACC 001!@#$-A')).toBe('ACC001-A');
    expect(sanitizeAccessionInput('1234567890123456789012345')).toHaveLength(20);

    expect(isValidEmailAddress('librarian@alabang.sti.edu.ph')).toBe(true);
    expect(isValidEmailAddress('not-an-email')).toBe(false);
    expect(isValidEmailAddress('a@b')).toBe(false);
    expect(isValidEmailAddress('   ')).toBe(false);
  });
});

describe('Hardened Zod schemas', () => {
  it('rejects whitespace-only Book title/author and oversized metadata', () => {
    expect(BookSchema.safeParse({ title: '   ', author: 'Valid' }).success).toBe(false);
    expect(BookSchema.safeParse({ title: 'Valid', author: '   ' }).success).toBe(false);
    expect(BookSchema.safeParse({ title: 'Valid', author: 'Author', section: 'x'.repeat(81) }).success).toBe(false);
    expect(BookSchema.safeParse({ title: 'Valid', author: 'Author', dewey_decimal: 'x'.repeat(41) }).success).toBe(false);
    expect(BookSchema.safeParse({ title: '  Clean Code  ', author: '  Robert Martin  ' })).toMatchObject({
      success: true,
      data: { title: 'Clean Code', author: 'Robert Martin' },
    });
    expect(BookSchema.safeParse({ title: 'Clean Code', author: 'Robert', isbn: '9780132350884' }).success).toBe(true);
    expect(BookSchema.safeParse({ title: 'Clean Code', author: 'Robert', isbn: '978-0-13-235088-4' }).success).toBe(true);
    expect(BookSchema.safeParse({ title: 'Clean Code', author: 'Robert', isbn: '978 0 13 235088 4' }).success).toBe(true);
    expect(BookSchema.safeParse({ title: 'Clean Code', author: 'Robert', isbn: '978-ABC-0884' }).success).toBe(false);
  });

  it('enforces a 09 + 11 digit phone in OnboardingSchema and digits-only phone and non-empty fields in UserPatchSchema', () => {
    expect(OnboardingSchema.safeParse({ address: '123 Main', phone: '123', patron_type: 'faculty' }).success).toBe(false);
    expect(OnboardingSchema.safeParse({ address: '123 Main', phone: '0917abc4567', patron_type: 'faculty' }).success).toBe(false);
    expect(OnboardingSchema.safeParse({ address: 'x'.repeat(251), phone: '09171234567', patron_type: 'faculty' }).success).toBe(false);
    expect(OnboardingSchema.safeParse({ address: '123 Main', phone: '09171234567', patron_type: 'faculty' }).success).toBe(true);
    expect(OnboardingSchema.safeParse({ address: '123 Main', phone: '1234567', patron_type: 'faculty' }).success).toBe(false);
    expect(OnboardingSchema.safeParse({ address: '123 Main', phone: '0917123456', patron_type: 'faculty' }).success).toBe(false);
    expect(OnboardingSchema.safeParse({ address: '123 Main', phone: '', patron_type: 'faculty' }).success).toBe(false);
    expect(OnboardingSchema.safeParse({ address: '123 Main', phone: '+63 917 123 4567', patron_type: 'faculty' })).toMatchObject({
      success: true, data: { phone: '09171234567' },
    });
    expect(OnboardingSchema.safeParse({ address: '123 Main', phone: '0917-123-4567', patron_type: 'faculty' })).toMatchObject({
      success: true, data: { phone: '09171234567' },
    });

    expect(UserPatchSchema.safeParse({ id: 'u1', name: '   ' }).success).toBe(false);
    expect(UserPatchSchema.safeParse({ id: 'u1', phone: 'abc' }).success).toBe(false);
    // Digit-only numbers pass the schema; the /api/users route requires 09 + 11 digits when the number changes.
    expect(UserPatchSchema.safeParse({ id: 'u1', phone: '123' }).success).toBe(true);
    expect(UserPatchSchema.safeParse({ id: 'u1', phone: '0917 12a 4567' }).success).toBe(false);
    expect(UserPatchSchema.safeParse({ id: 'u1', phone: '+63 917-123-4567' })).toMatchObject({ success: true, data: { phone: '09171234567' } });
    expect(UserPatchSchema.safeParse({ id: 'u1', phone: '' }).success).toBe(true);
    expect(UserPatchSchema.safeParse({ id: 'u1', phone: '09171234567' }).success).toBe(true);
  });
});

describe('Hardened UI input behaviors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAcademicPrograms.mockResolvedValue(['BS Information Technology']);
    mockSubmitOnboarding.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('blocks e/+/-/. keys in PolicyField number inputs', async () => {
    const handle = await renderClient(
      <TooltipProvider>
        <PolicyField
          policyKey="due_soon_reminder_days"
          value="1"
          initialValue="1"
          onChange={vi.fn()}
          disabled={false}
        />
      </TooltipProvider>
    );
    const input = handle.container.querySelector('input[type="number"]') as HTMLInputElement;
    for (const key of ['e', 'E', '+', '-', '.']) {
      const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      input.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
    }
    const okEv = new KeyboardEvent('keydown', { key: '7', bubbles: true, cancelable: true });
    input.dispatchEvent(okEv);
    expect(okEv.defaultPrevented).toBe(false);
    await handle.unmount();
  });

  it('sanitizes publication year, ISBN, and copies in BookDetailsForm and ISBNLookupBar', async () => {
    const updates: Record<string, unknown>[] = [];
    const handle = await renderClient(
      <BookDetailsForm
        formData={{
          title: '',
          author: '',
          edition: '',
          publisher: '',
          copyright_text: '', is_fiction: false,
          isbn: '',
          categoryId: '',
          description: '',
          published_year: '',
          tags: '',
          location: '',
          section: '',
          dewey_decimal: '',
          author_number: '',
          copies: 1,
        }}
        onUpdate={(u) => updates.push(u)}
        categories={[]}
      />
    );

    const yearInput = handle.container.querySelector('input[placeholder*="ISBN lookup"]') as HTMLInputElement;
    const yearEv = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
    yearInput.dispatchEvent(yearEv);
    expect(yearEv.defaultPrevented).toBe(true);
    // Typing past the latest allowed year snaps back to it.
    await typeIntoInput(yearInput, '202699');
    expect(updates).toContainEqual({ published_year: String(new Date().getFullYear() + 1) });

    const isbnInput = handle.container.querySelector('input[placeholder="9780132350884"]') as HTMLInputElement;
    expect(isbnInput.maxLength).toBe(17);
    await typeIntoInput(isbnInput, '978-abc-0132350884');
    expect(updates).toContainEqual({ isbn: '9780132350884' });

    await handle.unmount();

    const onIsbnChange = vi.fn();
    const lookupHandle = await renderClient(
      <ISBNLookupBar isbn="" onIsbnChange={onIsbnChange} onFetchData={vi.fn()} isbnLoading={false} />
    );
    const lookupInput = lookupHandle.container.querySelector('input') as HTMLInputElement;
    expect(lookupInput.maxLength).toBe(17);
    await typeIntoInput(lookupInput, '030640615x!!');
    expect(onIsbnChange).toHaveBeenLastCalledWith('030640615X');
    await lookupHandle.unmount();
  });

  it('blocks e/+/- and caps decimals on CopyAcquisitionFields price input', async () => {
    const onChange = vi.fn();
    const handle = await renderClient(
      <CopyAcquisitionFields
        value={{ method: 'PURCHASED', acquiredOn: null, purchasePrice: null }}
        onChange={onChange}
      />
    );
    const priceInput = handle.container.querySelector('input[type="number"]') as HTMLInputElement;
    const eEv = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
    priceInput.dispatchEvent(eEv);
    expect(eEv.defaultPrevented).toBe(true);

    await typeIntoInput(priceInput, '450.987');
    expect(onChange).toHaveBeenLastCalledWith({
      method: 'PURCHASED',
      acquiredOn: null,
      purchasePrice: '450.98',
    });
    await handle.unmount();
  });

  it('rejects whitespace-only address and short phone numbers in OnboardingForm before submitting', async () => {
    const handle = await renderClient(
      <OnboardingForm initialData={{ patron_type: 'faculty', address: '   ', phone: '123' }} />
    );
    const form = handle.container.querySelector('form') as HTMLFormElement;
    await submitForm(form);
    expect(mockSubmitOnboarding).not.toHaveBeenCalled();

    const addressInput = handle.container.querySelector('#address') as HTMLInputElement;
    const problem = (id: string) => handle.container.querySelector(`#${id}-error`);
    expect(problem('address')).toHaveTextContent('Enter your home address.');
    expect(problem('phone')).toHaveTextContent('Contact number must start with 09 and have 11 digits.');
    expect(document.activeElement).toBe(addressInput);
    expect(addressInput).toHaveAttribute('aria-invalid', 'true');
    expect(addressInput.maxLength).toBe(250);
    await typeIntoInput(addressInput, '123 Real St');
    expect(problem('address')).toBeNull();
    await submitForm(form);
    expect(mockSubmitOnboarding).not.toHaveBeenCalled();
    expect(problem('phone')).toHaveTextContent('Contact number must start with 09 and have 11 digits.');
    expect(document.activeElement).toBe(handle.container.querySelector('#phone'));
    await handle.unmount();
  });

  it('cleans a pasted contact number in OnboardingForm instead of cutting it off, and submits 09XXXXXXXXX', async () => {
    const handle = await renderClient(
      <OnboardingForm initialData={{ patron_type: 'faculty', address: 'Alabang', phone: '' }} />
    );
    const phone = handle.container.querySelector('#phone') as HTMLInputElement;
    expect(phone.maxLength).toBeGreaterThanOrEqual(17);
    await typeIntoInput(phone, '0917-123-4567');
    expect(phone.value).toBe('09171234567');
    await typeIntoInput(phone, '08171234567');
    await submitForm(handle.container.querySelector('form') as HTMLFormElement);
    expect(mockSubmitOnboarding).not.toHaveBeenCalled();
    expect(handle.container.querySelector('#phone-error')).toHaveTextContent('Contact number must start with 09 and have 11 digits.');

    await typeIntoInput(phone, '+63 917 123 4567');
    expect(phone.value).toBe('09171234567');
    await submitForm(handle.container.querySelector('form') as HTMLFormElement);
    expect(mockSubmitOnboarding).toHaveBeenCalledWith(expect.objectContaining({ phone: '09171234567' }));
    await handle.unmount();
  });

  it('rejects invalid email format in TestEmailTool before calling fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    const handle = await renderClient(<TestEmailTool />);
    const emailInput = handle.container.querySelector('input[type="email"]') as HTMLInputElement;
    expect(emailInput.maxLength).toBe(254);
    await typeIntoInput(emailInput, 'not-an-email');
    const sendBtn = Array.from(handle.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Send Test Email')
    ) as HTMLButtonElement;
    await clickElement(sendBtn);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(handle.container.querySelector('#test-email-problem')).toHaveTextContent('Enter a full email address, such as name@example.com.');
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput).toHaveAttribute('aria-describedby', 'test-email-problem');
    expect(emailInput.nextElementSibling).toHaveAttribute('id', 'test-email-problem');
    expect(document.activeElement).toBe(emailInput);

    // Correcting it clears the message and sends.
    await typeIntoInput(emailInput, 'reader@example.com');
    expect(handle.container.querySelector('#test-email-problem')).toBeNull();
    await clickElement(sendBtn);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await handle.unmount();
  });

  it('sanitizes slug and enforces maxLength in the category bulk editor and PolicyCommitModal', async () => {
    const onDraftChange = vi.fn();
    const cat = { name: 'Science', slug: 'science', description: '' };
    const handle = await renderClient(
      <CategoryRowEditor fields={cat} isChanged={false} disabled={false} onChange={onDraftChange} />
    );
    const inputs = handle.container.querySelectorAll('input');
    // Same limits as the category API (name 100, slug 100, description 500).
    expect(inputs[0].maxLength).toBe(100);
    expect(inputs[1].maxLength).toBe(100);
    expect(inputs[2].maxLength).toBe(500);
    await typeIntoInput(inputs[1], 'Computer Science!!');
    expect(onDraftChange).toHaveBeenLastCalledWith({ slug: 'computer-science' });
    await handle.unmount();

    const commitHandle = await renderClient(
      <PolicyCommitModal
        isOpen={true}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
        changedKeys={['borrow_period_days']}
        initialValues={{ borrow_period_days: '14' }}
        formData={{ borrow_period_days: '21' }}
        loading={false}
      />
    );
    const textarea = document.body.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.maxLength).toBe(500);
    await typeIntoInput(textarea, '          ');
    expect(document.body.textContent).toContain('10 more characters needed.');
    await commitHandle.unmount();
  });
});

describe('Input number fields snap into range', () => {
  function Controlled({ onValue, ...rest }: { onValue: (v: string) => void } & React.ComponentProps<'input'>) {
    const [value, setValue] = React.useState('5');
    return (
      <Input
        type="number"
        aria-label="n"
        value={value}
        onChange={(e) => { setValue(e.target.value); onValue(e.target.value); }}
        {...rest}
      />
    );
  }
  const blur = (el: HTMLElement) =>
    act(async () => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });

  it('turns a typed value above max into max before the caller sees it', async () => {
    const onValue = vi.fn();
    const handle = await renderClient(<Controlled onValue={onValue} min={1} max={50} />);
    const input = handle.container.querySelector('input') as HTMLInputElement;
    await typeIntoInput(input, '51');
    expect(onValue).toHaveBeenLastCalledWith('50');
    expect(input.value).toBe('50');
    await typeIntoInput(input, '9999');
    expect(input.value).toBe('50');
    // Values in range and exactly at max pass through untouched.
    await typeIntoInput(input, '50');
    expect(onValue).toHaveBeenLastCalledWith('50');
    await typeIntoInput(input, '12');
    expect(onValue).toHaveBeenLastCalledWith('12');
    expect(input.value).toBe('12');
    await handle.unmount();
  });

  it('leaves below-min values alone while typing and raises them to min on blur', async () => {
    const onValue = vi.fn();
    const onBlur = vi.fn();
    const handle = await renderClient(<Controlled onValue={onValue} onBlur={onBlur} min={1000} max={2027} />);
    const input = handle.container.querySelector('input') as HTMLInputElement;
    await typeIntoInput(input, '20');
    expect(input.value).toBe('20');
    expect(onValue).toHaveBeenLastCalledWith('20');
    await blur(input);
    expect(onValue).toHaveBeenLastCalledWith('1000');
    expect(input.value).toBe('1000');
    expect(onBlur).toHaveBeenCalledTimes(1);
    await handle.unmount();
  });

  it('does not touch empty values, in-range values on blur, or fields without bounds', async () => {
    const onValue = vi.fn();
    const handle = await renderClient(<Controlled onValue={onValue} min={1} max={10} />);
    const input = handle.container.querySelector('input') as HTMLInputElement;
    await typeIntoInput(input, '');
    await blur(input);
    expect(input.value).toBe('');
    expect(onValue).toHaveBeenLastCalledWith('');
    await typeIntoInput(input, '7');
    onValue.mockClear();
    await blur(input);
    expect(onValue).not.toHaveBeenCalled();
    await handle.unmount();

    const free = vi.fn();
    const freeHandle = await renderClient(<Controlled onValue={free} />);
    const freeInput = freeHandle.container.querySelector('input') as HTMLInputElement;
    await typeIntoInput(freeInput, '123456');
    expect(free).toHaveBeenLastCalledWith('123456');
    await freeHandle.unmount();
  });

  it('only applies to number inputs', async () => {
    const onValue = vi.fn();
    const handle = await renderClient(<Controlled onValue={onValue} type="text" max={5} min={3} />);
    const input = handle.container.querySelector('input') as HTMLInputElement;
    await typeIntoInput(input, '99');
    expect(onValue).toHaveBeenLastCalledWith('99');
    await typeIntoInput(input, '1');
    await blur(input);
    expect(input.value).toBe('1');
    await handle.unmount();
  });

  it('clamps the real Number of copies box in BookDetailsForm to 100', async () => {
    const onUpdate = vi.fn();
    const handle = await renderClient(
      <BookDetailsForm
        formData={{
          title: '', author: '', edition: '', publisher: '', copyright_text: '', is_fiction: false, isbn: '',
          categoryId: '', description: '', published_year: '', tags: '', location: '',
          section: '', dewey_decimal: '', author_number: '', copies: 1,
        }}
        onUpdate={onUpdate}
        categories={[]}
      />
    );
    const copies = handle.container.querySelector('input[max="100"]') as HTMLInputElement;
    await typeIntoInput(copies, '150');
    expect(onUpdate).toHaveBeenLastCalledWith({ copies: 100 });
    await handle.unmount();
  });
});
