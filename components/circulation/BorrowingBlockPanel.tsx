'use client';

import { useId, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const OVERRIDE_MIN = 10;
const OVERRIDE_MAX = 300;

/** Shown when late books or fines stop a borrow. Managers can write a reason and go on. */
export function BorrowingBlockPanel({ canOverride, onOverride, onReset }: {
  canOverride: boolean;
  onOverride: (reason: string) => void;
  onReset: () => void;
}) {
  const fieldId = useId();
  const [isWriting, setIsWriting] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reason = draft.trim();

  const submit = () => {
    if (reason.length < OVERRIDE_MIN || reason.length > OVERRIDE_MAX) {
      setError(`Override reason must be between ${OVERRIDE_MIN} and ${OVERRIDE_MAX} characters.`);
    } else {
      onOverride(reason);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-border/20 bg-muted/10 p-5">
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">
          Borrowing cannot proceed while this patron has overdue books or unpaid fines.
        </p>
        {!canOverride && (
          <p className="text-xs text-muted-foreground">Only a Librarian or Super Admin can override a borrowing block.</p>
        )}
      </div>

      {isWriting && (
        <div className="space-y-1.5">
          <Label htmlFor={fieldId} className="text-sm font-medium">Override reason</Label>
          <Textarea
            id={fieldId}
            autoFocus
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(null);
            }}
            placeholder={`Enter reason for overriding this borrowing block (${OVERRIDE_MIN}–${OVERRIDE_MAX} characters)`}
            maxLength={OVERRIDE_MAX}
            aria-invalid={Boolean(error)}
            aria-describedby={`${fieldId}-help`}
            className="min-h-24 max-sm:min-h-32"
          />
          <div id={`${fieldId}-help`} className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Minimum {OVERRIDE_MIN} characters required.</span>
            <span className="tabular-nums">{reason.length}/{OVERRIDE_MAX}</span>
          </div>
          {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 max-sm:[&>*]:flex-auto max-sm:[&>*]:px-3">
        {/* Stopping is the usual way out, so it is the strong button until an override is being written. */}
        <Button type="button" variant={isWriting ? 'outline' : 'default'} onClick={onReset} className="rounded-lg px-5">Start over</Button>
        {isWriting ? (
          <Button type="button" onClick={submit} className="rounded-lg px-6">Continue</Button>
        ) : canOverride && (
          <Button type="button" variant="outline" onClick={() => setIsWriting(true)} className="gap-2 rounded-lg px-6">
            <ShieldAlert className="h-3.5 w-3.5" />
            Override
          </Button>
        )}
      </div>
    </div>
  );
}
