'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { fetchISBNDetails } from '@/lib/actions/isbn-lookup';
import { createBook, getCategories } from '@/lib/actions/catalog';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { uploadCover } from '@/lib/upload-cover';
import { ISBNLookupBar } from '@/components/catalog/add/ISBNLookupBar';
import { BookDetailsForm } from '@/components/catalog/add/BookDetailsForm';
import { CoverUploader } from '@/components/catalog/add/CoverUploader';
import { toast } from 'sonner';
import { NavigationGuard } from '@/components/layout/NavigationGuard';
import { EMPTY_ACQUISITION } from '@/components/catalog/CopyAcquisitionFields';
import { hasCopyAcquisition } from '@/lib/copy-acquisition';
import { copyAcquisitionSchema } from '@/lib/validations/copies';
import { actionErrorMessage, errorText } from '@/lib/action-error';
import { focusField } from '@/lib/focus-field';

const EMPTY_FORM = {
  title: '',
  author: '',
  isbn: '',
  categoryId: '',
  tags: '',
  location: '',
  section: '',
  cover_url: '',
  copies: 1,
  dewey_decimal: '',
  description: '',
  published_year: '',
  edition: '',
  publisher: '',
  author_number: '',
  copyright_text: '',
  is_fiction: false,
};

export function AddBookClient() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const lookupRequest = useRef(0);
  const [isbnLoading, setIsbnLoading] = useState(false);
  
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [acquisition, setAcquisition] = useState(EMPTY_ACQUISITION);
  const [acquisitionError, setAcquisitionError] = useState<string | null>(null);
  const hasAcquisition = hasCopyAcquisition(acquisition);

  const [coverFile, setCoverFile] = useState<File | null>(null);
  // Set after a successful save so leaving the page doesn't trigger the guard.
  const [saved, setSaved] = useState(false);
  const isDirty =
    !saved &&
    (coverFile !== null ||
      hasAcquisition ||
      (Object.keys(EMPTY_FORM) as Array<keyof typeof EMPTY_FORM>).some((k) => formData[k] !== EMPTY_FORM[k]));
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);


  const handleIsbnLookup = useCallback(async (isbnCandidate?: string) => {
    const sourceIsbn = (isbnCandidate ?? formData.isbn).trim();
    if (!sourceIsbn) return;
    
    const request = ++lookupRequest.current;
    setIsbnLoading(true);
    try {
      const result = await fetchISBNDetails(sourceIsbn);
      if (request !== lookupRequest.current) return;
      if (!result.success) { toast.error(result.error); return; }
      const book = result.book;
      setFormData(prev => ({ ...prev, isbn: book.isbn, title: book.title,
        author: book.author, cover_url: book.cover_url,
        tags: book.tags.join(', '), description: book.description,
        published_year: book.published_year ? String(book.published_year) : '', dewey_decimal: book.dewey_decimal,
        categoryId: categories.find(category => book.tags.some(tag => tag.split(' / ').some(subject => [category.name, ...category.name.split(/\s*[&/]\s*/)].some(name => subject.trim().toLowerCase() === name.trim().toLowerCase()))))?.id || prev.categoryId }));
      if (book.cover_url) setCoverFile(null);
      toast.success('Book details retrieved. Review them before saving.');
    } catch {
      if (request === lookupRequest.current) toast.error('Could not retrieve book details. Retry or enter them manually.');
    } finally {
      if (request === lookupRequest.current) setIsbnLoading(false);
    }
  }, [formData.isbn, categories]);

  useEffect(() => {
    async function loadCategories() {
      try {
        const data = await getCategories();
        setCategories((data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })));
      } catch (err) {
        console.error('Failed to load categories', err);
      }
    }
    void loadCategories();
  }, []);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(coverFile);
    setCoverPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [coverFile]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setValidationAttempted(true);
    if (!e.currentTarget.checkValidity()) {
      // The form is long: go to the first field that needs correcting.
      focusField((Array.from(e.currentTarget.elements) as HTMLInputElement[]).find((field) => !field.checkValidity()));
      return;
    }
    const validation = copyAcquisitionSchema.safeParse(acquisition);
    if (!validation.success) {
      setAcquisitionError(validation.error.issues[0].message);
      return;
    }
    setLoading(true);

    try {
      let finalCoverUrl = formData.cover_url;
      if (coverFile) finalCoverUrl = await uploadCover(coverFile);
      else if (formData.cover_url.startsWith('http')) finalCoverUrl = await uploadCover(formData.cover_url);

      const tagsArray = formData.tags.split(',').map(tag => tag.trim()).filter(Boolean);

      const result = await createBook({
        bookData: {
          title: formData.title,
          author: formData.author,
          isbn: formData.isbn || null,
          category_id: formData.categoryId || null,
          tags: tagsArray,
          location: formData.location,
          section: formData.section,
          cover_url: finalCoverUrl,
          dewey_decimal: formData.dewey_decimal || null,
          description: formData.description || null,
          published_year: formData.published_year ? Number(formData.published_year) : null,
          edition: formData.edition || null,
          publisher: formData.publisher || null,
          author_number: formData.author_number || null,
          copyright_text: formData.copyright_text || null,
          is_fiction: formData.is_fiction,
        },
        copiesCount: formData.copies,
        ...(hasAcquisition ? { acquisition } : {}),
      });

      if (!result.success) throw new Error(actionErrorMessage(result));

      setSaved(true);
      toast.success('Book added successfully', { description: `${formData.title} has been added to the catalog.` });
      router.refresh();
      router.push('/inventory');
    } catch (err: unknown) {
      const message = errorText(err, 'Failed to add book');
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const updateFormData = (updates: Partial<typeof formData>) => {
    if (updates.isbn !== undefined) { lookupRequest.current++; setIsbnLoading(false); }
    setFormData(prev => ({ ...prev, ...updates }));
  };

  return (
    <div className="w-full space-y-6 [container-type:inline-size]">
      <NavigationGuard isDirty={isDirty} message="You have an unsaved book draft. Leave this page and discard it?" />
      <div className="grid grid-cols-1 gap-8 lg:[@container(min-width:42rem)]:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:[@container(min-width:42rem)]:col-span-2">
          <form noValidate onSubmit={handleSubmit} className="space-y-8 rounded-2xl border border-border/40 bg-card p-4 sm:p-8 relative overflow-hidden">
            
            <ISBNLookupBar 
              isbn={formData.isbn}
              onIsbnChange={(isbn) => updateFormData({ isbn })}
              onFetchData={() => void handleIsbnLookup()}
              isbnLoading={isbnLoading}
            />

            <BookDetailsForm 
              formData={formData}
              onUpdate={updateFormData}
              categories={categories}
              hideIsbnField
              validationAttempted={validationAttempted}
              acquisition={acquisition}
              onAcquisitionChange={(value) => {
                setAcquisition(value);
                setAcquisitionError(null);
              }}
              acquisitionError={acquisitionError}
            />

            <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-3 pt-6 border-t border-border/30 mt-8">
              <Button 
                type="button" 
                variant="outline"
                asChild
                className="w-full sm:w-auto rounded-lg px-6 text-sm font-semibold border-border/50 hover:bg-muted transition-colors"
              >
                <Link href="/inventory">Cancel</Link>
              </Button>
              <Button 
                type="submit" 
                disabled={loading || isbnLoading}
                className="w-full sm:w-auto rounded-lg bg-primary px-8 text-sm font-semibold text-primary-foreground transition-all hover:bg-primary/90"
              >
                {loading ? 'Saving...' : (
                  <div className="flex items-center gap-2">
                    <Save className="w-4 h-4" />
                    Save to Catalog
                  </div>
                )}
              </Button>
            </div>
          </form>
        </div>

        <div>
          <CoverUploader 
            coverPreviewUrl={coverPreviewUrl}
            coverUrl={formData.cover_url}
            onCoverSelected={setCoverFile}
          />
        </div>
      </div>
    </div>
  );
}
