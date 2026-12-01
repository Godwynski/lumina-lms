"use client";

import { UserCheck, Shield } from "lucide-react";
import { Section } from "../SettingsShared";
import { AvatarManager } from "../profile/AvatarManager";
import { PersonalInfoForm } from "../profile/PersonalInfoForm";
import { getRoleLabel } from "@/components/common/RoleBadge";

interface ProfileSectionProps {
  role: string;
  initialProfile: {
    full_name: string | null;
    avatar_url: string | null;
    address: string | null;
    phone: string | null;
    department: string | null;
    patron_type?: string | null;
    status: string;
    student_id: string | null;
    email: string | null;
  };
}

export function ProfileSection({ role, initialProfile }: ProfileSectionProps) {
  return (
    <div className="w-full pb-12 space-y-6">
      <Section>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
          {/* Profile Section Content */}
          <div className="xl:col-span-8 flex flex-col gap-6 md:flex-row md:items-start bg-card border border-border/60 p-5 sm:p-6 lg:p-8 rounded-2xl shadow-xs min-w-0 relative overflow-hidden">
            <AvatarManager
              initialAvatarUrl={initialProfile.avatar_url}
              fullName={initialProfile.full_name}
            />

            <PersonalInfoForm
              role={role}
              initialProfile={initialProfile}
              addressValue={initialProfile.address || ""}
              phoneValue={initialProfile.phone || ""}
              departmentValue={initialProfile.department || ""}
            />
          </div>

          <div className="xl:col-span-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
            <div className="flex items-start justify-between rounded-xl border border-border/60 bg-card p-5 transition-colors hover:bg-muted/20">
              <div className="flex items-start gap-4 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background shadow-xs">
                  <UserCheck className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">Current Membership</p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {getRoleLabel(role)}
                  </p>
                  {initialProfile.department && (
                    <p className="text-xs text-muted-foreground/80 mt-0.5 truncate">
                      {initialProfile.department}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-start justify-between rounded-xl border border-border/60 bg-card p-5 transition-colors hover:bg-muted/20">
              <div className="flex items-start gap-4 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background shadow-xs">
                  <Shield className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-foreground">Account Access</h2>
                  <p className="text-xs font-medium text-muted-foreground leading-relaxed mt-0.5">
                    {role === "patron"
                      ? "Your account credentials are managed by the school system. Contact the administrator for security concerns."
                      : "Your account credentials and access permissions are managed by the system. Contact an administrator if you need changes."}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}
