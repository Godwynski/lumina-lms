'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FieldGroup } from '@/components/common/FieldGroup';
import { FittingInput } from '@/components/common/FittingInput';
import { CopyAcquisitionFields, CopyLifecycleSelect } from '@/components/catalog/CopyAcquisitionFields';
import { useReturnFocus } from '@/hooks/use-return-focus';
import { recordCopyDisposition, updateCopyAcquisition, updateCopyDetails } from '@/lib/actions/catalog';
import type { CopyAcquisition } from '@/lib/copy-acquisition';
import { libraryDate } from '@/lib/date-range';
import { copyAcquisitionSchema, copyDispositionSchema } from '@/lib/validations/copies';
import { copyDetailsSchema } from '@/lib/validations/catalog';
import {
  blockNonDecimalKeys,
  sanitizeDecimalInput,
} from '@/lib/input-sanitizers';
import { errorText } from '@/lib/action-error';
import type { Book, BookCopyWithReservation } from '@/lib/types';

const DISPOSITION_LABELS = { SOLD: 'Sold', DONATED_OUT: 'Donated out', LOST: 'Lost' } as const;
type Disposition = keyof typeof DISPOSITION_LABELS;

const DATE_FORMAT = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' });
const PRICE_FORMAT = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });

function dateReadout(value: string | null | undefined) {
  return value ? DATE_FORMAT.format(new Date(`${value}T00:00:00Z`)) : 'Not recorded';
}

function acquisitionFromCopy(copy: BookCopyWithReservation): CopyAcquisition {
  return {
    method: copy.lifecycle?.acquisition_method ?? null,
    acquiredOn: copy.lifecycle?.acquired_on ?? null,
    purchasePrice: copy.lifecycle?.purchase_price?.toString() ?? null,
  };
}

function dispositionOptions(copy: BookCopyWithReservation): Disposition[] {
  switch (copy.status) {
    case 'AVAILABLE':
    case 'MAINTENANCE':
      return ['SOLD', 'DONATED_OUT', 'LOST'];
    case 'BORROWED':
      return ['LOST'];
    case 'LOST':
      return copy.lifecycle?.last_lost_on ? [] : ['LOST'];
    default:
      return [];
  }
}

const PLACE_FIELDS = [
  { key: 'section', label: 'Section', titleKey: 'section' },
  { key: 'location', label: 'Shelf location', titleKey: 'location' },
  { key: 'call_number', label: 'Call number', titleKey: 'dewey_decimal' },
  { key: 'author_number', label: 'Author number', titleKey: 'author_number' },
] as const;

function placeFromCopy(copy: BookCopyWithReservation) {
  return {
    accession_number: copy.accession_number ?? '',
    section: copy.section ?? '', location: copy.location ?? '',
    call_number: copy.call_number ?? '', author_number: copy.author_number ?? '',
  };
}

interface CopyDetailsProps {
  copy: BookCopyWithReservation;
  title?: Pick<Book, 'section' | 'location' | 'dewey_decimal' | 'author_number'>;
  canManage: boolean;
  reportLost?: boolean;
  editAcquisition?: boolean;
  onAcquisitionClose: () => void;
  copyActions?: ReactNode;
  onSaved: (message: string) => Promise<void>;
}

export function CopyDetails({ copy, title, canManage, reportLost, editAcquisition, onAcquisitionClose, copyActions, onSaved }: CopyDetailsProps) {
  const [mode, setMode] = useState<'acquisition' | 'disposition' | 'place' | null>(reportLost ? 'disposition' : editAcquisition ? 'acquisition' : null);
  const [acquisition, setAcquisition] = useState(() => acquisitionFromCopy(copy));
  const [place, setPlace] = useState(() => placeFromCopy(copy));
  const [status, setStatus] = useState<Disposition | ''>(reportLost ? 'LOST' : '');
  const [date, setDate] = useState('');
  const [saleAmount, setSaleAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savedAcquisition = acquisitionFromCopy(copy);
  const acquisitionLabel = savedAcquisition.method === 'PURCHASED' ? 'Bought' : savedAcquisition.method === 'DONATED' ? 'Donated' : 'Not recorded';
  const hasAcquisitionDetails = savedAcquisition.method || savedAcquisition.acquiredOn || savedAcquisition.purchasePrice !== null;
  const lifecycle = copy.lifecycle;
  const isDisposed = copy.status === 'SOLD' || copy.status === 'DONATED_OUT';
  const options = canManage ? dispositionOptions(copy) : [];
  const editingPlace = canManage && mode === 'place';
  const ownPlace = PLACE_FIELDS.filter(({ key }) => copy[key]);
  const editingAcquisition = canManage && mode === 'acquisition';
  const recordingDisposition = options.length > 0 && mode === 'disposition';
  const copyIdentifier = copy.accession_number || copy.qr_string;
  const recordLabel = copy.status === 'BORROWED' ? 'Report lost' : copy.status === 'LOST' ? 'Add loss date' : 'Record sale, donation, or loss';
  const details = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // The accession form puts the focus in its first field itself.
  useEffect(() => {
    if (mode) heading.current?.focus();
  }, [mode]);
  useReturnFocus(mode !== null, details);

  function startRecording() {
    setStatus(options.length === 1 ? options[0] : '');
    setDate('');
    setSaleAmount('');
    setError(null);
    setMode('disposition');
  }

  function closeForm() {
    if (editingAcquisition) onAcquisitionClose();
    setError(null);
    setMode(null);
  }

  async function saveAcquisition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingAcquisition || busy) return;
    const validation = copyAcquisitionSchema.safeParse(acquisition);
    if (!validation.success) {
      setError(validation.error.issues[0].message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await updateCopyAcquisition({ id: copy.id, acquisition });
      if (!result.success) throw new Error(result.error);
      closeForm();
      await onSaved('Acquisition details saved.');
    } catch (err) {
      setError(errorText(err, 'Could not save acquisition details.'));
    } finally {
      setBusy(false);
    }
  }

  async function savePlace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingPlace || busy) return;
    const validation = copyDetailsSchema.safeParse({ id: copy.id, ...place });
    if (!validation.success) {
      setError(validation.error.issues[0].message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await updateCopyDetails(validation.data);
      if (!result.success) throw new Error(result.error);
      closeForm();
      await onSaved(validation.data.accession_number === copy.accession_number ? 'Copy details saved.' : 'Copy details saved. Print a new label; the QR code still works.');
    } catch (err) {
      setError(errorText(err, 'Could not save the copy details.'));
    } finally {
      setBusy(false);
    }
  }

  async function saveDisposition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recordingDisposition || busy) return;
    if (!status || !options.includes(status)) {
      setError('Choose the new status.');
      return;
    }
    if (!date) {
      setError('Enter the date of change.');
      return;
    }
    if (status === 'SOLD' && !saleAmount) {
      setError('Enter the sale amount.');
      return;
    }
    const change = { id: copy.id, status, occurredOn: date, ...(status === 'SOLD' ? { saleAmount } : {}) };
    const validation = copyDispositionSchema.safeParse(change);
    if (!validation.success) {
      setError(validation.error.issues[0].message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await recordCopyDisposition(change);
      if (!result.success) throw new Error(result.error);
      closeForm();
      await onSaved(`Copy status recorded as ${DISPOSITION_LABELS[status]}.${result.data?.queueWaiting ? ' A reservation is still waiting.' : ''}`);
    } catch (err) {
      setError(errorText(err, 'Could not record the copy status.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={details} tabIndex={-1} className="space-y-3 outline-none">
      {editingAcquisition ? (
        <form aria-label={`Acquisition for ${copyIdentifier}`} noValidate onSubmit={saveAcquisition} className="space-y-3">
          <h4 ref={heading} tabIndex={-1} className="break-words text-sm font-semibold outline-none">Acquisition for {copyIdentifier}</h4>
          <CopyAcquisitionFields value={acquisition} onChange={(value) => { setAcquisition(value); setError(null); }} disabled={busy} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" disabled={busy}>{busy ? 'Saving…' : 'Save acquisition'}</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={closeForm} disabled={busy}>Cancel</Button>
          </div>
        </form>
      ) : !recordingDisposition && hasAcquisitionDetails ? (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div><dt className="text-xs text-muted-foreground">Method</dt><dd>{acquisitionLabel}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Acquisition date</dt><dd>{dateReadout(savedAcquisition.acquiredOn)}</dd></div>
          {savedAcquisition.method === 'PURCHASED' && (
            <div><dt className="text-xs text-muted-foreground">Price per copy</dt><dd className="tabular-nums">{lifecycle?.purchase_price == null ? 'Not recorded' : PRICE_FORMAT.format(lifecycle.purchase_price)}</dd></div>
          )}
        </dl>
      ) : null}

      {editingPlace ? (
        <form aria-label={`Accession and shelf for ${copyIdentifier}`} noValidate onSubmit={savePlace} className="space-y-3">
          <h4 className="break-words text-sm font-semibold">Accession and shelf for {copyIdentifier}</h4>
          <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldGroup label="Accession number">
              <Input autoFocus maxLength={20} className="h-11 min-w-0" value={place.accession_number}
                onChange={(event) => { setPlace({ ...place, accession_number: event.target.value }); setError(null); }} />
            </FieldGroup>
            {PLACE_FIELDS.map(({ key, label, titleKey }) => (
              <FieldGroup key={key} label={label}>
                <FittingInput maxLength={key === 'section' || key === 'location' ? 80 : 40} className="h-11 min-w-0" value={place[key]} placeholder={title?.[titleKey] ? `Same as title: ${title[titleKey]}` : 'Same as title'} shortPlaceholder="Same as title"
                  onChange={(event) => { setPlace({ ...place, [key]: event.target.value }); setError(null); }} />
              </FieldGroup>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">Leave a field empty to use the title&apos;s value.</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" disabled={busy}>{busy ? 'Saving…' : 'Save copy details'}</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={closeForm} disabled={busy}>Cancel</Button>
          </div>
        </form>
      ) : ownPlace.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          {ownPlace.map(({ key, label }) => <div key={key}><dt className="text-xs text-muted-foreground">{label}</dt><dd>{copy[key]}</dd></div>)}
        </dl>
      )}

      {(isDisposed || lifecycle?.last_lost_on) && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          {isDisposed && <div><dt className="text-xs text-muted-foreground">{copy.status === 'SOLD' ? 'Sold on' : 'Donated out on'}</dt><dd>{dateReadout(lifecycle?.disposition_on)}</dd></div>}
          {copy.status === 'SOLD' && <div><dt className="text-xs text-muted-foreground">Sale amount</dt><dd className="tabular-nums">{lifecycle?.sale_amount == null ? 'Not recorded' : PRICE_FORMAT.format(lifecycle.sale_amount)}</dd></div>}
          {lifecycle?.last_lost_on && <div><dt className="text-xs text-muted-foreground">Last reported lost</dt><dd>{dateReadout(lifecycle.last_lost_on)}</dd></div>}
        </dl>
      )}

      {recordingDisposition && (
        <div>
          <form noValidate onSubmit={saveDisposition} className="space-y-3">
            <h4 ref={heading} tabIndex={-1} className="text-sm font-semibold outline-none">Record status change</h4>
            <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(max(9.5rem,30%),1fr))]">
              <FieldGroup label="New status">
                <CopyLifecycleSelect value={status} required onChange={(event) => {
                  const value = event.target.value as Disposition | '';
                  setStatus(value);
                  if (value !== 'SOLD') setSaleAmount('');
                  setError(null);
                }}>
                  {options.length > 1 && <option value="">Select status</option>}
                  {options.map((option) => <option key={option} value={option}>{DISPOSITION_LABELS[option]}</option>)}
                </CopyLifecycleSelect>
              </FieldGroup>
              <FieldGroup label="Date of change">
                <Input type="date" max={libraryDate()} required className="h-11 min-w-0" value={date} onChange={(event) => { setDate(event.target.value); setError(null); }} />
              </FieldGroup>
              {status === 'SOLD' && <FieldGroup label="Sale amount (₱)">
                  <Input type="number" inputMode="decimal" min={0} step="0.01" required className="h-11" value={saleAmount}
                    onKeyDown={blockNonDecimalKeys}
                    onChange={(event) => { setSaleAmount(sanitizeDecimalInput(event.target.value)); setError(null); }} />
              </FieldGroup>}
            </fieldset>
            {status && <p className="text-xs text-muted-foreground">{copy.status === 'LOST' ? 'This adds the date to the existing loss record.' : `This copy will be marked ${DISPOSITION_LABELS[status].toLowerCase()}.`}</p>}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="min-h-11" disabled={busy}>{busy ? 'Recording…' : 'Confirm change'}</Button>
              <Button type="button" variant="outline" className="min-h-11" onClick={closeForm} disabled={busy}>Cancel</Button>
            </div>
          </form>
        </div>
      )}

      {!editingAcquisition && !editingPlace && !recordingDisposition && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 [&_button]:min-h-11">
          {copyActions}
          {canManage && (
            <Button type="button" variant="outline" size="sm" onClick={() => { setPlace(placeFromCopy(copy)); setError(null); setMode('place'); }}>Edit accession and shelf</Button>
          )}
          {options.length > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={startRecording} disabled={busy}>{recordLabel}</Button>
          )}
        </div>
      )}
    </div>
  );
}
