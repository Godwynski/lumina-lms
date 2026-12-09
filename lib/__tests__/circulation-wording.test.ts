import { describe, expect, it } from 'vitest';
import { toBorrowAuditReason, toBorrowWording } from '@/lib/circulation-wording';

describe('toBorrowAuditReason', () => {
  it('rewords a stored "Checked out book" audit entry as a borrow', () => {
    expect(toBorrowAuditReason("Checked out book 'Noli Me Tangere' to Juan Dela Cruz (QR: BOOK-0001)"))
      .toBe("Recorded borrowing of book 'Noli Me Tangere' by Juan Dela Cruz (QR: BOOK-0001)");
  });

  it('keeps quotes and " to " inside the title intact', () => {
    expect(toBorrowAuditReason("Checked out book 'Ang Daan to Somewhere' to Ana (QR: B-2)"))
      .toBe("Recorded borrowing of book 'Ang Daan to Somewhere' by Ana (QR: B-2)");
  });

  it('leaves other reasons, partial matches, empty and null values alone', () => {
    expect(toBorrowAuditReason("Returned book 'X' from Ana (QR: B-2)")).toBe("Returned book 'X' from Ana (QR: B-2)");
    expect(toBorrowAuditReason('Checked out book without the usual shape')).toBe('Checked out book without the usual shape');
    expect(toBorrowAuditReason('')).toBe('');
    expect(toBorrowAuditReason(null)).toBeNull();
    expect(toBorrowAuditReason(undefined)).toBeUndefined();
  });
});

describe('toBorrowWording', () => {
  it('maps the RPC checkout errors and passes unknown messages through', () => {
    expect(toBorrowWording('This copy is not available for checkout.')).toBe('This copy is not available to borrow.');
    expect(toBorrowWording('Something else')).toBe('Something else');
    expect(toBorrowWording(null)).toBeNull();
  });
});
