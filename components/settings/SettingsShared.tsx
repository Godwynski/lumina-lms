"use client";

import * as React from "react";
import { memo, useEffect, useMemo, useState } from "react";
import { LucideIcon, Loader2, HelpCircle, Download, Archive } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FieldGroup } from "@/components/common/FieldGroup";
import {
  getMinArchiveCutoffDate,
  getSchoolYearCutoffOptions,
  parseArchiveCutoffDate,
} from "@/lib/archive";
import { isValidEmailAddress } from "@/lib/input-sanitizers";
export { FieldGroup };

export const Section = memo(({ 
  title, 
  icon: Icon, 
  children, 
  danger, 
  hideHeaderOnMobile 
}: { 
  title?: string; 
  icon?: LucideIcon; 
  children: React.ReactNode; 
  danger?: boolean; 
  hideHeaderOnMobile?: boolean 
}) => {
  return (
    <div className={cn("space-y-4 min-w-0", hideHeaderOnMobile && "md:mt-4")}>
      {title && Icon && (
        <div className={cn(
          "flex items-center gap-2 border-b border-border/40 pb-3",
          hideHeaderOnMobile && "hidden md:flex"
        )}>
          <Icon size={16} className={cn(danger ? "text-red-500" : "text-muted-foreground/60")} />
          <h2 className={cn("text-sm font-medium", danger ? "text-red-600" : "text-foreground")}>{title}</h2>
        </div>
      )}
      <div className="animate-in fade-in slide-in-from-bottom-1 duration-400">{children}</div>
    </div>
  );
});
Section.displayName = "Section";


export const ANNUAL_RESET_PHRASE = "RESET";

export function AnnualResetTool() {
  const [isResetting, setIsResetting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const phraseMatches = typed.trim() === ANNUAL_RESET_PHRASE;

  const openConfirm = () => {
    setTyped("");
    setConfirmOpen(true);
  };

  // A typed phrase, not a browser confirm(): one stray click (or an automated tool) cannot suspend every student.
  const handleReset = async () => {
    if (!phraseMatches) return;

    setIsResetting(true);
    try {
      const res = await fetch("/api/admin/annual-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "RESET" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success("Semestral reset complete.");
      setConfirmOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <TooltipProvider>
      <div className="space-y-4 py-2">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <h4 className="text-sm font-medium">Semestral Account Reset</h4>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="text-muted-foreground hover:text-foreground transition-colors grid size-6 place-items-center" aria-label="Semestral reset info">
                  <HelpCircle className="h-3 w-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs max-w-xs">
                Returns student patron accounts to Pending at the end of each semester until they show proof of enrollment. Faculty accounts are not affected.
              </TooltipContent>
            </Tooltip>
          </div>
          <p className="text-xs text-muted-foreground">
            Returns all student patron accounts to Pending for the new semester. Faculty accounts stay active.
          </p>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              onClick={openConfirm}
              disabled={isResetting}
              variant="outline"
              size="sm"
              className="h-8 rounded-lg text-xs font-medium"
            >
              {isResetting ? "Resetting..." : "Execute Reset"}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">
            Start the end-of-semester student account reset.
          </TooltipContent>
        </Tooltip>

        <Dialog open={confirmOpen} onOpenChange={(open) => !isResetting && setConfirmOpen(open)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Return all student accounts to Pending?</DialogTitle>
              <DialogDescription>
                Every student patron account and library card goes back to Pending. Each student is approved again after showing proof of enrollment. Faculty accounts are not affected. There is no undo button in the app.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <label htmlFor="annual-reset-phrase" className="block text-xs font-medium text-foreground">
                {`Type ${ANNUAL_RESET_PHRASE} to confirm`}
              </label>
              <Input
                id="annual-reset-phrase"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className="h-9 rounded-xl text-xs"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" size="sm" disabled={isResetting} onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button type="button" variant="destructive" size="sm" disabled={!phraseMatches || isResetting} onClick={handleReset}>
                {isResetting ? "Resetting..." : "Reset student accounts"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}

interface ArchivePreviewCounts {
  before: string;
  borrowingCount: number;
  attendanceCount: number;
  totalCount: number;
}

const countOf = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export function ArchiveLogsTool() {
  const minCutoff = useMemo(() => getMinArchiveCutoffDate(), []);
  const schoolYearOptions = useMemo(() => getSchoolYearCutoffOptions(), []);

  const [cutoffDate, setCutoffDate] = useState("");
  // null while checking; a null count means that check failed, so the shortcut stays visible.
  const [shortcuts, setShortcuts] = useState<Array<{
    label: string;
    value: string;
    count: number | null;
  }> | null>(null);
  const [counts, setCounts] = useState<ArchivePreviewCounts | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isLoadingCounts, setIsLoadingCounts] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [backupDownloadedFor, setBackupDownloadedFor] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const parsedCutoff = useMemo(
    () => (cutoffDate ? parseArchiveCutoffDate(cutoffDate) : null),
    [cutoffDate]
  );

  const fetchPreviewCounts = React.useCallback(async (before: string, signal?: AbortSignal) => {
    setIsLoadingCounts(true);
    setPreviewError(null);
    try {
      const res = await fetch(
        `/api/admin/archive?before=${encodeURIComponent(before)}&preview=true`,
        { signal }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load eligible counts");
      }
      if (!signal?.aborted) {
        setCounts({
          before: data.before ?? before,
          borrowingCount: Number(data.borrowingCount ?? 0),
          attendanceCount: Number(data.attendanceCount ?? 0),
          totalCount: Number(data.totalCount ?? 0),
        });
      }
    } catch (err) {
      if (signal?.aborted) return;
      setCounts(null);
      setPreviewError(err instanceof Error ? err.message : "Failed to load eligible counts");
    } finally {
      if (!signal?.aborted) {
        setIsLoadingCounts(false);
      }
    }
  }, []);

  const loadShortcuts = React.useCallback(async (signal?: AbortSignal) => {
    const checked = await Promise.all(
      schoolYearOptions.map(async (opt) => {
        try {
          const res = await fetch(
            `/api/admin/archive?before=${encodeURIComponent(opt.value)}&preview=true`,
            { signal }
          );
          const data = await res.json();
          const count: number | null =
            res.ok && typeof data.totalCount === "number" ? data.totalCount : null;
          return { ...opt, count };
        } catch {
          return { ...opt, count: null };
        }
      })
    );
    if (signal?.aborted) return;

    const visible = checked.filter((opt) => opt.count === null || opt.count > 0);
    setShortcuts(visible);
    setCutoffDate((current) =>
      checked.some((opt) => opt.value === current) && !visible.some((opt) => opt.value === current)
        ? ""
        : current
    );
  }, [schoolYearOptions]);

  useEffect(() => {
    const controller = new AbortController();
    void loadShortcuts(controller.signal);
    return () => controller.abort();
  }, [loadShortcuts]);

  useEffect(() => {
    setBackupDownloadedFor(null);
    setCounts(null);

    if (!cutoffDate) {
      setPreviewError(null);
      return;
    }

    if (!parsedCutoff || !parsedCutoff.ok) {
      setPreviewError(parsedCutoff ? parsedCutoff.error : "Invalid cutoff date.");
      return;
    }

    const controller = new AbortController();
    void fetchPreviewCounts(parsedCutoff.before, controller.signal);
    return () => controller.abort();
  }, [cutoffDate, parsedCutoff, fetchPreviewCounts]);

  const handleDownloadBackup = async () => {
    if (!parsedCutoff || !parsedCutoff.ok) return;

    setIsDownloading(true);
    try {
      const res = await fetch(
        `/api/admin/archive?before=${encodeURIComponent(parsedCutoff.before)}`
      );
      if (!res.ok) {
        let message = "Backup download failed";
        try {
          const errData = await res.json();
          if (errData?.error) message = errData.error;
        } catch {
          // ignore non-JSON error body
        }
        throw new Error(message);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `lumina-archive-before-${parsedCutoff.before}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      setBackupDownloadedFor(parsedCutoff.before);
      toast.success("Backup downloaded.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Backup download failed");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!parsedCutoff || !parsedCutoff.ok || backupDownloadedFor !== parsedCutoff.before) {
      return;
    }

    setIsArchiving(true);
    try {
      const res = await fetch("/api/admin/archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ before: parsedCutoff.before }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Archive failed");
      }

      const borrowingCount = Number(data.borrowingCount ?? 0);
      const attendanceCount = Number(data.attendanceCount ?? 0);
      const archivedCount = borrowingCount + attendanceCount;
      toast.success(
        `Archived ${countOf(archivedCount, "record")}. ${archivedCount === 1 ? "It's" : "They're"} no longer in regular screens; your Excel backup has a copy.`
      );
      setConfirmOpen(false);
      setBackupDownloadedFor(null);
      await fetchPreviewCounts(parsedCutoff.before);
      setShortcuts(null);
      await loadShortcuts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Archive failed");
    } finally {
      setIsArchiving(false);
    }
  };

  const validBefore = parsedCutoff?.ok ? parsedCutoff.before : null;
  const isDateValid = validBefore !== null;
  const canDownload = isDateValid && !isLoadingCounts && !isDownloading && !isArchiving;
  const canArchive =
    isDateValid &&
    counts !== null &&
    counts.totalCount > 0 &&
    backupDownloadedFor === validBefore &&
    !isDownloading &&
    !isArchiving;

  return (
    <TooltipProvider>
      <div className="space-y-4 py-2">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <h4 className="text-sm font-medium">Archive Old Records</h4>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground transition-colors grid size-6 place-items-center"
                  aria-label="Archive old records info"
                >
                  <HelpCircle className="h-3 w-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs max-w-xs">
                Exports completed borrowing and attendance records older than 1 year to Excel, then moves them to archive tables, where they are kept for audit and not deleted. Open borrows, lost books, and unsettled fines are preserved.
              </TooltipContent>
            </Tooltip>
          </div>
          <div className="space-y-1.5 text-xs text-muted-foreground">
            <ol className="list-decimal space-y-1 pl-4">
              <li>Pick a cutoff date. Only finished records before that date are included, not everything.</li>
              <li>Download backup: saves those records to an Excel file (Borrowing Records and Attendance sheets).</li>
              <li>
                Archive: removes them from the regular borrowing history, attendance and analytics screens, including what borrowers see, and moves them to archive storage. They are kept for audit, not destroyed. Audit Logs stay as they are.
              </li>
            </ol>
            <p>
              Not included: books still borrowed, lost books, unpaid fines, visits with no check-out, and anything newer than 1 year.
            </p>
          </div>
        </div>

        {shortcuts === null ? (
          <p role="status" className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Checking for old records...</span>
          </p>
        ) : shortcuts.length === 0 ? (
          <p role="status" className="text-xs text-muted-foreground">
            No records old enough to archive yet. Shortcuts appear here once there is something to archive.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {shortcuts.map((opt) => (
              <Button
                key={opt.value}
                type="button"
                variant={cutoffDate === opt.value ? "default" : "outline"}
                size="sm"
                className="min-h-11 h-11 sm:min-h-0 sm:h-7 rounded-lg text-[11px]"
                onClick={() => setCutoffDate(opt.value)}
              >
                {opt.label}
                {opt.count !== null && ` · ${countOf(opt.count, "record")}`}
              </Button>
            ))}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="space-y-1.5">
            <label htmlFor="archive-cutoff-date" className="block text-xs font-medium text-foreground">
              Cutoff date
            </label>
            <Input
              id="archive-cutoff-date"
              type="date"
              aria-label="Archive cutoff date"
              max={minCutoff}
              value={cutoffDate}
              onChange={(e) => setCutoffDate(e.target.value)}
              className="h-9 w-full sm:w-[200px] rounded-xl text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canDownload}
              onClick={handleDownloadBackup}
              className="h-9 rounded-xl text-xs font-medium gap-1.5"
            >
              {isDownloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{isDownloading ? "Downloading..." : "Download backup"}</span>
            </Button>

            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={!canArchive}
              aria-describedby="archive-backup-hint"
              onClick={() => setConfirmOpen(true)}
              className="h-9 rounded-xl text-xs font-medium gap-1.5"
            >
              <Archive className="h-3.5 w-3.5" />
              <span>Archive</span>
            </Button>
          </div>
        </div>

        <p id="archive-backup-hint" className="text-xs text-muted-foreground">
          A backup is required: Archive unlocks after you download it.
        </p>

        {previewError && (
          <p role="alert" className="text-xs text-destructive">
            {previewError}
          </p>
        )}

        {isLoadingCounts && (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Counting eligible records...</span>
          </p>
        )}

        {!isLoadingCounts && counts && (
          <div className="rounded-xl border border-border/50 bg-background/60 p-3 text-xs space-y-1">
            {counts.totalCount > 0 && (
              <>
                <p className="font-medium text-foreground">
                  {`${countOf(counts.totalCount, "record")} will be archived: ${countOf(counts.borrowingCount, "borrowing record")}, ${countOf(counts.attendanceCount, "attendance log")}.`}
                </p>
                <p className="text-muted-foreground">
                  Only finished records before {counts.before}. Everything else stays where it is.
                </p>
              </>
            )}
            {counts.totalCount === 0 ? (
              <p className="text-muted-foreground">Nothing to archive: no eligible records before {counts.before}.</p>
            ) : backupDownloadedFor === counts.before ? (
              <p className="text-emerald-600 dark:text-emerald-400 font-medium">
                Backup downloaded. Archive is now enabled.
              </p>
            ) : (
              <p className="text-muted-foreground">
                Download backup before archiving.
              </p>
            )}
          </div>
        )}

        <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{`Archive ${countOf(counts?.totalCount ?? 0, "record")}?`}</DialogTitle>
              <DialogDescription asChild>
                <ul className="list-disc space-y-1 pl-5 text-left">
                  {counts && (
                    <li>
                      {`${countOf(counts.borrowingCount, "borrowing record")} and ${countOf(counts.attendanceCount, "attendance log")} from before ${counts.before} will move to archive storage.`}
                    </li>
                  )}
                  <li>They will disappear from regular screens and reports.</li>
                  <li>Your Excel backup has a copy.</li>
                  <li>There is no undo button in the app.</li>
                </ul>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isArchiving}
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={isArchiving}
                onClick={handleConfirmArchive}
              >
                {isArchiving ? "Archiving..." : `Yes, archive ${countOf(counts?.totalCount ?? 0, "record")}`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}

export function RunMaintenanceTool() {
  const [isProcessing, setIsProcessing] = useState(false);

  const handleRun = async () => {
    setIsProcessing(true);
    try {
      const res = await fetch("/api/notifications/maintenance", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (data.errors?.length) {
        toast.error(`Dispatch completed with errors: ${data.errors.join(" ")}`);
      } else {
        toast.success(`Dispatch complete: ${data.remindersSent} reminders and ${data.overdueTagged} overdue notices processed.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <TooltipProvider>
      <div className="space-y-4 py-2">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <h4 className="text-sm font-medium text-foreground">Email Dispatch</h4>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="text-muted-foreground hover:text-foreground transition-colors grid size-6 place-items-center" aria-label="Email dispatch info">
                  <HelpCircle className="h-3 w-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs max-w-xs">
                Immediately triggers the automated background check for due-soon and overdue books, sending email notifications to affected students.
              </TooltipContent>
            </Tooltip>
          </div>
          <p className="text-xs text-muted-foreground">
            Triggers overdue checks and sends notification emails.
          </p>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button 
              onClick={handleRun} 
              disabled={isProcessing}
              variant="outline"
              size="sm"
              className="h-8 rounded-lg text-xs font-medium"
            >
              {isProcessing ? "Processing..." : "Run Task"}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">
            Scan borrowing records and send pending overdue notifications.
          </TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  );
}

export function TestEmailTool() {
  const [isSending, setIsSending] = useState(false);
  const [targetEmail, setTargetEmail] = useState("");
  const [emailType, setEmailType] = useState("test");

  const handleTest = async () => {
    const trimmedEmail = targetEmail.trim();
    if (!trimmedEmail) {
      toast.error("Please enter an email address first.");
      return;
    }
    if (!isValidEmailAddress(trimmedEmail)) {
      toast.error("Please enter a valid email address.");
      return;
    }

    setIsSending(true);
    try {
      const res = await fetch("/api/test-email", { 
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail, type: emailType })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(data.message || "Test email sent! Check your inbox.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test failed", {
        duration: 8000,
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <TooltipProvider>
      <div className="space-y-4 py-2">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <h4 className="text-sm font-semibold text-foreground">Email Configuration Test</h4>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="text-muted-foreground hover:text-foreground transition-colors grid size-6 place-items-center" aria-label="Email test info">
                  <HelpCircle className="h-3 w-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs max-w-xs">
                Send a real test email to verify your SMTP mail server settings and layout formatting.
              </TooltipContent>
            </Tooltip>
          </div>
          <p className="text-xs text-muted-foreground">
            Send a diagnostic email to verify SMTP connectivity, credentials, and message delivery.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <Input 
            type="email"
            maxLength={254}
            placeholder="Recipient email address" 
            aria-label="Recipient email address"
            value={targetEmail}
            onChange={(e) => setTargetEmail(e.target.value)}
            className="h-9 text-xs sm:max-w-[250px] rounded-xl"
          />
          <Select value={emailType} onValueChange={setEmailType}>
            <SelectTrigger aria-label="Email Type" className="h-9 w-full sm:w-[190px] text-xs rounded-xl">
              <SelectValue placeholder="Email Type" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="test" className="text-xs">Diagnostic System Test</SelectItem>
              <SelectItem value="overdue" className="text-xs">Overdue Notice Template</SelectItem>
              <SelectItem value="due_soon" className="text-xs">Due Soon Notice Template</SelectItem>
            </SelectContent>
          </Select>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button 
                onClick={handleTest} 
                disabled={isSending || !targetEmail.trim()}
                variant="secondary"
                size="sm"
                className="h-9 rounded-xl text-xs font-semibold shrink-0"
              >
                {isSending ? (
                  <div className="flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Sending...</span>
                  </div>
                ) : "Send Test Email"}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="text-xs">
              Dispatch the selected template to the recipient email.
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </TooltipProvider>
  );
}
