import { describe, expect, it } from 'vitest';
import { escapeLikePattern, ilikeFilterValue } from '@/lib/utils';
import { toIdentifier } from '@/lib/identifiers';
import { BookSchema, BookUpdateSchema } from '@/lib/validations/catalog';

describe('search text keeps punctuation', () => {
  it('turns filter-breaking characters and wildcards into "_" instead of deleting them', () => {
    expect(ilikeFilterValue('  Ma. Cristina ')).toBe('Ma_ Cristina');
    expect(ilikeFilterValue('juan.delacruz@alabang.sti.edu.ph')).toBe('juan_delacruz@alabang_sti_edu_ph');
    expect(ilikeFilterValue('Harry Potter: Book (1), "special"*\\')).toBe('Harry Potter_ Book _1__ _special___');
    expect(ilikeFilterValue('50% off_now')).toBe('50_ off_now');
    expect(ilikeFilterValue("O'Brien & Sons")).toBe("O'Brien & Sons");
  });

  it('escapes only LIKE wildcards for text passed to an RPC', () => {
    expect(escapeLikePattern(' December 5, 2026 ')).toBe('December 5, 2026');
    expect(escapeLikePattern('Ma. Cristina (BSIT)')).toBe('Ma. Cristina (BSIT)');
    expect(escapeLikePattern('50%_a\\b')).toBe('50\\%\\_a\\\\b');
  });
});

describe('typed IDs', () => {
  it('compares card numbers, patron IDs and QR codes in capitals', () => {
    expect(toIdentifier(' stu-123456 ')).toBe('STU-123456');
    expect(toIdentifier('lib-2026-a1b2c3d4')).toBe('LIB-2026-A1B2C3D4');
    expect(toIdentifier('fac-juan.cruz')).toBe('FAC-JUAN.CRUZ');
    expect(toIdentifier('2024-0001')).toBe('2024-0001');
  });
});

describe('book edits', () => {
  it('never fills in is_active on an edit, but the add form still defaults to active', () => {
    expect(BookUpdateSchema.parse({ title: 'Edited' })).toEqual({ title: 'Edited' });
    expect(BookUpdateSchema.parse({ is_active: false })).toEqual({ is_active: false });
    expect(BookSchema.parse({ title: 'New', author: 'A' }).is_active).toBe(true);
  });

  it('allows titles up to 500 characters', () => {
    expect(BookSchema.safeParse({ title: 'T'.repeat(500), author: 'A' }).success).toBe(true);
    expect(BookSchema.safeParse({ title: 'T'.repeat(501), author: 'A' }).success).toBe(false);
  });
});

describe('audit log search', () => {
  it('keeps punctuation that the quoted pattern makes safe and drops only control characters', async () => {
    const { auditSearchTerm, auditSearchPattern } = await import('@/lib/audit-log-query');
    expect(auditSearchTerm("O'Brien")).toBe("O'Brien");
    expect(auditSearchTerm('Barnes & Noble')).toBe('Barnes & Noble');
    expect(auditSearchTerm('Harry Potter: Book (1), "Deluxe"')).toBe('Harry Potter: Book (1), "Deluxe"');
    expect(auditSearchTerm('a\u0000b\nc\td')).toBe('a b c d');
    expect(auditSearchTerm('x'.repeat(200))).toHaveLength(150);
    expect(JSON.parse(auditSearchPattern(auditSearchTerm('Title: (Vol. 1), "x"')))).toBe('%Title: (Vol. 1), "x"%');
  });
});

describe('JSON policy settings', () => {
  it('accepts only a list of program names for academic_programs', async () => {
    const { isValidPolicyValue } = await import('@/lib/actions/policy-constants');
    expect(isValidPolicyValue('academic_programs', '["BS Information Technology","BS Computer Science"]')).toBe(true);
    for (const bad of ['{}', '"BSIT"', '[]', '[1,2]', '["BSIT",""]', '["BSIT","bsit"]', '[null]', JSON.stringify(['x'.repeat(61)]),
      JSON.stringify(Array.from({ length: 101 }, (_, i) => `Program ${i}`))]) {
      expect(isValidPolicyValue('academic_programs', bad)).toBe(false);
    }
  });

  it('accepts only question and answer pairs for student_faq_list', async () => {
    const { isValidPolicyValue, DEFAULT_POLICIES } = await import('@/lib/actions/policy-constants');
    expect(isValidPolicyValue('student_faq_list', DEFAULT_POLICIES.student_faq_list.value)).toBe(true);
    expect(isValidPolicyValue('student_faq_list', '[]')).toBe(true);
    for (const bad of ['{"mode":"compact"}', '["question"]', '[{"question":"Q"}]', '[{"question":"","answer":"A"}]',
      JSON.stringify([{ question: 'q'.repeat(121), answer: 'A' }]), JSON.stringify([{ question: 'Q', answer: 'a'.repeat(601) }]),
      JSON.stringify(Array.from({ length: 51 }, () => ({ question: 'Q', answer: 'A' })))]) {
      expect(isValidPolicyValue('student_faq_list', bad)).toBe(false);
    }
  });
});

describe('amounts', () => {
  it('reads peso signs, thousands commas and a missing leading zero', async () => {
    const { normalizeMoneyInput } = await import('@/lib/copy-acquisition');
    const { copyAcquisitionSchema, copyDispositionSchema } = await import('@/lib/validations/copies');
    expect(normalizeMoneyInput('₱250')).toBe('250');
    expect(normalizeMoneyInput(' PHP 1,500.00 ')).toBe('1500.00');
    expect(normalizeMoneyInput('php. 12,345,678.5')).toBe('12345678.5');
    expect(normalizeMoneyInput('.50')).toBe('0.50');
    expect(normalizeMoneyInput('250.')).toBe('250');
    expect(normalizeMoneyInput('1,5')).toBe('1,5');

    const bought = (purchasePrice: string) => copyAcquisitionSchema.safeParse({ method: 'PURCHASED', acquiredOn: null, purchasePrice });
    expect(bought('₱1,500.00')).toMatchObject({ success: true, data: { purchasePrice: '1500.00' } });
    expect(bought('.5')).toMatchObject({ success: true, data: { purchasePrice: '0.5' } });
    for (const bad of ['1,5', '12,34', '1.001', '-1', 'abc', '₱', '']) expect(bought(bad).success).toBe(false);

    expect(copyDispositionSchema.safeParse({ id: 'c1', status: 'SOLD', occurredOn: '2024-02-29', saleAmount: 'PHP 75' }))
      .toMatchObject({ success: true, data: { saleAmount: '75' } });
  });
});

describe('bulk notifications', () => {
  it('sends to at most 5,000 chosen people at a time', async () => {
    const { BulkNotificationSchema, MAX_BULK_RECIPIENTS } = await import('@/lib/validations/api');
    const ids = (count: number) => Array.from({ length: count }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const message = { title: 'Notice', content: 'Library closes early' };
    expect(MAX_BULK_RECIPIENTS).toBe(5000);
    expect(BulkNotificationSchema.safeParse({ ...message, userIds: ids(5000) }).success).toBe(true);
    const tooMany = BulkNotificationSchema.safeParse({ ...message, userIds: ids(5001) });
    expect(tooMany.success).toBe(false);
    expect(tooMany.error?.issues[0]?.message).toBe('Send to at most 5,000 people at a time, or choose an audience');
    // A whole audience is still one request.
    expect(BulkNotificationSchema.safeParse({ ...message, target: 'all' }).success).toBe(true);
  });
});

describe('sign-in return path', () => {
  it('refuses tabs and line breaks, which browsers drop to form "//other-site"', async () => {
    const { safeNextPath } = await import('@/lib/utils');
    expect(safeNextPath('/\t/evil.com')).toBe('/dashboard');
    expect(safeNextPath('/\n/evil.com')).toBe('/dashboard');
    expect(safeNextPath('/\r\n/evil.com')).toBe('/dashboard');
    expect(safeNextPath('/books?q=a%09b')).toBe('/books?q=a%09b');
    expect(safeNextPath('/student-catalog')).toBe('/student-catalog');
  });
});
