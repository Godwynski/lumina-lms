"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ChevronDown, CircleCheck, Keyboard, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { AttendanceDesk, AttendanceMode } from "./use-attendance-desk";
import toolbarStyles from "./AttendanceToolbar.module.css";

const SUCCESS_MS = 4000;

/** The typed ID form, its result, and the "already checked in" warning. */
export function ManualEntry({ desk: { mode, setMode, isProcessing, isBlocked, warning, record }, isOpen, onOpenChange }: {
  desk: AttendanceDesk;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [cardNumber, setCardNumber] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const focusInputAfterMenu = useRef(false);

  useEffect(() => {
    if (isOpen) input.current?.focus();
  }, [isOpen]);

  // Success messages fade on their own; errors stay until edited or dismissed.
  useEffect(() => {
    if (!feedback?.ok) return;
    const timer = setTimeout(() => setFeedback(null), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [feedback]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    const outcome = await record(cardNumber, true);
    // The warning below already says who is still checked in.
    if (!outcome || outcome.entry?.status === "ALREADY_IN") return;
    const { ok, message, entry } = outcome;
    setFeedback({ ok, message: entry?.outcome === "UPDATED" ? `Check-in updated · ${message}` : message });
    if (ok) setCardNumber("");
    // Back to the ID, to correct it or type the next one, unless they already moved on to something else.
    if (document.activeElement === document.body) input.current?.focus();
  };

  const FeedbackIcon = feedback?.ok ? CircleCheck : AlertTriangle;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-controls="attendance-manual-entry"
        aria-expanded={isOpen}
        onClick={() => onOpenChange(!isOpen)}
        className={cn("app-toolbar-control", toolbarStyles.manualToggle, isOpen && "bg-accent text-accent-foreground")}
      >
        <Keyboard aria-hidden="true" />
        Enter ID
      </Button>

      <form
        id="attendance-manual-entry"
        aria-label="Log attendance"
        onSubmit={submit}
        className={cn("w-full min-w-0 flex-col gap-2", toolbarStyles.manualForm, isOpen ? "flex" : "hidden")}
      >
        <div className="relative min-w-0 flex-1">
          <label htmlFor="attendance-card-id" className="sr-only">Card or patron ID</label>
          <Input
            ref={input}
            id="attendance-card-id"
            maxLength={64}
            value={cardNumber}
            onChange={(event) => {
              setCardNumber(event.target.value);
              setFeedback(null);
            }}
            placeholder="Card or patron ID"
            className="app-toolbar-control"
            readOnly={isProcessing}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>
        <div className="flex shrink-0">
          <Button
            type="submit"
            disabled={isProcessing || !cardNumber.trim() || isBlocked(cardNumber)}
            className="h-11 min-w-24 flex-1 rounded-r-none px-3 shadow-none focus-visible:z-10"
          >
            {isProcessing ? "Recording…" : mode === "in" ? "Check in" : "Check out"}
          </Button>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                aria-label="Change attendance action"
                disabled={isProcessing}
                className="h-11 min-w-11 rounded-l-none border-l border-primary-foreground/25 px-3 shadow-none focus-visible:z-10"
              >
                <span className={toolbarStyles.compactLabel}>Change</span>
                <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={(event) => {
              if (!focusInputAfterMenu.current) return;
              focusInputAfterMenu.current = false;
              event.preventDefault();
              input.current?.focus();
            }}>
              <DropdownMenuRadioGroup value={mode} onValueChange={(value) => {
                focusInputAfterMenu.current = true;
                setMode(value as AttendanceMode);
                setFeedback(null);
              }}>
                <DropdownMenuRadioItem value="in">Check in</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="out">Check out</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </form>

      {feedback && (
        <p
          role={feedback.ok ? 'status' : 'alert'}
          className={cn(
            "col-span-full flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-sm",
            feedback.ok ? "status-success" : "border-destructive/25 bg-destructive/5 text-destructive",
          )}
        >
          <FeedbackIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">{feedback.message}</span>
          {!feedback.ok && (
            <button
              type="button"
              aria-label="Dismiss message"
              className="-my-1 -mr-1 inline-flex size-7 touch:-my-2.5 touch:size-10 shrink-0 items-center justify-center rounded-md hover:bg-destructive/10 focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => setFeedback(null)}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </p>
      )}
      {warning && (
        <div
          role="alert"
          className="status-warning col-span-full flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              <strong>{warning.message}</strong> {warning.userName} must check out before checking in again.
            </span>
          </div>
          {mode === "in" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-11 text-xs"
              onClick={() => {
                setMode("out");
                onOpenChange(true);
                input.current?.focus();
              }}
            >
              Switch to Check-Out
            </Button>
          )}
        </div>
      )}
    </>
  );
}
