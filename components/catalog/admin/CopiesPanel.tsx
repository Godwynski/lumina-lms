'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle, Banknote, CheckCircle2, ChevronDown, Clock, Gift, History, Plus, SearchX, UserCircle2, Wrench, type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { FieldGroup } from '@/components/common/FieldGroup';
import { PatronId } from '@/components/common/PatronId';
import { QRPrinterModal } from '@/components/qr-printer-modal';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { CompactPagination } from '@/components/ui/compact-pagination';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useReturnFocus } from '@/hooks/use-return-focus';
import { updateBookCopyStatus } from '@/lib/actions/catalog';
import type { Book, BookCopyWithReservation } from '@/lib/types';
import { cn } from '@/lib/utils';
import { AddCopiesForm } from './AddCopiesForm';
import { CopyDetails } from './CopyDetails';
import { errorText } from '@/lib/action-error';
import { HoldTimeLeft } from './ReservationQueuePanel';

const STATUSES: Record<string, { label: string; Icon: LucideIcon; icon: string; box: string }> = {
  AVAILABLE: { label: 'Available', Icon: CheckCircle2, icon: 'text-emerald-500', box: 'bg-emerald-500/5 border-emerald-500/10' },
  BORROWED: { label: 'Borrowed', Icon: History, icon: 'text-blue-500', box: 'bg-blue-500/5 border-blue-500/10' },
  MAINTENANCE: { label: 'Maintenance', Icon: Wrench, icon: 'text-amber-500', box: 'bg-amber-500/5 border-amber-500/10' },
  LOST: { label: 'Lost', Icon: SearchX, icon: 'text-rose-500', box: 'bg-rose-500/5 border-rose-500/10' },
  RESERVED: { label: 'Reserved', Icon: Clock, icon: 'text-indigo-500', box: 'bg-indigo-500/5 border-indigo-500/10' },
  SOLD: { label: 'Sold', Icon: Banknote, icon: 'text-muted-foreground', box: 'bg-muted/40 border-border/60' },
  DONATED_OUT: { label: 'Donated out', Icon: Gift, icon: 'text-muted-foreground', box: 'bg-muted/40 border-border/60' },
};
const EDITABLE_STATUSES = ['AVAILABLE', 'MAINTENANCE', 'LOST'] as const;
type EditableStatus = (typeof EDITABLE_STATUSES)[number];
const isEditable = (status: string): status is EditableStatus => (EDITABLE_STATUSES as readonly string[]).includes(status);

const ACQUISITION_LABELS: Record<string, string> = { DONATED: 'Donated', PURCHASED: 'Bought' };
const PAGE_SIZE = 3;

type CopyView = 'details' | 'acquisition' | 'lost';
type Expanded = { id: string; view: CopyView; request: number };

const nameOf = (copy: BookCopyWithReservation) => copy.accession_number || copy.qr_string;

interface CopiesPanelProps {
  book: Book;
  /** Missing while they load. */
  copies?: BookCopyWithReservation[];
  canManage: boolean;
  onChanged: () => Promise<void>;
}

export function CopiesPanel({ book, copies, canManage, onChanged }: CopiesPanelProps) {
  const router = useRouter();
  const [isAdding, setIsAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  useReturnFocus(isAdding, addButton);
  const [filter, setFilter] = useState('ALL');
  const [chosenPage, setChosenPage] = useState(1);
  const [expanded, setExpanded] = useState<Expanded | null>(null);
  const [notice, setNotice] = useState<{ id: string; message: string } | null>(null);

  const matching = (copies ?? []).filter((copy) => filter === 'ALL' || copy.status === filter);
  const page = Math.min(chosenPage, Math.max(1, Math.ceil(matching.length / PAGE_SIZE)));
  const shown = matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const printable = (copies ?? []).filter((copy) => copy.status !== 'SOLD' && copy.status !== 'DONATED_OUT');
  // Shown inside the copy it is about while that copy is open, else above the list.
  const isNoticeInRow = notice !== null && expanded?.id === notice.id && shown.some((copy) => copy.id === notice.id);

  const open = (id: string, view: CopyView) => {
    setNotice(null);
    setExpanded((previous) => ({ id, view, request: (previous?.request ?? 0) + 1 }));
  };

  const changeStatus = async (id: string, status: EditableStatus) => {
    // A lost copy needs its date and reason first.
    if (status === 'LOST') return open(id, 'lost');
    try {
      const result = await updateBookCopyStatus({ id, status });
      if (!result.success) throw new Error(result.error);
      await onChanged();
      toast.success('Status updated');
    } catch (err) {
      // The server explains refusals (e.g. "This copy is borrowed. Use Return first.").
      toast.error(errorText(err, 'Status update failed'));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border/20 pb-3">
        <h3 className="text-base font-semibold">
          Physical copies <span className="ml-1 text-sm font-normal tabular-nums text-muted-foreground">({copies?.length ?? 0})</span>
        </h3>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {printable.length > 1 && (
            <QRPrinterModal
              bookTitle={book.title}
              triggerLabel="Print all QR"
              labels={printable.map((copy) => ({ qrString: copy.qr_string, accessionNumber: copy.accession_number }))}
            />
          )}
          {canManage && !isAdding && (
            <Button ref={addButton} size="sm" onClick={() => setIsAdding(true)} className="min-h-11 px-3 text-sm">
              <Plus className="h-3.5 w-3.5" /> Add Copies
            </Button>
          )}
          <Select value={filter} onValueChange={(status) => { setFilter(status); setChosenPage(1); }}>
            <SelectTrigger aria-label="Filter copies by status" className="h-11 w-auto min-w-32 rounded-lg max-sm:flex-1 border-border bg-card text-sm shadow-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-border/40 shadow-xl">
              <SelectItem value="ALL" className="text-xs font-medium">All Statuses</SelectItem>
              {Object.entries(STATUSES).map(([status, { label }]) => (
                <SelectItem key={status} value={status} className="text-xs font-medium">{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {canManage && isAdding && <AddCopiesForm bookId={book.id} onAdded={onChanged} onClose={() => setIsAdding(false)} />}
      {notice && !isNoticeInRow && <p role="status" className="text-sm text-foreground">{notice.message}</p>}

      <div className="min-h-[160px] space-y-2" aria-busy={!copies || undefined}>
        {!copies ? (
          [1, 2, 3].map((row) => <div key={row} className="h-16 animate-pulse rounded-xl border border-border/40 bg-muted/40" />)
        ) : !shown.length ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/20 bg-muted/5 py-16">
            <SearchX size={24} className="mb-3 text-muted-foreground/20" />
            <p className="text-[0.6875rem] font-medium uppercase tracking-widest text-muted-foreground">No matching copies</p>
          </div>
        ) : shown.map((copy) => (
          <CopyRow
            key={copy.id}
            book={book}
            copy={copy}
            canManage={canManage}
            expanded={expanded?.id === copy.id ? expanded : null}
            notice={notice?.id === copy.id ? notice.message : null}
            onOpen={(view) => open(copy.id, view)}
            onClose={() => setExpanded(null)}
            onAcquisitionClose={() => setExpanded((current) => current && { ...current, view: 'details' })}
            onStatusChange={(status) => changeStatus(copy.id, status)}
            onSaved={async (message) => {
              setNotice({ id: copy.id, message });
              await onChanged();
              router.refresh();
            }}
          />
        ))}
      </div>

      {matching.length > PAGE_SIZE && (
        <div className="border-t border-border/10 pt-2">
          <CompactPagination page={page} totalItems={matching.length} pageSize={PAGE_SIZE} onPageChange={setChosenPage} variant="ghost" itemLabel="copies" />
        </div>
      )}
    </div>
  );
}

function CopyRow({ book, copy, canManage, expanded, notice, onOpen, onClose, onAcquisitionClose, onStatusChange, onSaved }: {
  book: Book;
  copy: BookCopyWithReservation;
  canManage: boolean;
  expanded: Expanded | null;
  notice: string | null;
  onOpen: (view: CopyView) => void;
  onClose: () => void;
  onAcquisitionClose: () => void;
  onStatusChange: (status: EditableStatus) => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const name = nameOf(copy);
  const detailId = `copy-details-${copy.id}`;
  const status = STATUSES[copy.status] ?? { label: copy.status, Icon: AlertCircle, icon: 'text-muted-foreground', box: 'bg-muted border-border' };
  // The server sends the acquisition only to people who may read it.
  const canReadDetails = canManage || copy.lifecycle !== undefined;
  const open = canReadDetails ? expanded : null;
  const isEditingAcquisition = open?.view === 'acquisition';
  const reserver = copy.reservation?.profiles as { full_name?: string | null; avatar_url?: string | null } | null | undefined;
  const printQr = <QRPrinterModal qrString={copy.qr_string} accessionNumber={copy.accession_number} bookTitle={book.title} />;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-3">
          <div className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg border', status.box)}>
            <status.Icon size={16} aria-hidden="true" className={status.icon} />
          </div>
          <div className="min-w-0">
            <p className="break-words text-sm font-semibold">{name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              {copy.accession_number && <span className="min-w-0 break-words font-mono"><PatronId id={copy.qr_string} /></span>}
              <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground">{status.label}</span>
              {canReadDetails && <span>{ACQUISITION_LABELS[copy.lifecycle?.acquisition_method ?? ''] ?? 'Acquisition not recorded'}</span>}
            </div>
          </div>
        </div>

        <div className="flex max-w-full flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-auto">
          {canManage && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              aria-label={`Edit acquisition for ${name}`}
              aria-expanded={isEditingAcquisition}
              aria-controls={detailId}
              onClick={() => { if (!isEditingAcquisition) onOpen('acquisition'); }}
            >
              Edit acquisition
            </Button>
          )}
          {canReadDetails ? (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              aria-label={`Copy actions for ${name}`}
              aria-expanded={open !== null}
              aria-controls={detailId}
              onClick={() => (open ? onClose() : onOpen('details'))}
            >
              Copy actions
              <ChevronDown aria-hidden="true" className={cn('size-4', open && 'rotate-180')} />
            </Button>
          ) : printQr}
        </div>
      </div>

      {copy.status === 'RESERVED' && reserver && (
        <div className="mt-1 flex items-center gap-2.5 rounded-md border border-indigo-500/10 bg-indigo-500/5 p-2">
          <Avatar size="sm">
            <AvatarImage src={reserver.avatar_url ?? undefined} alt="" className="object-cover" />
            <AvatarFallback><UserCircle2 size={12} /></AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 text-[0.6875rem]">
            <p className="truncate font-semibold uppercase tracking-tight text-indigo-600">
              Reserved by {reserver.full_name ?? 'Unknown User'}
            </p>
            {copy.reservation?.hold_expires_at && (
              <p className="font-medium text-amber-700">Expires <HoldTimeLeft until={copy.reservation.hold_expires_at} /></p>
            )}
          </div>
        </div>
      )}

      <div id={detailId} hidden={!open} className="mt-1 space-y-3 border-t border-border px-1 pt-3 sm:px-2">
        {open && (
          <>
            <CopyDetails
              key={open.request}
              copy={copy}
              title={book}
              canManage={canManage}
              reportLost={open.view === 'lost'}
              editAcquisition={isEditingAcquisition}
              onAcquisitionClose={onAcquisitionClose}
              onSaved={onSaved}
              copyActions={(
                <>
                  {canManage && isEditable(copy.status) && (
                    <Select value={copy.status} onValueChange={(next) => { if (isEditable(next)) onStatusChange(next); }}>
                      <FieldGroup label="Copy status" className="flex flex-wrap items-center gap-2 space-y-0">
                        <SelectTrigger aria-label={`Copy status for ${name}`} className="min-h-11 rounded-lg border-border bg-card px-3 text-sm shadow-none">
                          <SelectValue />
                        </SelectTrigger>
                      </FieldGroup>
                      <SelectContent className="border-border/40 shadow-xl">
                        {EDITABLE_STATUSES.map((key) => (
                          <SelectItem key={key} value={key} className="text-xs font-semibold">{STATUSES[key].label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {printQr}
                </>
              )}
            />
            {notice && <p role="status" className="mt-3 text-sm text-foreground">{notice}</p>}
          </>
        )}
      </div>
    </div>
  );
}
