"use client";

import { useState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { toast } from "sonner";
import { FieldGroup } from "@/components/common/FieldGroup";
import { FittingInput } from "@/components/common/FittingInput";
import { ROLE_LABELS } from "@/components/common/RoleBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { errorText } from "@/lib/action-error";
import { sendJson } from "@/lib/send-json";

export interface AnnouncementDraft {
  title: string;
  content: string;
  target: "all" | "students";
}

export const EMPTY_ANNOUNCEMENT: AnnouncementDraft = { title: "", content: "", target: "students" };
export const hasAnnouncementText = ({ title, content }: AnnouncementDraft) => Boolean(title.trim() || content.trim());

const TITLE_MAX = 100;
const CONTENT_MAX = 500;
const PATRONS_AND_STAFF = `${ROLE_LABELS.patron}s & ${ROLE_LABELS.library_staff}`;

/** Writes an announcement and sends it to every patron and library staff member, or to everyone. */
export function SystemAnnouncement({ draft, onDraftChange }: {
  draft: AnnouncementDraft;
  onDraftChange: (draft: AnnouncementDraft) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // How many people received the last announcement, while its message is open.
  const [sentCount, setSentCount] = useState<number | null>(null);
  const change = (fields: Partial<AnnouncementDraft>) => onDraftChange({ ...draft, ...fields });

  async function send() {
    setLoading(true);
    try {
      const { success, count } = await sendJson<{ success?: boolean; count?: number }>("/api/notifications/bulk", "POST", {
        target: draft.target,
        title: draft.title.trim(),
        content: draft.content.trim(),
        type: "SYSTEM",
        priority: "high",
        metadata: { announcement: true },
      }, "Failed to send announcement");
      if (success !== true || !Number.isInteger(count) || count! < 1) {
        throw new Error("Delivery was not confirmed. Your draft has been kept.");
      }
      onDraftChange(EMPTY_ANNOUNCEMENT);
      setConfirmOpen(false);
      setSentCount(count!);
    } catch (error) {
      toast.error(errorText(error, "Failed to send announcement"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <FieldGroup label="Target Audience" hint={`${PATRONS_AND_STAFF} excludes admins and librarians. All Users includes every registered account.`}>
          <Select value={draft.target} onValueChange={(target) => change({ target: target as AnnouncementDraft["target"] })}>
            <SelectTrigger wrap className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="students">{PATRONS_AND_STAFF}</SelectItem>
              <SelectItem value="all">All Registered Users</SelectItem>
            </SelectContent>
          </Select>
        </FieldGroup>
        <FieldGroup label="Subject" hint="A short headline shown at the top of the notification." count={{ used: draft.title.length, max: TITLE_MAX }}>
          <FittingInput placeholder="e.g. Scheduled Library Maintenance This Weekend" shortPlaceholder="e.g. Library closed Friday" maxLength={TITLE_MAX}
            value={draft.title} onChange={(event) => change({ title: event.target.value })} />
        </FieldGroup>
      </div>
      <FieldGroup label="Announcement Message" hint="The full message posted to user dashboards." count={{ used: draft.content.length, max: CONTENT_MAX }}>
        <Textarea placeholder="Write the announcement message here..." maxLength={CONTENT_MAX} className="min-h-32 resize-none"
          value={draft.content} onChange={(event) => change({ content: event.target.value })} />
      </FieldGroup>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {hasAnnouncementText(draft) && (
          <Button type="button" variant="ghost" disabled={loading} onClick={() => onDraftChange(EMPTY_ANNOUNCEMENT)}>Discard Draft</Button>
        )}
        <Button type="button" disabled={loading || !draft.title.trim() || !draft.content.trim()} onClick={() => setConfirmOpen(true)}>
          <Send /> Send Announcement
        </Button>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send this announcement?</DialogTitle>
            <DialogDescription>Check it first. It cannot be edited after it is sent.</DialogDescription>
          </DialogHeader>
          <dl className="space-y-1.5 break-words rounded-xl border border-border/50 bg-muted/40 p-3.5 text-xs">
            <div><dt className="inline font-semibold">Subject: </dt><dd className="inline text-muted-foreground">{draft.title}</dd></div>
            <div><dt className="inline font-semibold">Audience: </dt><dd className="inline text-muted-foreground">{draft.target === "all" ? "All Users (Everyone)" : PATRONS_AND_STAFF}</dd></div>
            <div><dt className="inline font-semibold">Message: </dt><dd className="inline whitespace-pre-wrap text-muted-foreground">{draft.content}</dd></div>
          </dl>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={loading} onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button type="button" disabled={loading} onClick={() => void send()}>{loading ? "Sending..." : "Confirm & Send"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={sentCount !== null} onOpenChange={(open) => { if (!open) setSentCount(null); }}>
        <DialogContent className="justify-items-center text-center sm:max-w-sm">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" aria-hidden="true" />
          <DialogTitle>Announcement Sent</DialogTitle>
          <DialogDescription>Sent to {sentCount} {sentCount === 1 ? "user" : "users"}</DialogDescription>
          <Button type="button" className="w-full" onClick={() => setSentCount(null)}>Done</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
