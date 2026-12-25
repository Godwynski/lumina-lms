'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Bookmark, CheckCircle2, Clock, Gift, Loader2, Ticket } from 'lucide-react';
import { toast } from 'sonner';
import { Button, type ButtonProps } from '@/components/ui/button';
import { sendJson } from '@/lib/send-json';
import { errorText } from '@/lib/action-error';
import { cn, formatDisplayDate } from '@/lib/utils';

const pickupDate = (until: string) => formatDisplayDate(until, { month: 'short', day: 'numeric' });

export interface ReservationInfo {
  status: string;
  queuePosition?: number | null;
  holdExpiresAt?: string | null;
}

interface ReserveTitleButtonProps extends Pick<ButtonProps, 'variant' | 'size' | 'className'> {
  bookId: string;
  isAvailable: boolean;
  /** The reader's own hold on this title, if any. */
  reservation?: ReservationInfo;
  onReserveSuccess?: (reservation: ReservationInfo) => void;
}

export function ReserveTitleButton({ bookId, isAvailable, reservation, onReserveSuccess, variant = 'default', size, className }: ReserveTitleButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  if (reservation?.status === 'READY') {
    const until = reservation.holdExpiresAt;
    return (
      <span role="status" className={cn('status-success inline-flex min-h-8 max-w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1 text-center text-xs font-semibold leading-tight', className)}>
        <Clock className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{until ? `Ready (until ${pickupDate(until)})` : 'Ready for Pickup'}</span>
      </span>
    );
  }

  const reserve = () => startTransition(async () => {
    try {
      const placed = await sendJson<{ status: string; queue_position?: number; hold_expires_at?: string }>(
        '/api/circulation/reservations', 'POST', { bookId }, 'Failed to place reservation',
      );
      toast.success(placed.status === 'READY'
        ? `Reserved! Your copy is ready for pickup.${placed.hold_expires_at ? ` Pick it up by ${pickupDate(placed.hold_expires_at)}.` : ''}`
        : `Reserved! You are at position ${placed.queue_position ?? 1} in the queue.`);
      onReserveSuccess?.({ status: placed.status, queuePosition: placed.queue_position, holdExpiresAt: placed.hold_expires_at });
      // The copy counts on the page changed too. The button stays busy until they are in.
      startTransition(() => router.refresh());
    } catch (error) {
      toast.error(errorText(error, 'Failed to place reservation'));
    }
  });

  const [Icon, label] = isPending
    ? [Loader2, isAvailable ? 'Reserving...' : 'Joining...']
    : reservation
      ? isAvailable ? [CheckCircle2, 'Reserved'] : [Ticket, `Your Queue #${reservation.queuePosition || 1}`]
      : isAvailable ? [Gift, 'Reserve for Pickup'] : [Bookmark, 'Join Waitlist'];

  return (
    <Button
      onClick={(event) => { event.preventDefault(); event.stopPropagation(); reserve(); }}
      disabled={isPending || Boolean(reservation)}
      variant={reservation ? 'outline' : isAvailable ? 'default' : variant}
      size={size}
      className={cn('gap-2 rounded-xl font-bold', isAvailable && 'shadow-sm transition-all hover:scale-[1.02]', className)}
    >
      <Icon className={cn('size-4', isPending && 'animate-spin')} aria-hidden="true" />
      {label}
    </Button>
  );
}
