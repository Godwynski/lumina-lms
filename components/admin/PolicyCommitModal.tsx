"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { FieldGroup } from "@/components/common/FieldGroup";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_POLICIES, parseProgramList } from "@/lib/actions/policy-constants";

const MIN_REASON = 10;

/** What a list setting holds, as text to compare and show: program names, or FAQ questions with their answers. */
function listItems(key: string, value: string): string[] | null {
  if (key === "academic_programs") return parseProgramList(value);
  if (key !== "student_faq_list") return null;
  try {
    return (JSON.parse(value) as { question: string; answer: string }[]).map(({ question, answer }) => `${question} ${answer}`);
  } catch {
    return [];
  }
}

function Change({ policyKey, before, after }: { policyKey: string; before: string; after: string }) {
  const oldItems = listItems(policyKey, before);
  const newItems = listItems(policyKey, after);
  if (!oldItems || !newItems) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        <span className="text-muted-foreground line-through">{before || "Empty"}</span>
        <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="changes to" />
        <span className="text-primary">{after || "Empty"}</span>
      </p>
    );
  }
  const added = newItems.filter((item) => !oldItems.includes(item));
  const removed = oldItems.filter((item) => !newItems.includes(item));
  if (added.length + removed.length === 0) return <p className="text-xs text-muted-foreground">Reordered collection items</p>;
  return (
    <ul className="space-y-1 text-xs">
      {added.map((item) => <li key={item} className="line-clamp-2 text-emerald-700">Added: {item}</li>)}
      {removed.map((item) => <li key={item} className="line-clamp-2 text-rose-700 line-through">Removed: {item}</li>)}
    </ul>
  );
}

/** Lists the changed settings and asks for the reason kept in the audit log. */
export function PolicyCommitModal({ isOpen, onClose, onConfirm, changedKeys, initialValues, formData, loading }: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  changedKeys: string[];
  initialValues: Record<string, string>;
  formData: Record<string, string>;
  loading: boolean;
}) {
  const [reason, setReason] = useState("");
  const missing = MIN_REASON - reason.trim().length;

  const close = () => {
    setReason("");
    onClose();
  };
  const confirm = () => {
    setReason("");
    onConfirm(reason.trim());
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Review Updates</DialogTitle>
          <DialogDescription>
            You are about to commit {changedKeys.length} {changedKeys.length === 1 ? "change" : "changes"} to the system configuration.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-56 space-y-2 overflow-y-auto">
          {changedKeys.map((key) => (
            <li key={key} className="space-y-1.5 rounded-xl border border-border/60 bg-card p-3">
              <p className="text-sm font-semibold text-foreground">{DEFAULT_POLICIES[key].label}</p>
              <Change policyKey={key} before={initialValues[key]} after={formData[key]} />
            </li>
          ))}
        </ul>
        <FieldGroup label="Audit Protocol Reason">
          <Textarea
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Provide a detailed reason for these changes for the audit log..."
            className="min-h-24 resize-none"
          />
          <p className="text-xs text-muted-foreground">
            {missing > 0 ? `${missing} more ${missing === 1 ? "character" : "characters"} needed.` : "This reason is kept in the audit log."}
          </p>
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={loading}>Cancel</Button>
          <Button type="button" onClick={confirm} disabled={loading || missing > 0}>{loading ? "Processing..." : "Confirm & Commit"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
