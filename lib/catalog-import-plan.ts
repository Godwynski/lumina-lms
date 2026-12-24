import { importYear, MAX_COPIES_PER_ROW } from '@/lib/catalog-import';
import type { EnrichmentBook } from '@/lib/catalog-import-worker';
import { hasCopyAcquisition, type CopyAcquisition } from '@/lib/copy-acquisition';
import { cleanIsbn, toIsbn13 } from '@/lib/isbn';
import { editionKey } from '@/lib/register-import';
import { copyAcquisitionSchema } from '@/lib/validations/copies';

export interface ImportBookRow {
  title?: string;
  author?: string;
  isbn?: string | number;
  category?: string;
  published_year?: string;
  description?: string;
  stock?: string | number;
  cover_url?: string;
  tags?: string;
  location?: string;
  section?: string;
  dewey_decimal?: string | number;
  edition?: string;
  publisher?: string;
  author_number?: string;
  rowNumber?: number;
  acquisition?: CopyAcquisition;
}

export interface ImportRowOutcome {
  row: number;
  title: string;
  author: string;
  isbn: string;
  /** new: a new title. copies: copies for a title that is already there. skipped: nothing is saved. */
  outcome: 'new' | 'copies' | 'skipped';
  copies: number;
  reason: string;
}

export type SavedBook = {
  id: string; isbn: string | null; title: string | null; author: string | null; edition?: string | null; cover_url?: string | null;
};

interface NewBook {
  row: number;
  /** One entry per copy. */
  acquisitions: (CopyAcquisition | null)[];
  book: Record<string, unknown>;
  /** A category that does not exist yet. */
  categoryName?: string;
}

const rowNumber = (row: ImportBookRow, index: number) =>
  Number.isSafeInteger(row.rowNumber) && row.rowNumber! > 0 ? row.rowNumber! : index + 1;

export function readAcquisition(row: ImportBookRow, index: number) {
  if (row.acquisition == null) return null;
  const { success, data, error } = copyAcquisitionSchema.safeParse(row.acquisition);
  if (!success) throw new Error(`Row ${rowNumber(row, index)}: ${error.issues[0].message}`);
  return hasCopyAcquisition(data) ? data : null;
}

/** Finds the title a row means: a saved one by its id, or one that is new in the same file. */
function titleIndex() {
  type Match = string | NewBook;
  const byIsbn = new Map<string, Match>();
  const byTitle = new Map<string, { match: Match; edition: string }[]>();
  const isbnKey = (isbn: string) => cleanIsbn(isbn) && toIsbn13(isbn);
  const titleKey = (title: string, author: string) => `${title.trim().toLowerCase()}|||${author.trim().toLowerCase()}`;

  return {
    add(match: Match, { isbn, title, author, edition }: Omit<SavedBook, 'id'>) {
      if (isbn && isbnKey(isbn)) byIsbn.set(isbnKey(isbn), match);
      if (!title || !author) return;
      const key = titleKey(title, author);
      byTitle.set(key, [...(byTitle.get(key) ?? []), { match, edition: editionKey(edition) }]);
    },
    isbn: (isbn: string) => byIsbn.get(isbnKey(isbn)),
    /** A title saved without an edition may be the wanted one, so it is never doubled. */
    title(title: string, author: string, edition: string) {
      const all = byTitle.get(titleKey(title, author)) ?? [];
      const exact = all.filter((entry) => entry.edition === editionKey(edition));
      const entries = !edition ? all : exact.length ? exact : all.filter((entry) => !entry.edition);
      return entries.map(({ match }) => match);
    },
  };
}

/** Works out what each row of a spreadsheet would do. Saves nothing. */
export function planCatalogImport(
  books: ImportBookRow[],
  saved: SavedBook[],
  categoryIds: Map<string, string>,
  addCopiesToDuplicates = false,
) {
  const acquisitions = books.map(readAcquisition);
  const savedById = new Map(saved.map((book) => [book.id, book]));
  const titles = titleIndex();
  for (const book of saved) titles.add(book.id, book);

  const logs: string[] = [];
  const rows: ImportRowOutcome[] = [];
  const newBooks: NewBook[] = [];
  const copyRows: { book_id: string; acquisition?: CopyAcquisition }[] = [];
  const enrichmentBooks = new Map<string, EnrichmentBook>();
  let duplicateCount = 0;

  for (const [index, row] of books.entries()) {
    const number = rowNumber(row, index);
    const title = row.title?.trim() ?? '';
    const author = row.author?.trim() ?? '';
    const isbn = String(row.isbn ?? '').trim();
    const edition = row.edition?.trim() ?? '';
    const log = (text: string) => logs.push(`[Row ${number}] ${text}`);
    const decide = (outcome: ImportRowOutcome['outcome'], copies: number, reason: string) =>
      rows.push({ row: number, title, author, isbn, outcome, copies, reason });

    if (!title || !author) {
      log('Skipped: Missing title or author');
      decide('skipped', 0, 'No title or author');
      continue;
    }

    const stock = parseInt(String(row.stock ?? '1'), 10);
    const copies = Number.isNaN(stock) ? 1 : Math.min(Math.max(stock, 0), MAX_COPIES_PER_ROW);
    if (stock > MAX_COPIES_PER_ROW) log(`Stock capped at ${MAX_COPIES_PER_ROW} copies (file said ${stock}).`);
    const acquisition = acquisitions[index];

    const sameIsbn = titles.isbn(isbn);
    const sameTitle = titles.title(title, author, edition);
    if (!sameIsbn && sameTitle.length > 1) {
      duplicateCount++;
      log(`Skipped: several editions of "${title}" by ${author} exist. Add copies from the title's page.`);
      decide('skipped', 0, 'Several editions of this title are in the catalog. Give the edition or the ISBN, or add copies from the title\'s page');
      continue;
    }

    const match = sameIsbn ?? sameTitle[0];
    if (match) {
      duplicateCount++;
      const isSaved = typeof match === 'string';
      if (isSaved) {
        const existing = savedById.get(match);
        enrichmentBooks.set(match, {
          id: match, isbn: existing?.isbn || isbn || null, title: existing?.title || title,
          cover_url: row.cover_url || enrichmentBooks.get(match)?.cover_url || existing?.cover_url || null,
        });
      } else {
        match.book.cover_url ||= row.cover_url || null;
      }

      const reason = sameIsbn ? `matching ISBN (${isbn})` : `matching Title & Author ("${title}" by ${author})`;
      if (!addCopiesToDuplicates || copies === 0) {
        log(`Skipped duplicate (${reason}).`);
        decide('skipped', 0, `Already in ${isSaved ? 'the catalog' : 'an earlier row'}: ${reason}`);
      } else if (isSaved) {
        copyRows.push(...Array.from({ length: copies }, () => ({ book_id: match, ...(acquisition ? { acquisition } : {}) })));
        log(`Duplicate (${reason}): adding ${copies} copies to the existing book.`);
        decide('copies', copies, `Already in the catalog: ${reason}`);
      } else {
        const accepted = Math.min(copies, MAX_COPIES_PER_ROW - match.acquisitions.length);
        match.acquisitions.push(...Array<CopyAcquisition | null>(accepted).fill(acquisition));
        log(`Duplicate of an earlier row (${reason}): adding ${accepted} of ${copies} requested copies.`);
        decide(accepted ? 'copies' : 'skipped', accepted, `Same title as an earlier row: ${accepted} of ${copies} copies added`);
      }
      continue;
    }

    const category = row.category?.trim();
    const categoryId = category ? categoryIds.get(category.toLowerCase()) ?? null : null;
    const newBook: NewBook = {
      row: number,
      acquisitions: Array<CopyAcquisition | null>(copies).fill(acquisition),
      ...(category && !categoryId ? { categoryName: category } : {}),
      book: {
        title,
        author,
        isbn: isbn || null,
        category_id: categoryId,
        description: row.description || null,
        published_year: importYear(row.published_year),
        cover_url: row.cover_url || null,
        tags: (row.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean),
        location: row.location || null,
        section: row.section || null,
        dewey_decimal: row.dewey_decimal ? String(row.dewey_decimal).trim() : null,
        edition: edition || null,
        publisher: row.publisher?.trim() || null,
        author_number: row.author_number?.trim() || null,
        is_active: true,
      },
    };
    titles.add(newBook, { isbn, title, author, edition });
    newBooks.push(newBook);
    decide('new', copies, 'New title');
  }

  return { rows, logs, newBooks, copyRows, enrichmentBooks, duplicateCount };
}
