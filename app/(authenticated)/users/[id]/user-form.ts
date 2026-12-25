import type { User } from "@/lib/types";

/** The account fields staff can edit. */
export function profileForm(user: User) {
  return {
    name: user.name || "",
    role: user.role,
    patron_type: user.patron_type || "student",
    status: user.status,
    department: user.department || "",
    student_id: user.student_id || "",
    address: user.address || "",
    phone: user.phone || "",
    permissions: user.permissions || {},
  };
}

export type ProfileForm = ReturnType<typeof profileForm>;

const formKeys = ["name", "role", "patron_type", "status", "department", "student_id", "address", "phone", "permissions"] as const;

/** Compares one field the way the server saves it, so spacing or letter case alone is not a change. */
export function sameField(key: keyof ProfileForm, left: ProfileForm, right: ProfileForm) {
  if (key === "permissions") {
    return [...new Set([...Object.keys(left.permissions), ...Object.keys(right.permissions)])]
      .every(permission => !!left.permissions[permission] === !!right.permissions[permission]);
  }
  const normalize = (value: string) => key === "status" ? value.trim().toUpperCase() : key === "department" ? value.trim() || "General" : value.trim();
  return normalize(left[key]) === normalize(right[key]);
}

const FIELD_NAMES: Record<keyof ProfileForm, string> = {
  name: "Display name", role: "System role", patron_type: "Patron type", status: "Account status", department: "Department / Program",
  student_id: "Institutional ID", address: "Home address", phone: "Phone number", permissions: "Permissions",
};

/** The names of the fields that differ, as the save bar lists them. */
export const changedFields = (left: ProfileForm, right: ProfileForm) =>
  formKeys.filter(key => !sameField(key, left, right)).map(key => FIELD_NAMES[key]);

/** Takes newly saved values, except in the fields edited since `before`. */
export function keepEdits(current: ProfileForm, before: ProfileForm, saved: ProfileForm) {
  return Object.fromEntries(formKeys.map(key => [key, sameField(key, current, before) ? saved[key] : current[key]])) as ProfileForm;
}

/** The request body for saving these values. Only the super admin may send permissions. */
export function profilePatch(form: ProfileForm, withPermissions: boolean) {
  const department = form.department.trim();
  return {
    name: form.name.trim(),
    role: form.role,
    patron_type: form.patron_type,
    status: form.status.trim().toUpperCase(),
    department: department || (form.patron_type === "faculty" ? null : "General"),
    student_id: form.student_id.trim(),
    address: form.address.trim(),
    phone: form.phone.trim(),
    ...(withPermissions ? { permissions: form.permissions } : {}),
  };
}
