"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { FineResolution } from "@/lib/actions/history";
import { BookConditionCheck } from "@/components/circulation/BookConditionCheck";
import { isBookConditionComplete, type BookConditionInput } from "@/lib/book-condition";

interface FineSettlementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  fineAmount: number;
  isSubmitting?: boolean;
  allowReturnOnly?: boolean;
  onReturnOnly?: (condition?: BookConditionInput) => void;
  onResolve: (resolution: FineResolution, remarks: string, condition?: BookConditionInput) => void;
  /** Set when this dialog also returns the book: the condition check must be filled in first (REQ008). */
  requireCondition?: boolean;
  /** At return: the condition recorded when the copy was borrowed. */
  borrowCondition?: string | null;
  /** Only librarians and super admins may condone (waive) a fine. */
  allowCondone?: boolean;
}

export function FineSettlementDialog({
  open,
  onOpenChange,
  title,
  description,
  fineAmount,
  isSubmitting = false,
  allowReturnOnly = false,
  onReturnOnly,
  onResolve,
  allowCondone = true,
  requireCondition = false,
  borrowCondition,
}: FineSettlementDialogProps) {
  const [remarks, setRemarks] = useState("");
  const [remarkError, setRemarkError] = useState<string | null>(null);
  const [condition, setCondition] = useState<BookConditionInput | null>(null);

  useEffect(() => {
    if (!open) {
      setRemarks("");
      setRemarkError(null);
      setCondition(null);
    }
  }, [open]);

  const conditionReady = !requireCondition || isBookConditionComplete(condition);
  const conditionArg = requireCondition && condition ? condition : undefined;

  const handlePaid = () => {
    setRemarkError(null);
    onResolve("PAID", remarks.trim(), conditionArg);
  };

  const handleCondoned = () => {
    const trimmed = remarks.trim();
    if (trimmed.length < 5) {
      setRemarkError("Remarks of at least 5 characters are required when condoning a fine.");
      return;
    }
    setRemarkError(null);
    onResolve("CONDONED", trimmed, conditionArg);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-2xl rounded-2xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {requireCondition && (
          <BookConditionCheck
            stage="return"
            value={condition}
            onChange={setCondition}
            borrowCondition={borrowCondition ?? null}
            disabled={isSubmitting}
          />
        )}

        <Field className="space-y-1.5 py-1">
          <div className="flex items-center justify-between">
            <Label>Remarks</Label>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {remarks.length}/500
            </span>
          </div>
          <Textarea
            value={remarks}
            onChange={(e) => {
              setRemarks(e.target.value);
              if (remarkError) setRemarkError(null);
            }}
            maxLength={500}
            rows={3}
            className="max-sm:min-h-28"
            disabled={isSubmitting}
            aria-invalid={Boolean(remarkError)}
            placeholder={allowCondone ? "Optional for Paid; required (at least 5 characters) for Condoned" : "Optional remarks"}
          />
          {remarkError && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {remarkError}
            </p>
          )}
        </Field>

        <DialogFooter className="flex-col-reverse gap-2 border-t border-border/60 pt-4 sm:flex-col-reverse md:flex-row md:flex-wrap md:items-center md:justify-between">
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            {allowReturnOnly && onReturnOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting || !conditionReady}
                onClick={() => onReturnOnly(conditionArg)}
              >
                Return Only (Pay Later)
              </Button>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            {allowCondone && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSubmitting || !conditionReady}
                onClick={handleCondoned}
              >
                Mark as Condoned
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={isSubmitting || !conditionReady}
              onClick={handlePaid}
            >
              Mark as Paid (₱{Number(fineAmount).toFixed(2)})
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
