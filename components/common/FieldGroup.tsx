'use client';

import { useId, type ReactNode } from 'react';
import { InfoHint } from '@/components/common/Hint';
import { FieldControlIdContext } from '@/components/ui/field-context';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/** A label with the control it names, and optionally a "?" explanation, a character count and what to correct. */
export function FieldGroup({ label, children, className, htmlFor, hint, count, error }: {
  label: string;
  children: ReactNode;
  className?: string;
  /** Id of the control. Generated when omitted; shared controls pick it up automatically. */
  htmlFor?: string;
  hint?: string;
  count?: { used: number; max: number };
  /** What is wrong with the value, shown right under the control. */
  error?: string | null;
}) {
  const generatedId = useId();
  const controlId = htmlFor ?? generatedId;
  const labelText = <Label htmlFor={controlId} className="text-xs font-medium text-muted-foreground">{label}</Label>;

  return (
    <div className={cn("space-y-2", className)}>
      {hint || count ? (
        <div className="flex min-h-6 items-center gap-1">
          {labelText}
          {hint && <InfoHint label={`${label} info`}>{hint}</InfoHint>}
          {count && (
            <span className={cn("ml-auto text-xs tabular-nums", count.used > count.max ? "font-semibold text-destructive" : "text-muted-foreground")}>
              {count.used}/{count.max}
            </span>
          )}
        </div>
      ) : labelText}
      <FieldControlIdContext.Provider value={controlId}>{children}</FieldControlIdContext.Provider>
      {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
