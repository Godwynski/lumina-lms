'use client';

import * as React from 'react';
import Image from 'next/image';
import { UserCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { getBookAdminDetails } from '@/lib/actions/catalog';
import { staffCancelReservation } from '@/lib/actions/reservations';

export type ReservationQueueEntry = Awaited<ReturnType<typeof getBookAdminDetails>>['queue'][number];

export function formatRelativeTime(dateStr: string | null, mounted: boolean): string {
  if (!dateStr || !mounted) return '...';
  const diff = new Date(dateStr).getTime() - Date.now();
  if (diff <= 0) return 'Expired';
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  if (d > 0) return `${d}d ${h}h remaining`;
  if (h > 0) return `${h}h remaining`;
  return 'Less than 1h';
}

export interface ReservationQueuePanelProps {
  queue: ReservationQueueEntry[];
  mounted: boolean;
  className?: string;
  /** Shows a Cancel button on each reservation; called after one is cancelled. */
  onCancelled?: () => void | Promise<void>;
}

const MIN_REASON = 5;

export function ReservationQueuePanel({
  queue,
  mounted,
  className,
  onCancelled,
}: ReservationQueuePanelProps) {
  const [cancelling, setCancelling] = React.useState<ReservationQueueEntry | null>(null);
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const reasonId = React.useId();

  if (!queue || queue.length === 0) return null;

  const reserver = (entry: ReservationQueueEntry) => {
    const p = entry.profiles;
    const profile = Array.isArray(p) ? p[0] : p;
    return profile as {
      full_name: string | null;
      student_id: string | null;
      avatar_url: string | null;
    } | null;
  };

  return (
    <div className={cn("rounded-xl border border-border/40 bg-muted/5 flex flex-col h-full transition-all", className)}>
      <div className="px-3 py-2 border-b border-border/40 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Queue</span>
          <Badge variant="secondary" className="h-4 px-1.5 text-[11px] bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/10 border-none">
            {queue.length}
          </Badge>
        </div>
      </div>
      <div className="divide-y divide-border/20 overflow-y-auto custom-scrollbar flex-1 max-h-[160px]">
        {queue.map((entry) => {
          const r = reserver(entry);
          return (
            <div key={entry.id} className="px-3 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative h-6 w-6 shrink-0 overflow-hidden rounded-full border border-border/40">
                  {r?.avatar_url ? (
                    <Image src={r.avatar_url} alt="" fill className="object-cover" unoptimized />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-muted/40">
                      <UserCircle2 size={10} className="text-muted-foreground/40" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium truncate leading-tight text-foreground">{r?.full_name ?? 'Unknown'}</p>
                  <p className="text-[11px] text-muted-foreground">Position {entry.queue_position}</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className={cn(
                  "text-[11px] font-bold uppercase tracking-wider",
                  entry.status === 'READY' ? "text-emerald-500" : "text-muted-foreground"
                )}>
                  {entry.status === 'READY' ? 'Ready' : 'Waiting'}
                </span>
                {entry.hold_expires_at && entry.status === 'READY' && (
                  <p className="text-[11px] font-medium text-amber-500/80 mt-0.5">{formatRelativeTime(entry.hold_expires_at, mounted)}</p>
                )}
                {onCancelled && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mt-1 h-7 px-2 text-[11px] text-destructive hover:text-destructive"
                    aria-label={`Cancel reservation for ${r?.full_name ?? 'this student'}`}
                    onClick={() => { setCancelling(entry); setReason(''); setError(null); }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={!!cancelling} onOpenChange={(open) => { if (!open && !submitting) setCancelling(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel Reservation</DialogTitle>
            <DialogDescription>
              {cancelling && (reserver(cancelling)?.full_name ?? 'The student')} will be notified with your reason.
              {cancelling?.status === 'READY' ? ' The held copy goes to the next student in line, or back to the shelf.' : ''}
            </DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!cancelling || submitting) return;
              if (reason.trim().length < MIN_REASON) {
                setError(`Give a reason of at least ${MIN_REASON} characters.`);
                return;
              }
              setSubmitting(true);
              setError(null);
              const result = await staffCancelReservation({ reservationId: cancelling.id, reason: reason.trim() });
              setSubmitting(false);
              if (!result.success) {
                setError(result.validationErrors?.reason?.[0] ?? result.error ?? 'Could not cancel the reservation.');
                return;
              }
              toast.success('Reservation cancelled', { description: 'The student has been notified.' });
              setCancelling(null);
              await onCancelled?.();
            }}
          >
            <label htmlFor={reasonId} className="text-sm font-medium text-foreground">Reason for cancelling</label>
            <Textarea
              id={reasonId}
              value={reason}
              maxLength={300}
              rows={3}
              placeholder="e.g. The copy is being read inside the library."
              aria-invalid={error ? true : undefined}
              onChange={(e) => setReason(e.target.value)}
            />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" disabled={submitting} onClick={() => setCancelling(null)}>
                Keep Reservation
              </Button>
              <Button type="submit" variant="destructive" disabled={submitting}>
                {submitting ? 'Cancelling…' : 'Cancel Reservation'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
