"use client";

import { UserCheck, Shield } from "lucide-react";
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
      <div className="w-full [container-type:inline-size]">
        <div className="grid w-full grid-cols-1 gap-6 pb-12 lg:[@container(min-width:42rem)]:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-6 rounded-2xl border border-border/60 bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:p-6 lg:[@container(min-width:42rem)]:col-span-4 lg:[@container(min-width:42rem)]:flex-col lg:[@container(min-width:42rem)]:items-stretch">
            <AvatarManager
              initialAvatarUrl={initialProfile.avatar_url}
              fullName={initialProfile.full_name}
            />

            <div className="flex min-w-0 flex-1 flex-col gap-5 border-t border-border/50 pt-6 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0 lg:[@container(min-width:42rem)]:border-l-0 lg:[@container(min-width:42rem)]:border-t lg:[@container(min-width:42rem)]:pl-0 lg:[@container(min-width:42rem)]:pt-6">
              <div className="flex items-start gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background shadow-sm">
                  <UserCheck className="h-5 w-5 text-primary" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-foreground">Current Membership</h2>
                  <p className="text-xs font-medium text-muted-foreground mt-0.5">
                    {getRoleLabel(role)}
                  </p>
                  {initialProfile.department && (
                    <p className="text-xs text-muted-foreground mt-0.5 break-words">
                      {initialProfile.department}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background shadow-sm">
                  <Shield className="h-5 w-5 text-primary" aria-hidden="true" />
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

          <div className="flex min-w-0 flex-col rounded-2xl border border-border/60 bg-card p-5 shadow-sm sm:p-6 lg:[@container(min-width:42rem)]:col-span-8">
            <PersonalInfoForm
              role={role}
              initialProfile={initialProfile}
              addressValue={initialProfile.address || ""}
              phoneValue={initialProfile.phone || ""}
              departmentValue={initialProfile.department || ""}
            />
          </div>
        </div>
      </div>
  );
}
