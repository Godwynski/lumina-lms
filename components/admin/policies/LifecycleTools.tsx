"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { FieldGroup } from "@/components/common/FieldGroup";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isValidEmailAddress } from "@/lib/input-sanitizers";
import { sendJson } from "@/lib/send-json";

const RESET_PHRASE = "RESET";

function Tool({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-border/60 bg-card/50 p-4 sm:p-6">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** Runs one request at a time. A failure shows the server's reason, long enough to read a mail server error. */
function useTask() {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong", { duration: 8000 });
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function AnnualResetTool() {
  const { busy, run } = useTask();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");

  // A typed phrase, not a browser confirm(): one stray click (or an automated tool) cannot reset every student.
  const reset = () => run(async () => {
    await sendJson("/api/admin/annual-reset", "POST", { confirm: RESET_PHRASE }, "Reset failed");
    toast.success("Semestral reset complete.");
    setOpen(false);
  });

  return (
    <Tool
      title="Semestral Account Reset"
      description="Returns all student patron accounts to Pending for the new semester, until they show proof of enrollment. Faculty accounts stay active."
    >
      <Button variant="outline" size="sm" disabled={busy} onClick={() => { setTyped(""); setOpen(true); }}>Execute Reset</Button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Return all student accounts to Pending?</DialogTitle>
            <DialogDescription>
              Every student patron account and library card goes back to Pending. Each student is approved again after showing proof of enrollment. Faculty accounts are not affected. There is no undo button in the app.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup label={`Type ${RESET_PHRASE} to confirm`} htmlFor="annual-reset-phrase">
            <Input autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" variant="destructive" disabled={typed.trim() !== RESET_PHRASE || busy} onClick={() => void reset()}>
              {busy ? "Resetting..." : "Reset student accounts"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Tool>
  );
}

export function RunMaintenanceTool() {
  const { busy, run } = useTask();

  const dispatch = () => run(async () => {
    const result = await sendJson<{ errors?: string[]; remindersSent: number; overdueTagged: number }>(
      "/api/notifications/maintenance", "POST", undefined, "The email dispatch failed");
    if (result.errors?.length) toast.error(`Dispatch completed with errors: ${result.errors.join(" ")}`);
    else toast.success(`Dispatch complete: ${result.remindersSent} reminders and ${result.overdueTagged} overdue notices processed.`);
  });

  return (
    <Tool title="Email Dispatch" description="Checks for due-soon and overdue books now, and emails the affected patrons.">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void dispatch()}>{busy ? "Processing..." : "Run Task"}</Button>
    </Tool>
  );
}

export function TestEmailTool() {
  const { busy, run } = useTask();
  const [email, setEmail] = useState("");
  const [type, setType] = useState("test");

  const send = () => {
    if (!isValidEmailAddress(email.trim())) {
      toast.error("Please enter a valid email address.");
      return;
    }
    void run(async () => {
      const result = await sendJson<{ message?: string }>("/api/test-email", "POST", { email: email.trim(), type }, "Test failed");
      toast.success(result.message || "Test email sent! Check your inbox.");
    });
  };

  return (
    <Tool title="Email Configuration Test" description="Sends one real email to check the mail server settings, credentials and delivery.">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Input type="email" maxLength={254} placeholder="Recipient email address" aria-label="Recipient email address"
          value={email} onChange={(event) => setEmail(event.target.value)} className="sm:max-w-64" />
        <Select value={type} onValueChange={setType}>
          <SelectTrigger aria-label="Email Type" className="w-full sm:w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="test">Diagnostic System Test</SelectItem>
            <SelectItem value="overdue">Overdue Notice Template</SelectItem>
            <SelectItem value="due_soon">Due Soon Notice Template</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="secondary" disabled={busy || !email.trim()} onClick={send}>{busy ? "Sending..." : "Send Test Email"}</Button>
      </div>
    </Tool>
  );
}
