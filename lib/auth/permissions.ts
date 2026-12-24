export type Role = "patron" | "library_staff" | "librarian" | "super_admin" | null;

export interface Profile {
  full_name?: string | null;
  avatar_url?: string | null;
  status?: string;
  onboarding_completed?: boolean | null;
  role?: string | null;
  permissions?: {
    manage_circulation?: boolean;
    manage_attendance?: boolean;
    view_admin_dashboard?: boolean;
    manage_inventory?: boolean;
  } | null;
}

export const ROLE_RANKS: Record<Exclude<Role, null>, number> = {
  patron: 1,
  library_staff: 2,
  librarian: 3,
  super_admin: 4,
};

/** A Librarian or Super Admin. */
export const isManager = (role?: string | null) => role === "super_admin" || role === "librarian";

/** The lowest role that may use something, and the permission a Student Assistant also needs for it. */
export type AccessRule = {
  minRole?: Exclude<Role, null>;
  permissionKey?: keyof NonNullable<Profile["permissions"]>;
};

export function hasPermission(role: Role, { minRole, permissionKey }: AccessRule, profile?: Profile | null): boolean {
  if (!role || (minRole && ROLE_RANKS[role] < ROLE_RANKS[minRole])) return false;
  if (isManager(role)) return true;
  if (permissionKey && !profile?.permissions?.[permissionKey]) return false;
  // A deactivated Student Assistant keeps only what every patron has.
  return role !== "library_staff" || isStaff(role, profile) || (minRole === "patron" && !permissionKey);
}

export function isStaff(role: Role, profile?: Profile | null): boolean {
  return isManager(role) || (role === "library_staff" && profile?.status?.toUpperCase() === "ACTIVE");
}

// Only ACTIVE accounts may use the app. The schema also allows PENDING, INACTIVE, SUSPENDED,
// GRADUATED, DELETED and ARCHIVED, and every one of them is blocked. A missing status is not blocked.
export function isAccessBlocked(profile?: Profile | null): boolean {
  const status = profile?.status?.trim().toUpperCase();
  return !!status && status !== "ACTIVE";
}

// An approved (ACTIVE) patron who never completed the profile form goes through onboarding first.
export function needsOnboarding(role: Role, profile?: Profile | null): boolean {
  return (
    role === "patron" &&
    profile?.status?.trim().toUpperCase() === "ACTIVE" &&
    profile.onboarding_completed === false
  );
}