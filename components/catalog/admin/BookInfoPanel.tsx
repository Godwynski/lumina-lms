'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Edit3, Loader2, RotateCw, Save } from 'lucide-react';
import { toast } from 'sonner';
import { FieldGroup } from '@/components/common/FieldGroup';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useReturnFocus } from '@/hooks/use-return-focus';
import { actionErrorMessage, errorText } from '@/lib/action-error';
import { getCategories, restoreBook, softDeleteBook, updateBook } from '@/lib/actions/catalog';
import { bookTypeLabel } from '@/lib/borrow-period';
import { focusOnOpen } from '@/lib/focus-field';
import { coverFileError } from '@/lib/cover-files';
import { blockNonIntegerKeys, sanitizeIntegerInput, sanitizeIsbnInput } from '@/lib/input-sanitizers';
import { cleanIsbn, isValidIsbn } from '@/lib/isbn';
import type { Book } from '@/lib/types';
import { uploadCover } from '@/lib/upload-cover';
import { cn, getCategoryName } from '@/lib/utils';
import { MAX_BOOK_TITLE_LENGTH } from '@/lib/validations/limits';
import { BookTypeSelect } from '../BookTypeSelect';

const FIELD_CLASS = 'h-11 border-border bg-background text-base shadow-none sm:text-sm';

const draftOf = (book: Book) => ({
  title: book.title,
  author: book.author,
  isbn: book.isbn || '',
  category_id: book.category_id || '',
  description: book.description || '',
  published_year: book.published_year ? String(book.published_year) : '',
  cover_url: book.cover_url || '',
  section: book.section || '',
  location: book.location || '',
  dewey_decimal: book.dewey_decimal || '',
  edition: book.edition || '',
  publisher: book.publisher || '',
  author_number: book.author_number || '',
  copyright_text: book.copyright_text || '',
  is_fiction: Boolean(book.is_fiction),
});
type Draft = ReturnType<typeof draftOf>;
type TextField = Exclude<keyof Draft, 'is_fiction'>;

interface BookInfoPanelProps {
  book: Book;
  canManage: boolean;
  /** Loads the book again after it was saved or restored. */
  onChanged: () => Promise<void>;
  onArchived: () => void;
}

export function BookInfoPanel({ book, canManage, onChanged, onArchived }: BookInfoPanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  useReturnFocus(isEditing, editButton);
  if (canManage && isEditing) {
    return <EditBookForm book={book} onChanged={onChanged} onArchived={onArchived} onClose={() => setIsEditing(false)} />;
  }

  const fields = [
    { label: 'ISBN', value: book.isbn },
    { label: 'Call number', value: book.dewey_decimal },
    { label: 'Author number', value: book.author_number },
    { label: 'Edition or volume', value: book.edition },
    { label: 'Publisher', value: book.publisher },
    { label: 'Category', value: getCategoryName(book.categories) },
    { label: 'Book type', value: bookTypeLabel(book.is_fiction) },
    { label: 'Published year', value: book.copyright_text || book.published_year },
    { label: 'Section', value: book.section },
    { label: 'Shelf location', value: book.location },
  ];
  return (
    <section aria-label="Book information" className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Book information</h3>
        {canManage && (
          <Button ref={editButton} type="button" variant="outline" className="min-h-11" onClick={() => setIsEditing(true)}>
            <Edit3 aria-hidden="true" /> Edit book information
          </Button>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {fields.map(({ label, value }) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 break-words text-sm">{value ?? 'Not recorded'}</dd>
          </div>
        ))}
      </dl>
      <div className="border-t border-border pt-4">
        <h4 className="text-sm font-semibold">Description</h4>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
          {book.description || 'No description available.'}
        </p>
      </div>
    </section>
  );
}

function EditBookForm({ book, onChanged, onArchived, onClose }: Omit<BookInfoPanelProps, 'canManage'> & { onClose: () => void }) {
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const [draft, setDraft] = useState(() => draftOf(book));
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'saving' | 'archiving' | 'restoring' | null>(null);
  const [isConfirmingArchive, setIsConfirmingArchive] = useState(false);
  const archiveArea = useRef<HTMLDivElement>(null);
  useReturnFocus(isConfirmingArchive || busy === 'restoring', archiveArea);
  // The book's own category until the full list arrives.
  const [categories, setCategories] = useState<{ id: string; name: string }[]>(
    book.category_id ? [{ id: book.category_id, name: getCategoryName(book.categories) ?? 'Current category' }] : [],
  );
  useEffect(() => {
    getCategories().then(setCategories, () => toast.error('Could not load the categories.'));
  }, []);

  const lastYear = new Date().getFullYear() + 1;
  const change = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));

  const save = async () => {
    const year = draft.published_year.trim() ? Number(draft.published_year) : null;
    if (year !== null && (!Number.isInteger(year) || year < 1000 || year > lastYear)) {
      throw new Error(`Published year must be between 1000 and ${lastYear}`);
    }
    if (!book.isbn && draft.isbn.trim() && !isValidIsbn(draft.isbn)) {
      throw new Error('This ISBN is not valid. Check the digits, or leave it blank.');
    }
    let cover_url = draft.cover_url || null;
    if (coverFile) {
      cover_url = await uploadCover(coverFile);
      // Saving again after an error does not upload the picture twice.
      change({ cover_url: cover_url ?? '' });
      setCoverFile(null);
    }
    const result = await updateBook({
      id: book.id,
      bookData: {
        title: draft.title,
        author: draft.author,
        isbn: (book.isbn ? draft.isbn.trim() : cleanIsbn(draft.isbn)) || null,
        category_id: draft.category_id || null,
        description: draft.description || null,
        published_year: year,
        cover_url,
        section: draft.section || null,
        location: draft.location || null,
        dewey_decimal: draft.dewey_decimal || null,
        edition: draft.edition || null,
        publisher: draft.publisher || null,
        author_number: draft.author_number || null,
        copyright_text: draft.copyright_text || null,
        is_fiction: draft.is_fiction,
      },
    });
    if (!result.success) throw new Error(actionErrorMessage(result));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy('saving');
    setError(null);
    try {
      await save();
      toast.success('Book information saved');
      await onChanged();
      router.refresh();
      onClose();
    } catch (err) {
      const message = errorText(err, 'Update failed');
      setError(message);
      toast.error(message);
      setBusy(null);
    }
  };

  const setArchived = async (archive: boolean) => {
    setBusy(archive ? 'archiving' : 'restoring');
    try {
      const result = await (archive ? softDeleteBook : restoreBook)(book.id);
      if (!result.success) throw new Error(result.error);
      toast.success(archive ? 'Book archived' : 'Book restored');
      if (archive) onArchived();
      else await onChanged();
      router.refresh();
    } catch (err) {
      toast.error(errorText(err, archive ? 'Archive failed' : 'Restore failed'));
      setIsConfirmingArchive(false);
    } finally {
      setBusy(null);
    }
  };

  const textField = (key: TextField, label: string, maxLength: number, className: string, placeholder?: string) => (
    <FieldGroup label={label} className={cn('min-w-0', className)}>
      <Input value={draft[key]} maxLength={maxLength} placeholder={placeholder} onChange={(event) => change({ [key]: event.target.value })} className={FIELD_CLASS} />
    </FieldGroup>
  );

  return (
    <form aria-label="Edit book information" onSubmit={submit} noValidate className="rounded-xl border border-border bg-card">
      <div className="space-y-5 p-4 sm:p-5">
        <h3 ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">Edit book information</h3>

        <fieldset disabled={busy !== null} className="min-w-0">
          <legend className="mb-3 text-sm font-semibold">Catalog details</legend>
          <div className="grid gap-3 sm:grid-cols-2 [&_label]:text-sm">
            {textField('title', 'Title', MAX_BOOK_TITLE_LENGTH, 'sm:col-span-2')}
            {textField('author', 'Author', 255, '')}
            <FieldGroup label="Category" className="min-w-0">
              <Select value={draft.category_id || 'none'} disabled={busy !== null} onValueChange={(value) => change({ category_id: value === 'none' ? '' : value })}>
                <SelectTrigger wrap className={cn('min-h-11 w-full', FIELD_CLASS)}>
                  <SelectValue placeholder="Select a category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">General / Uncategorized</SelectItem>
                  {categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </FieldGroup>
            <FieldGroup label="Book type" className="min-w-0">
              <BookTypeSelect isFiction={draft.is_fiction} className={cn('min-h-11 w-full', FIELD_CLASS)} onChange={(is_fiction) => change({ is_fiction })} />
            </FieldGroup>
            <FieldGroup label="Published year" className="min-w-0">
              <Input
                type="number"
                inputMode="numeric"
                min={1000}
                max={lastYear}
                value={draft.published_year}
                onKeyDown={blockNonIntegerKeys}
                onChange={(event) => change({ published_year: sanitizeIntegerInput(event.target.value, 4) })}
                className={FIELD_CLASS}
              />
            </FieldGroup>
            <FieldGroup label="ISBN" className="min-w-0">
              <Input
                value={draft.isbn}
                readOnly={Boolean(book.isbn)}
                placeholder="Not recorded"
                maxLength={17}
                onChange={(event) => change({ isbn: sanitizeIsbnInput(event.target.value, true) })}
                className={cn(FIELD_CLASS, book.isbn && 'bg-muted/40 text-muted-foreground')}
              />
            </FieldGroup>
            {textField('dewey_decimal', 'Call number', 40, '')}
            {textField('edition', 'Edition or volume', 120, '', 'e.g. 2nd or Vol 1')}
            {textField('publisher', 'Publisher', 255, '')}
            {textField('author_number', 'Author number', 40, '', 'e.g. M37c')}
            {textField('copyright_text', 'Copyright (if not a single year)', 40, '', 'e.g. 1998-99')}
          </div>
        </fieldset>

        <fieldset disabled={busy !== null} className="min-w-0">
          <legend className="mb-3 text-sm font-semibold">Cover</legend>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <input
              type="file"
              aria-label="Cover image"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="min-w-0 max-w-full rounded-lg border border-border p-2 file:mr-3 file:min-h-9 file:rounded-md file:border-0 file:bg-muted file:px-3 file:font-medium"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                const problem = file && coverFileError(file);
                setError(problem);
                if (problem) event.target.value = '';
                setCoverFile(problem ? null : file);
              }}
            />
            {draft.cover_url && !coverFile && (
              <Button type="button" variant="outline" className="min-h-11" onClick={() => change({ cover_url: '' })}>Remove cover</Button>
            )}
          </div>
          <p role="status" className="mt-2 text-xs text-muted-foreground">
            {coverFile ? `${coverFile.name} will be saved as the cover.`
              : book.cover_url && !draft.cover_url ? 'The cover will be removed when you save.'
                : 'JPG, PNG, WEBP or GIF, up to 20 MB. Optional.'}
          </p>
        </fieldset>

        <fieldset disabled={busy !== null} className="min-w-0">
          <legend className="mb-3 text-sm font-semibold">Shelf placement and description</legend>
          <div className="grid gap-3 sm:grid-cols-2 [&_label]:text-sm">
            {textField('location', 'Shelf location', 80, '', 'e.g. Second Floor')}
            {textField('section', 'Section', 80, '', 'e.g. Fiction')}
            <FieldGroup label="Description" className="sm:col-span-2">
              <Textarea
                maxLength={4000}
                value={draft.description}
                onChange={(event) => change({ description: event.target.value })}
                className="min-h-24 rounded-lg border-border bg-background text-base shadow-none sm:text-sm"
              />
            </FieldGroup>
          </div>
        </fieldset>

        <div ref={archiveArea} tabIndex={-1} className="border-t border-border pt-3 outline-none">
          {!book.is_active ? (
            <Button type="button" variant="outline" onClick={() => setArchived(false)} disabled={busy !== null} className="min-h-11">
              {busy === 'restoring' ? <Loader2 aria-hidden="true" className="animate-spin" /> : <RotateCw aria-hidden="true" />}
              Restore book
            </Button>
          ) : isConfirmingArchive ? (
            <div className="flex flex-wrap items-center gap-2">
              <p ref={focusOnOpen} tabIndex={-1} className="text-sm font-medium outline-none">Archive this book?</p>
              <Button type="button" onClick={() => setArchived(true)} disabled={busy !== null} variant="destructive" className="min-h-11">Yes, archive</Button>
              <Button type="button" variant="ghost" onClick={() => setIsConfirmingArchive(false)} className="min-h-11">Keep book</Button>
            </div>
          ) : (
            <Button type="button" variant="ghost" onClick={() => setIsConfirmingArchive(true)} disabled={busy !== null} className="min-h-11 text-destructive">
              <Archive aria-hidden="true" /> Archive book
            </Button>
          )}
        </div>
      </div>

      <div className="[@media(min-height:37.5rem)]:sticky bottom-0 z-10 space-y-2 rounded-b-xl border-t border-border bg-card px-4 py-3 sm:px-5">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy === 'saving'} className="min-h-11">Cancel</Button>
          <Button type="submit" disabled={busy !== null} className="min-h-11">
            {busy === 'saving' ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Save aria-hidden="true" />}
            {busy === 'saving' ? 'Saving…' : 'Save Changes'}
          </Button>
        </div>
      </div>
    </form>
  );
}
