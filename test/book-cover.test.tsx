import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { BookCover, DEFAULT_BOOK_COVER } from '@/components/common/BookCover';
import { cleanupClients, renderClient } from './helpers/render';

const cover = (container: HTMLElement) => container.querySelector('img') as HTMLImageElement;
/** The cover's own address, also when it goes through Next's image optimizer. */
const shown = (container: HTMLElement) => {
  const url = new URL(cover(container).src);
  return url.searchParams.get('url') ?? url.href;
};

/** Fires the browser's load or error event for an image of the given size. */
async function settle(img: HTMLImageElement, event: 'load' | 'error', size = 200) {
  Object.defineProperty(img, 'naturalWidth', { value: size, configurable: true });
  Object.defineProperty(img, 'naturalHeight', { value: size, configurable: true });
  await act(async () => { img.dispatchEvent(new Event(event)); });
}

describe('BookCover', () => {
  afterEach(cleanupClients);

  it.each([null, undefined, '', '   '])('shows the default cover when the book has none (%j)', async (src) => {
    const { container } = await renderClient(<BookCover src={src} alt="SICP" />);
    expect(shown(container)).toBe(DEFAULT_BOOK_COVER);
    expect(cover(container)).toHaveAttribute('alt', 'SICP');
  });

  it('keeps a cover that loads, and replaces one that fails or is a blank 1x1 image', async () => {
    const { container, rerender } = await renderClient(<BookCover src="https://covers.test/a.jpg" />);
    await settle(cover(container), 'load');
    expect(shown(container)).toBe('https://covers.test/a.jpg');

    await rerender(<BookCover src="https://covers.test/blank.jpg" />);
    await settle(cover(container), 'load', 1);
    expect(shown(container)).toBe(DEFAULT_BOOK_COVER);

    // A new cover for the same book is tried again.
    await rerender(<BookCover src="https://covers.test/new.jpg" />);
    expect(shown(container)).toBe('https://covers.test/new.jpg');
    await settle(cover(container), 'error');
    expect(shown(container)).toBe(DEFAULT_BOOK_COVER);
  });

  it('renders nothing when the default cover fails too, so what is behind it shows', async () => {
    const { container } = await renderClient(<BookCover src={null} />);
    await settle(cover(container), 'error');
    expect(cover(container)).toBeNull();
  });
});
