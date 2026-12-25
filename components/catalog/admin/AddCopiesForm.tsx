'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { FieldGroup } from '@/components/common/FieldGroup';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addBookCopies } from '@/lib/actions/catalog';
import { hasCopyAcquisition } from '@/lib/copy-acquisition';
import { count as countOf } from '@/lib/format-count';
import { blockNonIntegerKeys, sanitizeAccessionInput, sanitizeIntegerInput } from '@/lib/input-sanitizers';
import { copyAcquisitionSchema } from '@/lib/validations/copies';
import { errorText } from '@/lib/action-error';
import { EMPTY_ACQUISITION, OptionalCopyAcquisition } from '../CopyAcquisitionFields';

export function AddCopiesForm({ bookId, onAdded, onClose }: { bookId: string; onAdded: () => Promise<void>; onClose: () => void }) {
  const router = useRouter();
  const [count, setCount] = useState('1');
  const [firstAccession, setFirstAccession] = useState('');
  const [acquisition, setAcquisition] = useState(EMPTY_ACQUISITION);
  const [error, setError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => form.current?.focus(), []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isAdding) return;
    const copiesCount = Number(count);
    if (!Number.isInteger(copiesCount) || copiesCount < 1 || copiesCount > 50) {
      setError('Enter a whole number from 1 to 50.');
      return;
    }
    const validation = copyAcquisitionSchema.safeParse(acquisition);
    if (!validation.success) {
      setError(validation.error.issues[0].message);
      return;
    }
    setIsAdding(true);
    setError(null);
    try {
      const result = await addBookCopies({
        bookId,
        copiesCount,
        ...(firstAccession.trim() && { firstAccession: firstAccession.trim() }),
        ...(hasCopyAcquisition(acquisition) && { acquisition }),
      });
      if (!result.success) throw new Error(result.error);
      await onAdded();
      router.refresh();
      toast.success(`Successfully added ${countOf(copiesCount, 'copy', 'copies')}`);
      onClose();
    } catch (err) {
      setError(errorText(err, 'Failed to add copies'));
      setIsAdding(false);
    }
  };

  return (
    <form
      ref={form}
      tabIndex={-1}
      aria-label="Add copies"
      noValidate
      onSubmit={submit}
      onChange={() => setError(null)}
      className="space-y-3 rounded-xl border border-border bg-card p-4 outline-none"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FieldGroup label="Number of copies to add">
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={50}
            value={count}
            aria-label="Number of copies to add"
            disabled={isAdding}
            onKeyDown={blockNonIntegerKeys}
            onChange={(event) => setCount(sanitizeIntegerInput(event.target.value, 2))}
            className="h-9 w-24"
          />
        </FieldGroup>
        <FieldGroup label="First accession number (optional)" className="min-w-[min(12rem,100%)] flex-1 sm:max-w-64">
          <Input
            value={firstAccession}
            maxLength={20}
            placeholder="Automatic"
            disabled={isAdding}
            aria-label="First accession number"
            onChange={(event) => setFirstAccession(sanitizeAccessionInput(event.target.value))}
            className="h-9"
          />
        </FieldGroup>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={isAdding}>Cancel</Button>
          <Button type="submit" size="sm" disabled={isAdding}>{isAdding ? 'Adding…' : Number(count) > 0 ? `Add ${countOf(Number(count), 'copy', 'copies')}` : 'Add copies'}</Button>
        </div>
      </div>
      <OptionalCopyAcquisition value={acquisition} onChange={(value) => { setAcquisition(value); setError(null); }} disabled={isAdding} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}
