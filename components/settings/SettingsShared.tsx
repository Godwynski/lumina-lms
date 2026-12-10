"use client";

import * as React from "react";
import { memo, useState } from "react";
import { LucideIcon, Loader2, HelpCircle } from "lucide-react";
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
