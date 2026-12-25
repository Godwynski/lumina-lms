import { describe, expect, it } from 'vitest';
import { actionErrorMessage, errorText } from '@/lib/action-error';

describe('errorText', () => {
  const offline = 'No connection. Check your internet, then try again.';

  it.each([
    ['Chrome', 'Failed to fetch'],
    ['Firefox', 'NetworkError when attempting to fetch resource.'],
    ['Safari', 'Load failed'],
  ])('explains a lost connection in plain words (%s)', (_browser, message) => {
    expect(errorText(new TypeError(message), 'Export failed')).toBe(offline);
  });

  it("keeps the server's own reason, even when it mentions fetching", () => {
    expect(errorText(new Error('A copy is still borrowed.'), 'Archive failed')).toBe('A copy is still borrowed.');
    expect(errorText(new Error('Failed to fetch audit logs'), 'Export failed')).toBe('Failed to fetch audit logs');
  });

  it('never shows a programming error or an empty message', () => {
    expect(errorText(new TypeError("Cannot read properties of undefined (reading 'id')"), 'Update failed')).toBe('Update failed');
    expect(errorText(new Error(''), 'Update failed')).toBe('Update failed');
    expect(errorText('down', 'Update failed')).toBe('Update failed');
    expect(errorText(null, 'Update failed')).toBe('Update failed');
  });
});

describe('actionErrorMessage', () => {
  it('shows the first field problem when validation failed, otherwise the error', () => {
    expect(actionErrorMessage({ error: 'Validation failed', validationErrors: { title: [], author: ['Author is required'] } })).toBe('Author is required');
    expect(actionErrorMessage({ error: 'Validation failed' })).toBe('Validation failed');
    expect(actionErrorMessage({ error: 'Not allowed', validationErrors: { title: ['x'] } })).toBe('Not allowed');
  });
});
