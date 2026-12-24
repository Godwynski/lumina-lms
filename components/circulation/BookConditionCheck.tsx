'use client';

import { useId } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  BOOK_CONDITIONS,
  MAX_CONDITION_REMARKS,
  type BookConditionInput,
  type BookConditionValue,
} from '@/lib/book-condition';

interface BookConditionCheckProps {
  stage: 'borrow' | 'return';
  value: BookConditionInput | null;
  onChange: (value: BookConditionInput) => void;
  /** At return: the condition recorded when the copy was borrowed, or null for older borrows. */
  borrowCondition?: string | null;
  disabled?: boolean;
}

/** Book-condition check on Review Borrow and Review Return. Filled in before the librarian confirms. */
export function BookConditionCheck({ stage, value, onChange, borrowCondition, disabled }: BookConditionCheckProps) {
  const id = useId();
  const remarksId = `${id}-remarks`;
  const condition = value?.condition ?? null;
  const remarks = value?.remarks ?? '';
  const remarksRequired = condition === 'OTHER';

  const pick = (next: BookConditionValue) => onChange({ condition: next, remarks: value?.remarks ?? '' });

  return (
    <fieldset className="rounded-2xl border border-border/40 bg-muted/10 p-5 flex flex-col gap-4" disabled={disabled}>
      <legend className="sr-only">Book condition</legend>
      <div className="flex items-center gap-2">
        <ClipboardCheck className="h-4 w-4 text-primary" aria-hidden="true" />
        <p className="text-sm font-bold text-foreground" aria-hidden="true">Book condition</p>
      </div>
      <p className="text-xs text-muted-foreground">
        {stage === 'borrow'
          ? 'Check the book before handing it to the borrower.'
          : 'Check the book as it comes back. Compare it with its condition when it was borrowed.'}
      </p>

      {stage === 'return' && (
        <p className="rounded-xl border border-border/30 bg-background px-3 py-2 text-xs" data-testid="borrow-condition">
          <span className="font-medium text-muted-foreground">Condition when borrowed: </span>
          <span className="font-semibold text-foreground">{borrowCondition ?? 'Not recorded'}</span>
        </p>
      )}

      <div role="radiogroup" aria-label="Book condition" aria-required="true" className="grid gap-2 sm:grid-cols-2">
        {BOOK_CONDITIONS.map((option) => {
          const checked = condition === option.value;
          return (
            <label
              key={option.value}
              className={cn(
                'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors',
                checked ? 'border-primary bg-primary/5 font-semibold text-foreground' : 'border-border/40 bg-background text-foreground hover:border-primary/40',
              )}
            >
              <input
                type="radio"
                name={`${id}-condition`}
                value={option.value}
                checked={checked}
                onChange={() => pick(option.value)}
                className="h-4 w-4 accent-primary"
              />
              {option.label}
            </label>
          );
        })}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={remarksId} className="text-xs font-medium text-foreground">
          Remarks {remarksRequired ? <span className="text-destructive">(required for Other)</span> : <span className="text-muted-foreground">(optional)</span>}
        </label>
        <Textarea
          id={remarksId}
          value={remarks}
          maxLength={MAX_CONDITION_REMARKS}
          rows={2}
          className="max-sm:min-h-28"
          placeholder={remarksRequired ? 'Describe the condition, e.g. water stain on the cover' : 'e.g. pages 12–14 missing'}
          aria-required={remarksRequired}
          onChange={(e) => onChange({ condition: condition!, remarks: e.target.value })}
          disabled={disabled || !condition}
        />
      </div>
    </fieldset>
  );
}
