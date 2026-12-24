import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Key, Trash2 } from "lucide-react";
import { PatronId } from "@/components/common/PatronId";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { User } from "@/lib/types";
import { formatDisplayDate } from "@/lib/utils";
import type { ProfileForm } from "./user-form";

const PERMISSIONS = [
  { key: "manage_circulation", label: "Circulation Desk Access", desc: "Allows borrowing library books, processing returns, managing reservations, and assisting patrons at the desk." },
  { key: "manage_attendance", label: "Attendance Desk & Scanner", desc: "Allows processing card scans (barcode/QR code entries), viewing today's overall library attendance logs, and accessing the Gate Scanner Console." },
  { key: "manage_inventory", label: "Inventory", desc: "Allows access to the inventory catalog to view library books, stock, and availability." },
  { key: "view_admin_dashboard", label: "Staff Dashboard View", desc: "Allows viewing staff operational summary on the dashboard." },
];

const buttonClass = "h-9 font-bold touch:h-11";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PermissionsDialog({ permissions, disabled, onChange, ...dialog }: DialogProps & {
  permissions: ProfileForm["permissions"];
  disabled: boolean;
  onChange: (key: string, allowed: boolean) => void;
}) {
  return (
    <Dialog {...dialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 text-base sm:justify-start font-extrabold text-foreground">
            <Key className="h-4 w-4" />
            Library Staff Access Control
          </DialogTitle>
          <DialogDescription className="text-xs">
            Grant specific administrative and operational capabilities to this Library Staff member.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {PERMISSIONS.map(({ key, label, desc }) => (
            <div key={key} className="flex items-start justify-between gap-4 rounded-xl border border-border/40 bg-card px-3 py-3.5 transition-all hover:bg-muted/50">
              <div className="space-y-1 pr-2">
                <p id={`perm-${key}-label`} className="text-xs font-bold text-foreground">{label}</p>
                <p id={`perm-${key}-desc`} className="text-[0.6875rem] leading-normal text-muted-foreground">{desc}</p>
              </div>
              <Switch
                aria-labelledby={`perm-${key}-label`}
                aria-describedby={`perm-${key}-desc`}
                checked={permissions[key] ?? false}
                onCheckedChange={(checked) => onChange(key, checked)}
                disabled={disabled}
                className="mt-0.5 shrink-0"
              />
            </div>
          ))}
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="text-[0.6875rem] font-medium leading-normal text-amber-800">
              <strong>Attention:</strong> These switches take effect after you click <strong>&quot;Save Changes&quot;</strong> at the bottom of the profile page.
            </p>
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild><Button className={buttonClass}>Confirm & Close</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-[0.6875rem] font-semibold uppercase text-muted-foreground">{label}</p>
      <p className="break-words text-sm font-medium text-foreground">{children}</p>
    </div>
  );
}

export function VerifyDialog({ form, isSaving, onConfirm, ...dialog }: DialogProps & {
  form: ProfileForm;
  isSaving: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog {...dialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 text-base sm:justify-start">
            <CheckCircle2 className="h-4 w-4 text-primary" />
            ID Verification
          </DialogTitle>
          <DialogDescription>Verify patron identity via physical ID card presentation.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <h4 className="px-1 text-[0.6875rem] font-bold uppercase tracking-widest text-muted-foreground">Identity Preview</h4>
          <div className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-muted/20 p-4 max-[22.4375rem]:grid-cols-1">
            <Detail label="Full Name">{form.name}</Detail>
            <Detail label="Patron ID"><span className="font-mono">{form.student_id || "—"}</span></Detail>
            <div className="col-span-full border-t border-border/40 pt-3"><Detail label="Program / Department">{form.department || "General"}</Detail></div>
            <div className="col-span-full grid grid-cols-2 gap-4 border-t border-border/40 pt-3 max-[22.4375rem]:grid-cols-1">
              <Detail label="Phone">{form.phone || "—"}</Detail>
              <Detail label="Address">{form.address || "—"}</Detail>
            </div>
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline" className={buttonClass}>Cancel</Button></DialogClose>
          <Button className={`${buttonClass} bg-emerald-700 text-white hover:bg-emerald-800`} onClick={onConfirm} disabled={isSaving}>
            <CheckCircle2 className="h-4 w-4" />
            {isSaving ? "Activating..." : "Confirm & Activate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InfoCard({ title, rows }: { title: string; rows: Array<[label: string, value: ReactNode]> }) {
  return (
    <div className="space-y-2">
      <h4 className="text-[0.6875rem] font-bold uppercase tracking-widest text-muted-foreground">{title}</h4>
      <dl className="space-y-3 rounded-xl border border-border bg-muted/20 p-4 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function OtherInformationDialog({ user, ...dialog }: DialogProps & { user: User }) {
  const card = user.library_card;
  return (
    <Dialog {...dialog}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 text-base sm:justify-start">
            <AlertCircle className="h-4 w-4" />
            Other Information
          </DialogTitle>
          <DialogDescription>Secondary identity details and system metadata.</DialogDescription>
        </DialogHeader>
        <InfoCard title="Library Identity" rows={[
          ["Card Number", <span key="number" className="font-mono font-bold"><PatronId id={card?.card_number || "None"} /></span>],
          ["Card Status", <StatusBadge key="status" status={card?.status || "None"} />],
          ["Expires At", card?.expires_at ? formatDisplayDate(card.expires_at) : "N/A"],
        ]} />
        <InfoCard title="System Metadata" rows={[
          ["Onboarding Status", (
            <Badge key="onboarding" variant={user.onboarding_completed ? "default" : "secondary"} className="h-5 text-[0.6875rem] font-bold uppercase">
              {user.onboarding_completed ? "Completed" : "Pending"}
            </Badge>
          )],
          ["Account Created", user.joined],
        ]} />
        <DialogFooter>
          <DialogClose asChild><Button variant="outline" className={buttonClass}>Close</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ArchiveDialog({ name, isSaving, onConfirm, ...dialog }: DialogProps & {
  name: string;
  isSaving: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog {...dialog}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 text-base sm:justify-start font-bold text-destructive">
            <Trash2 className="h-4 w-4" />
            Archive Identity
          </DialogTitle>
          <DialogDescription>
            Are you sure? This hides <span className="font-bold text-foreground">{name}</span> from directories and blocks the account.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline" className={buttonClass}>Cancel</Button></DialogClose>
          <Button variant="destructive" className={buttonClass} onClick={onConfirm} disabled={isSaving}>
            {isSaving ? "Archiving..." : "Archive"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
