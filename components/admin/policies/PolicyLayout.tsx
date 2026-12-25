"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, HelpCircle, History, Megaphone, RefreshCw, ShieldCheck, Tag, Ticket, User, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { NavigationGuard } from "@/components/layout/NavigationGuard";
import { useLiveRefresh } from "@/components/providers/RealtimeProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_POLICIES } from "@/lib/actions/policy-constants";
import { count } from "@/lib/format-count";
import { cn } from "@/lib/utils";
import type { Category, PolicySetting } from "@/types/admin";
import { CategoryManagement } from "../CategoryManagement";
import { PolicyCommitModal } from "../PolicyCommitModal";
import { EMPTY_ANNOUNCEMENT, hasAnnouncementText, SystemAnnouncement } from "../system-announcement";
import { AnnualResetTool, RunMaintenanceTool, TestEmailTool } from "./LifecycleTools";
import { PolicyField } from "./PolicyField";
import { usePolicyEdits } from "./use-policy-edits";

type SectionId = "circulation" | "reservations" | "identity" | "categories" | "broadcasts" | "support" | "lifecycle";

const GROUPS: { label: string; sections: { id: SectionId; label: string; icon: LucideIcon; superAdminOnly?: boolean }[] }[] = [
  { label: "Borrowing Rules", sections: [
    { id: "circulation", label: "Circulation", icon: History },
    { id: "reservations", label: "Reservations", icon: Ticket },
  ] },
  { label: "Records", sections: [
    { id: "identity", label: "Identity", icon: User },
    { id: "categories", label: "Categories", icon: Tag },
  ] },
  { label: "Communication", sections: [
    { id: "broadcasts", label: "Broadcasts", icon: Megaphone },
    { id: "support", label: "Support", icon: HelpCircle },
  ] },
  { label: "Operations", sections: [
    { id: "lifecycle", label: "Lifecycle", icon: RefreshCw, superAdminOnly: true },
  ] },
];

function Block({ icon: Icon, title, description, badge, children }: {
  icon: LucideIcon;
  title: string;
  description: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3">
        <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
        </div>
        {badge && <Badge variant="secondary" className="shrink-0">{badge}</Badge>}
      </div>
      {children}
    </section>
  );
}

/** System Configuration: library settings, categories, announcements and, for Super Admins, lifecycle tools. */
export function PolicyLayout({ settings, role, categories }: {
  settings: Pick<PolicySetting, "key" | "value">[];
  role: string;
  categories: Category[];
}) {
  const [section, setSection] = useState<SectionId>("circulation");
  // The section to open once unsaved work has been discarded.
  const [nextSection, setNextSection] = useState<SectionId | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [announcement, setAnnouncement] = useState(EMPTY_ANNOUNCEMENT);
  const edits = usePolicyEdits(settings);
  const { changedKeys, conflictKeys } = edits;
  const hasDraft = hasAnnouncementText(announcement);
  const isDirty = changedKeys.length > 0 || hasDraft;
  const unsaved = changedKeys.length > 0 ? count(changedKeys.length, "unsaved change") : "";

  // Live: settings and categories edited elsewhere.
  useLiveRefresh(['system_settings', 'categories']);

  const openSection = (id: SectionId) => {
    if (id === section) return;
    if (isDirty) {
      setNextSection(id);
      return;
    }
    edits.discard();
    setSection(id);
  };

  const discardAndMove = () => {
    if (!nextSection) return;
    setAnnouncement(EMPTY_ANNOUNCEMENT);
    edits.discard();
    setSection(nextSection);
    setNextSection(null);
    toast.success("Changes discarded");
  };

  const fields = Object.keys(DEFAULT_POLICIES).filter((key) => DEFAULT_POLICIES[key].category === section).map((key) => (
    <PolicyField
      key={`${key}-${edits.resetCount}`}
      policyKey={key}
      value={edits.values[key]}
      initialValue={edits.saved[key]}
      onChange={(value) => edits.change(key, value)}
      onInvalidChange={(invalid) => edits.setInvalid(key, invalid)}
      disabled={edits.isSaving}
    />
  ));

  return (
    <div className={cn("grid w-full items-start gap-6 xl:grid-cols-[220px_1fr] xl:gap-8", changedKeys.length > 0 && "pb-32 sm:pb-20")}>
      <NavigationGuard isDirty={isDirty} />

      {/* Pills on phones and tablets, a grouped list on desktop. */}
      <div role="group" aria-label="Policy categories" className="app-toolbar flex flex-wrap gap-2 xl:sticky xl:top-20 xl:block xl:space-y-6 xl:border-0 xl:bg-transparent xl:p-0">
        {GROUPS.map((group) => {
          const sections = group.sections.filter((item) => !item.superAdminOnly || role === "super_admin");
          return sections.length > 0 && (
            <div key={group.label} className="contents xl:block xl:space-y-0.5">
              <p className="hidden px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground xl:block">{group.label}</p>
              {sections.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={section === id}
                  onClick={() => openSection(id)}
                  className={cn(
                    "flex min-h-9 items-center justify-center gap-2 rounded-lg border px-3.5 text-xs font-medium transition-colors max-sm:grow touch:min-h-11 xl:w-full xl:justify-start xl:gap-3 xl:border-transparent xl:px-3 xl:text-sm",
                    section === id
                      ? "border-primary bg-primary text-primary-foreground xl:bg-primary/5 xl:font-semibold xl:text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground xl:bg-transparent xl:hover:bg-muted/40",
                  )}
                >
                  <Icon size={16} className="shrink-0" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          );
        })}
      </div>

      <div className="min-w-0 max-w-3xl">
        {section === "broadcasts" ? (
          <div className="space-y-10">
            <Block icon={Megaphone} title="Announcement" description="Sends a notification right away to the people you choose." badge={hasDraft ? "Unsaved Draft" : undefined}>
              <div className="rounded-xl border border-border/60 bg-card p-4 sm:p-6">
                <SystemAnnouncement draft={announcement} onDraftChange={setAnnouncement} />
              </div>
            </Block>
            <Block icon={ShieldCheck} title="Automatic Reminders" description="Set when the system reminds borrowers by email.">
              {fields}
            </Block>
          </div>
        ) : section === "categories" ? (
          <CategoryManagement initialCategories={categories} />
        ) : section === "lifecycle" ? (
          <div className="space-y-4">
            <AnnualResetTool />
            <RunMaintenanceTool />
            <TestEmailTool />
          </div>
        ) : fields}
      </div>

      {/* The bar is not on the page until something changes, so screen readers hear it from here. */}
      <p role="status" className="sr-only">{unsaved}</p>
      {changedKeys.length > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-50 mx-auto w-full max-w-md space-y-2 px-3 sm:bottom-8 sm:px-4">
          {conflictKeys.length > 0 && (
            <div role="alert" className="space-y-3 rounded-xl border border-amber-500/40 bg-background p-4 shadow-xl">
              <p className="flex items-start gap-2.5 text-xs leading-relaxed text-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>
                  Another administrator changed <strong>{conflictKeys.map((key) => DEFAULT_POLICIES[key].label).join(", ")}</strong> while you were editing. Choose which value to keep.
                </span>
              </p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => edits.resolveConflicts("server")}>Use their value</Button>
                <Button size="sm" onClick={() => edits.resolveConflicts("mine")}>Keep my edit</Button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background p-2.5 pl-4 shadow-xl">
            <span className="text-xs font-medium text-foreground">
              {unsaved}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={edits.isSaving} onClick={() => { edits.discard(); toast.success("All unsaved changes discarded"); }}>Discard</Button>
              <Button size="sm" disabled={edits.isSaving || conflictKeys.length > 0 || !edits.isValid} onClick={() => setReviewOpen(true)}>
                {edits.isSaving ? "Saving..." : "Review Changes"}
              </Button>
            </div>
          </div>
        </div>
      )}

      <PolicyCommitModal
        // A conflict that arrives during the review closes it; it has to be settled first.
        isOpen={reviewOpen && conflictKeys.length === 0}
        onClose={() => setReviewOpen(false)}
        onConfirm={(reason) => { setReviewOpen(false); void edits.save(reason); }}
        changedKeys={changedKeys}
        initialValues={edits.saved}
        formData={edits.values}
        loading={edits.isSaving}
      />

      <Dialog open={nextSection !== null} onOpenChange={(open) => { if (!open) setNextSection(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{hasDraft ? "Unsaved Announcement Draft" : "Unsaved Policy Changes"}</DialogTitle>
            <DialogDescription>
              {hasDraft
                ? "Your announcement has not been sent. Moving to another section will discard it."
                : "Moving to another section will discard your unsaved changes."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNextSection(null)}>Cancel</Button>
            <Button variant="destructive" onClick={discardAndMove}>Discard &amp; Move</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
