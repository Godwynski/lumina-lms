import { describe, expect, it } from 'vitest';
import { parseImportRows, unusedImportColumns } from '@/lib/catalog-import';
import { coverFileError, coverFileKey, reviewCoverFiles } from '@/lib/cover-files';
import { exportJson, exportRows, type ExportBook } from '@/lib/catalog-export';
import { isValidIsbn, readIsbnList, toIsbn13 } from '@/lib/isbn';

const image = (name: string, size = 10, type = 'image/jpeg') => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

describe('ISBN checks', () => {
  it.each([['978-0-13-235088-4', true], ['0132350882', true], ['080442957X', true], ['9780132350885', false], ['0132350883', false],
    ['978013235088', false], ['', false], ['not an isbn', false]])('%s is %s', (value, valid) => expect(isValidIsbn(value)).toBe(valid));

  it('treats the 10 and 13 digit forms as one ISBN', () => {
    expect(toIsbn13('0-13-235088-2')).toBe('9780132350884');
    expect(toIsbn13('9780132350884')).toBe('9780132350884');
    expect(toIsbn13('local-1')).toBe('LOCAL1');
  });

  it('reads a pasted list, counting repeats as copies and naming what is wrong', () => {
    const list = readIsbnList('9780132350884\r\n0132350882, 9780743273565;\t123\n9780132350885');
    expect(list.titles).toEqual([{ isbn: '9780132350884', copies: 2 }, { isbn: '9780743273565', copies: 1 }]);
    expect(list.isbns).toEqual(['9780132350884', '9780132350884', '9780743273565']);
    expect(list.invalid).toEqual(['123', '9780132350885']);
    expect(readIsbnList(' , \n ').titles).toEqual([]);
  });

  it('stops at 50 copies of one ISBN', () => {
    const { isbns, tooMany } = readIsbnList(Array(52).fill('9780132350884').join('\n'));
    expect(isbns).toHaveLength(50);
    expect(tooMany).toHaveLength(2);
  });
});

describe('Title list rows', () => {
  it('names what blocks a row', () => {
    const [noTitle, noAuthor, both] = parseImportRows([{ Author: 'A' }, { Title: 'T', Author: '  ' }, {}]);
    expect([noTitle.problems, noAuthor.problems, both.problems]).toEqual([['No title'], ['No author'], ['No title', 'No author']]);
  });

  it.each([
    ['Copies', 'three', 1, 'is not a number'], ['Copies', 80, 50, 'limit is 50'], ['Copies', -2, 0, 'below zero'], ['Copies', 2.7, 2, 'not a whole number'],
  ])('says when %s is changed from %s to %s', (heading, value, stock, warning) => {
    const [row] = parseImportRows([{ Title: 'T', Author: 'A', [heading]: value }]);
    expect(row.stock).toBe(stock);
    expect(row.warnings).toEqual([expect.stringContaining(warning)]);
    expect(row.problems).toBeUndefined();
  });

  it('leaves unusable values blank, keeps a printed wrong check digit, and says so', () => {
    const [row] = parseImportRows([{ Title: 'T', Author: 'A', ISBN: '9.78E+12', Year: 'c2001', 'Cover URL': 'javascript:alert(1)' }]);
    expect(row).toMatchObject({ isbn: '', published_year: '', cover_url: '' });
    expect(row.warnings).toHaveLength(3);
    const [wrongDigit] = parseImportRows([{ Title: 'T', Author: 'A', ISBN: '9780132350885' }]);
    expect(wrongDigit.isbn).toBe('9780132350885');
    expect(wrongDigit.warnings).toEqual([expect.stringContaining('check digit')]);
  });

  it('keeps edition, publisher, author number and cover, and lists headings it does not use', () => {
    const rows = [{ Title: 'T', Author: 'A', Edition: '2nd', Publisher: 'P', 'Author No.': 'M1', 'Cover URL': 'https://x.test/a.jpg', Remarks: 'old', Empty: '' }];
    expect(parseImportRows(rows)[0]).toMatchObject({ edition: '2nd', publisher: 'P', cover_url: 'https://x.test/a.jpg' });
    expect(unusedImportColumns(rows)).toContain('Remarks');
    expect(unusedImportColumns(rows)).not.toContain('Empty');
    expect(unusedImportColumns(rows)).not.toContain('Edition');
  });
});

describe('Cover files', () => {
  it.each([['4622.jpg', '4622'], ['6367a (1).JPEG', '6367a'], ['ACC-00010.png', 'ACC-00010'], [' 978-0132350884.webp', '978-0132350884']])('%s means %s', (name, key) =>
    expect(coverFileKey(name)).toBe(key));

  it('refuses empty, oversized, HEIC and non-image files', () => {
    expect(coverFileError(image('1.jpg'))).toBeNull();
    expect(coverFileError(image('1.jpg', 20 * 1024 * 1024))).toBeNull();
    expect(coverFileError(image('1.jpg', 20 * 1024 * 1024 + 1))).toContain('20 MB');
    expect(coverFileError(image('1.jpg', 0))).toContain('empty');
    expect(coverFileError(image('1.HEIC', 5, 'image/heic'))).toContain('JPG');
    expect(coverFileError(image('1.svg', 5, 'image/svg+xml'))).toContain('Unsupported');
  });

  it('gives each title one image and says why the rest are left out', () => {
    const match = { bookId: 'b1', title: 'T', author: 'A', hasCover: false };
    const rows = reviewCoverFiles([image('1.pdf', 5, 'application/pdf'), image('4622.jpg'), image('4623.jpg'), image('9999.jpg')], [match, match, match, null]);
    expect(rows.map(({ error }) => error)).toEqual([expect.stringContaining('Unsupported'), null, 'Same title as 4622.jpg.', expect.stringContaining('"9999"')]);
  });
});

describe('Catalog export rows', () => {
  const book = { id: '1', title: 'T', author: 'A', isbn: null, dewey_decimal: null, description: null, published_year: null, cover_url: null, tags: ['x', 'y'], location: null, section: null, is_active: false, created_at: '', total_copies: 0, categories: [{ name: 'One' }, { name: 'Two' }] } satisfies ExportBook;
  it('writes the chosen columns in order, with blanks rather than nulls', () => {
    expect(exportRows([book], ['tags', 'title', 'status', 'total_copies', 'category', 'isbn'])).toEqual([
      { Title: 'T', ISBN: '', Category: 'One, Two', Tags: 'x, y', Status: 'Archived', 'Total Copies': 0 }]);
    expect(exportRows([{ ...book, categories: null }], ['category'])).toEqual([{ Category: 'Uncategorized' }]);
  });
  it('keeps real types in JSON', () => {
    expect(exportJson([book], ['tags', 'published_year', 'available_copies', 'isbn', 'status'])).toEqual([
      { isbn: '', published_year: null, tags: ['x', 'y'], status: 'Archived', available_copies: 0 }]);
  });
});
