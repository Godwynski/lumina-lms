"use client";

import { useState, useEffect, useRef, useCallback, startTransition, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle, Archive, Building, Calendar, CheckCircle2, Key, MapPin, Phone, Shield, UserCheck, User as UserIcon,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { FieldGroup } from "@/components/common/FieldGroup";
import { EmailText } from "@/components/common/EmailText";
import { ROLE_LABELS, getRoleLabel } from "@/components/common/RoleBadge";
import { NavigationGuard } from "@/components/layout/NavigationGuard";
import { rowsHave, useLiveRefresh } from "@/components/providers/RealtimeProvider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UserBorrowingHistorySection, type UserBorrowingHistoryData } from "@/components/users/UserBorrowingHistorySection";
import { isValidPhoneNumber, PHONE_INPUT_MAX_LENGTH, PHONE_NUMBER_MESSAGE, sanitizePhoneInput } from "@/lib/input-sanitizers";
import type { User } from "@/lib/types";
import { bustAvatarCache } from "@/lib/utils/avatar-cache";
import { ArchiveDialog, OtherInformationDialog, PermissionsDialog, VerifyDialog } from "./UserDialogs";
import { errorText } from "@/lib/action-error";
import { focusField } from "@/lib/focus-field";
import { changedFields, keepEdits, profileForm, profilePatch, sameField, type ProfileForm } from "./user-form";

type Option = { id: string; label: string; icon: LucideIcon; disabled?: boolean };

function IconSelect({ label, value, options, disabled, onChange }: {
  label: string;
  value: string;
  options: Option[];
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <FieldGroup label={label}>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger wrap className="w-full rounded-lg"><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id} disabled={option.disabled}>
              <div className="flex items-center gap-2">
                <option.icon className="h-3.5 w-3.5 text-muted-foreground" />
                <span>{option.label}</span>
              </div>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldGroup>
  );
}

function IconInput({ label, icon: Icon, error, ...input }: { label: string; icon: LucideIcon; error?: string } & ComponentProps<typeof Input>) {
  return (
    <FieldGroup label={label} htmlFor={input.id} error={error}>
      <div className="relative">
        <Icon className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-9" autoComplete="off" aria-invalid={error ? true : undefined} {...input} />
      </div>
    </FieldGroup>
  );
}

export function UserDetailClient({
  initialUser,
  currentRole,
  initialHistory,
}: {
  initialUser: User;
  currentRole: string;
  initialHistory?: UserBorrowingHistoryData;
}) {
  const router = useRouter();
  const [user, setUser] = useState<User>(initialUser);
  const [form, setForm] = useState(() => profileForm(initialUser));
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [dialog, setDialog] = useState<"permissions" | "verify" | "other" | "archive" | null>(null);

  const savedUser = useRef(initialUser);
  const receiveUser = useCallback((next: User, submitted?: ProfileForm) => {
    const before = submitted ?? profileForm(savedUser.current);
    const isOtherUser = savedUser.current.id !== next.id;
    savedUser.current = next;
    setUser(next);
    setForm(current => isOtherUser ? profileForm(next) : keepEdits(current, before, profileForm(next)));
  }, []);

  useEffect(() => { receiveUser(initialUser); }, [initialUser, receiveUser]);

  // Live: this account's profile, borrows and card. The refreshed initialUser flows back through receiveUser.
  useLiveRefresh(['profiles', 'borrowing_records', 'library_cards'], (change) =>
    rowsHave(change, change.table === 'profiles' ? 'id' : 'user_id', initialUser.id));

  const isAdmin = currentRole === "super_admin";
  const isLibrarian = currentRole === "librarian";
  const isReadOnly = isLibrarian && (initialUser.role === "super_admin" || initialUser.role === "librarian");
  const savedForm = profileForm(user);
  const changes = changedFields(form, savedForm);
  const isDirty = changes.length > 0;

  const change = (fields: Partial<ProfileForm>) => {
    setErrors({});
    setForm(current => ({ ...current, ...fields }));
  };
  /** Says what to correct under the field, and moves there. */
  const refuse = (field: "name" | "phone", message: string) => {
    setErrors({ [field]: message });
    setDialog(null);
  };
  // After the render, once a closing dialog no longer holds the focus.
  useEffect(() => {
    const [field] = Object.keys(errors);
    if (field) focusField(document.getElementById(`user-${field}`));
  }, [errors]);

  /** Saves `values`, with `status` in place of theirs when given. */
  async function save(values: ProfileForm, done: string, status = values.status) {
    if (isSaving) return;
    if (!values.name.trim()) {
      refuse("name", "Display name is required.");
      return;
    }
    // Only a changed number is checked, so an older saved number does not block other edits.
    if (values.phone && !sameField("phone", values, savedForm) && !isValidPhoneNumber(values.phone)) {
      refuse("phone", PHONE_NUMBER_MESSAGE);
      return;
    }
    setIsSaving(true);
    try {
      const response = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: user.id, ...profilePatch({ ...values, status }, isAdmin) }),
      });
      const result = await response.json();
      if (!result.ok) throw new Error(result.message || "Failed to update profile");

      receiveUser({ ...user, ...result.user, library_card: user.library_card }, values);
      setDialog(null);
      toast.success(done);
      startTransition(() => router.refresh());
    } catch (err) {
      toast.error(errorText(err, "Failed to update profile"));
    } finally {
      setIsSaving(false);
    }
  }

  const statusOptions: Option[] = [
    { id: "ACTIVE", label: "Active", icon: CheckCircle2 },
    { id: "PENDING", label: "Pending", icon: Calendar },
    { id: "INACTIVE", label: "Inactive", icon: AlertCircle },
    { id: "SUSPENDED", label: "Suspended", icon: AlertCircle, disabled: !isAdmin },
    { id: "ARCHIVED", label: "Archived", icon: Archive, disabled: !isAdmin },
  ];
  // Graduated/Deleted are retired; show one only so an old account still displays its current value.
  const legacyStatus = ({ GRADUATED: "Graduated", DELETED: "Deleted" } as Record<string, string>)[initialUser.status ?? ""];
  if (legacyStatus) statusOptions.push({ id: initialUser.status, label: legacyStatus, icon: Archive, disabled: true });

  const roleOptions: Option[] = [
    ...(isAdmin ? [{ id: "super_admin", label: ROLE_LABELS.super_admin, icon: Shield }] : []),
    { id: "librarian", label: ROLE_LABELS.librarian, icon: Building },
    { id: "library_staff", label: ROLE_LABELS.library_staff, icon: UserCheck },
    { id: "patron", label: ROLE_LABELS.patron, icon: UserIcon },
  ];

  const dialogProps = (name: typeof dialog) => ({ open: dialog === name, onOpenChange: (open: boolean) => setDialog(open ? name : null) });

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <NavigationGuard isDirty={isDirty} />
      {!isReadOnly && user.status.toUpperCase() === "PENDING" && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-foreground">Pending identity verification</p>
              <p className="text-xs text-muted-foreground">
                Review this user&apos;s institutional ID and profile details, then approve to activate library access.
              </p>
            </div>
          </div>
          <Button
            type="button"
            onClick={() => setDialog("verify")}
            className="h-9 w-full shrink-0 gap-1.5 bg-emerald-700 text-xs text-white hover:bg-emerald-800 sm:w-auto"
          >
            <CheckCircle2 aria-hidden="true" />
            Verify &amp; Approve
          </Button>
        </div>
      )}

      <section aria-label="User Profile" className="min-w-0">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <div className="flex shrink-0 flex-col items-center gap-4 rounded-xl border border-border/40 bg-muted/20 p-5 lg:w-56">
            <Avatar className="h-24 w-24 rounded-2xl border-2 border-background shadow-lg">
              <AvatarImage src={bustAvatarCache(user.avatarUrl, user.updatedAt)} alt={form.name} className="object-cover" />
              <AvatarFallback className="rounded-2xl bg-muted text-xl font-bold">{form.name.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="w-full space-y-3">
              <div className="px-1 text-center">
                <p className="text-sm font-bold leading-tight text-foreground">{form.name}</p>
                <p className="mt-1 break-words text-[0.6875rem] text-muted-foreground"><EmailText email={user.email} /></p>
              </div>
              <div className="space-y-1.5 pt-1">
                <p className="text-center text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">Institutional ID</p>
                <p className="break-words text-center font-mono text-sm font-bold text-foreground">{user.student_id || "—"}</p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1 text-[0.6875rem] text-muted-foreground">
                <Calendar className="h-3 w-3" />
                <span>Since {user.joined || "N/A"}</span>
              </div>
            </div>
            {(isAdmin || (isLibrarian && initialUser.role !== "super_admin")) && (
              <Link href={`/audit?studentId=${initialUser.id}`} className="tap-area text-sm font-semibold text-primary underline underline-offset-4">View patron records</Link>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-6">
            <div className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(max(9rem,40%),1fr))]">
              <FieldGroup label="Display Name" htmlFor="user-name" error={errors.name}>
                <Input maxLength={120} autoComplete="off" aria-invalid={errors.name ? true : undefined} placeholder="Full name" value={form.name} disabled={isReadOnly} onChange={e => change({ name: e.target.value })} />
              </FieldGroup>
              <IconInput label="Department / Program" icon={Building} maxLength={120} placeholder="e.g. IT, Admin"
                value={form.department} disabled={isReadOnly} onChange={e => change({ department: e.target.value })} />
              <IconInput id="user-phone" error={errors.phone} label="Phone Number" icon={Phone} type="tel" inputMode="numeric" maxLength={PHONE_INPUT_MAX_LENGTH} placeholder="Contact number"
                value={form.phone} disabled={isReadOnly} onChange={e => change({ phone: sanitizePhoneInput(e.target.value) })} />
              <IconInput label="Home Address" icon={MapPin} maxLength={250} placeholder="Street, City"
                value={form.address} disabled={isReadOnly} onChange={e => change({ address: e.target.value })} />
            </div>

            <div className="grid gap-4 border-t border-border/40 pt-2 sm:grid-cols-[repeat(auto-fit,minmax(max(9rem,40%),1fr))]">
              <IconSelect label="System Role" value={form.role} options={roleOptions} disabled={isReadOnly || isLibrarian}
                onChange={role => change({ role: role as User["role"] })} />
              <IconSelect label="Account Status" value={form.status} options={statusOptions} disabled={isReadOnly}
                onChange={status => change({ status })} />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {form.role === "library_staff" && (
                <Button variant="outline" size="sm" className="gap-1.5 font-medium" onClick={() => setDialog("permissions")}>
                  <Key aria-hidden="true" />
                  Manage Assistant Permissions
                </Button>
              )}
              <Button variant="outline" size="sm" className="gap-1.5 font-medium" onClick={() => setDialog("other")}>
                <AlertCircle aria-hidden="true" />
                Other Information
              </Button>
              {isAdmin && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto gap-1.5 font-medium text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setDialog("archive")}
                >
                  <Archive aria-hidden="true" />
                  Archive
                </Button>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="mt-2 flex flex-col justify-between gap-3 rounded-xl border border-primary/10 bg-primary/5 p-4 shadow-sm sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-background shadow-sm sm:flex">
            <UserCheck className="h-4 w-4 text-primary" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-bold text-foreground">{isDirty ? "Unsaved Changes" : "No Unsaved Changes"}</p>
            <p className="break-words text-[0.6875rem] text-muted-foreground">
              {isDirty ? changes.join(", ") : <>
                Role <span className="font-medium text-foreground">{getRoleLabel(form.role)}</span> · Status <span className="font-medium text-foreground">{statusOptions.find(({ id }) => id === form.status)?.label ?? form.status}</span>
              </>}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {isDirty && (
            <Button type="button" variant="ghost" disabled={isSaving} onClick={() => change(savedForm)} className="flex-auto sm:flex-none">Discard</Button>
          )}
          <Button
            onClick={() => void save(form, "Account updated successfully")}
            disabled={isSaving || !isDirty}
            className="flex-auto px-8 font-bold shadow-md sm:flex-none"
          >
            {isSaving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>

      {(isAdmin || isLibrarian) && (
        <UserBorrowingHistorySection key={user.id} userId={user.id} initialHistory={initialHistory} />
      )}

      <PermissionsDialog {...dialogProps("permissions")} permissions={form.permissions} disabled={isReadOnly || !isAdmin}
        onChange={(key, allowed) => setForm(current => ({ ...current, permissions: { ...current.permissions, [key]: allowed } }))} />
      <VerifyDialog {...dialogProps("verify")} form={form} isSaving={isSaving}
        onConfirm={() => void save(form, "Identity verified and account activated!", "ACTIVE")} />
      <OtherInformationDialog {...dialogProps("other")} user={user} />
      {/* Archives the saved account; edits not saved yet stay in the form. */}
      <ArchiveDialog {...dialogProps("archive")} name={user.name} isSaving={isSaving}
        onConfirm={() => void save(savedForm, "Account archived", "ARCHIVED")} />
    </div>
  );
}
