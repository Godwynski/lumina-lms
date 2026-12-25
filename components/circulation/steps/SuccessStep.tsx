'use client';

import { CheckCircle2, RefreshCcw, Bookmark } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface SuccessStepProps {
  title: string;
  message: string;
  /** What staff still tell the person at the desk, such as the due date. */
  details?: { label: string; value: string }[];
  nextLabel: string;
  onReset: () => void;
  reservationReady?: boolean;
  reservedFor?: string;
}

export function SuccessStep({ title, message, details = [], nextLabel, onReset, reservationReady, reservedFor }: SuccessStepProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-6 py-10 sm:py-12">
      <div className="flex h-20 w-20 items-center justify-center rounded-full border border-emerald-500/20 bg-emerald-500/10">
        <CheckCircle2 className="h-10 w-10 text-emerald-500" aria-hidden="true" />
      </div>

      <div className="max-w-md space-y-2 text-center">
        <h2 className="text-xl font-black uppercase tracking-tight text-foreground">{title}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{message}</p>
      </div>

      {details.length > 0 && (
        <dl className="w-full max-w-sm divide-y divide-border rounded-xl border border-border px-4">
          {details.map(({ label, value }) => (
            <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-sm font-semibold text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {reservationReady && (
        <div className="flex w-full max-w-sm items-center gap-4 rounded-2xl border border-primary/20 bg-primary/5 p-4">
          <div className="rounded-xl border border-primary/20 bg-primary/10 p-2.5 text-primary">
            <Bookmark className="h-5 w-5 fill-primary/20" aria-hidden="true" />
          </div>
          <div className="min-w-0 text-left text-primary">
            <p className="text-sm font-bold">Place on Hold Shelf</p>
            <p className="break-words text-sm">Reserved for {reservedFor || 'another patron'}</p>
          </div>
        </div>
      )}

      <Button onClick={onReset} className="h-11 rounded-xl px-8 text-sm font-bold">
        <RefreshCcw className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
        {nextLabel}
      </Button>
    </div>
  );
}
