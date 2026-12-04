import { z } from "zod";
import { withAuthApi, apiSuccess, apiError } from "@/lib/api-utils";
import { normalizeUserRole, UserRole } from "@/lib/auth-helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { isValidPatronId, PATRON_ID_MESSAGE, UserPatchSchema } from "@/lib/validations/api";
import { mapProfileToUser } from "@/lib/utils/mappers";
import { isValidPhoneNumber, PHONE_NUMBER_MESSAGE } from "@/lib/input-sanitizers";

const MANAGER_ROLES: UserRole[] = ["super_admin", "librarian"];

const UserPermissionsSchema = z
  .object({
    manage_circulation: z.boolean().optional(),
    manage_attendance: z.boolean().optional(),
    view_admin_dashboard: z.boolean().optional(),
    manage_inventory: z.boolean().optional(),
  })
  .strict();

export const PATCH = withAuthApi(
  async (request, { supabase, user, role: requesterRole }) => {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return apiError("Invalid JSON body", "BAD_REQUEST", 400);
    }

    const parseResult = UserPatchSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return apiError(parseResult.error.issues[0]?.message || "Invalid update input", "VALIDATION_ERROR", 400);
    }

    const body = parseResult.data;
    const id = body.id;

    if (body.role !== undefined && !normalizeUserRole(body.role)) {
      return apiError("Invalid role", "VALIDATION_ERROR", 400);
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", id)
      .single();

    if (profileError) {
      return apiError(profileError.message, "DATABASE_ERROR", 400);
    }

    // Librarian Restriction: Cannot target admins
    if (requesterRole === "librarian") {
      if (profile.role === "super_admin") {
        return apiError("Librarians cannot modify admin accounts", "FORBIDDEN", 403);
      }
      if (profile.role === "librarian" && user.id !== id) {
        return apiError("Librarians cannot modify fellow librarian accounts", "FORBIDDEN", 403);
      }
    }

    // There is only one super admin: changing their own role or status would leave none.
    if (requesterRole === "super_admin" && user.id === id) {
      const roleChange = typeof body.role === "string" && normalizeUserRole(body.role) !== profile.role;
      const statusChange = typeof body.status === "string" && body.status.trim().toUpperCase() !== profile.status;
      if (roleChange || statusChange) {
        return apiError("You cannot change your own role or status. Transfer super admin ownership instead.", "FORBIDDEN", 403);
      }
    }

    // Check permissions: Manager roles can edit others, users can edit themselves
    if (requesterRole !== "super_admin" && requesterRole !== "librarian" && user.id !== id) {
      return apiError("Forbidden: Insufficient permissions", "FORBIDDEN", 403);
    }

    const updates: Record<string, unknown> = {};

    const nextName = typeof body.name === "string" ? body.name.trim() : null;
    if (
      nextName &&
      Object.prototype.hasOwnProperty.call(profile, "full_name")
    ) {
      updates.full_name = nextName;
    }

    const nextStudentId = typeof body.student_id === "string" ? body.student_id.trim() : null;
    if (
      body.student_id !== undefined &&
      "student_id" in profile
    ) {
      const savedStudentId = typeof profile.student_id === "string" ? profile.student_id.toUpperCase() : "";
      if (nextStudentId && nextStudentId !== savedStudentId && !isValidPatronId(nextStudentId)) {
        return apiError(PATRON_ID_MESSAGE, "VALIDATION_ERROR", 400);
      }
      updates.student_id = nextStudentId || null;
    }

    const nextEmail =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : null;
    if (nextEmail && Object.prototype.hasOwnProperty.call(profile, "email")) {
      updates.email = nextEmail;
    }

    let transferredOwnership = false;
    const nextRoleInput = body.role as string | undefined;
    if (
      nextRoleInput &&
      Object.prototype.hasOwnProperty.call(profile, "role")
    ) {
      const nextRole = normalizeUserRole(nextRoleInput);
      if (requesterRole === "librarian" && nextRole !== profile.role) {
        return apiError("Librarians are not allowed to assign or change user roles", "FORBIDDEN", 403);
      }
      if (nextRole === "super_admin" && profile.role !== "super_admin") {
        if (requesterRole === "super_admin") {
          const adminClient = createAdminClient();
          const { error: transferError } = await adminClient
            .rpc("transfer_super_admin_ownership", {
              p_current_admin_id: user.id,
              p_new_admin_id: id
            });
          if (transferError) {
            return apiError(transferError.message, "DATABASE_ERROR", 400);
          }
          transferredOwnership = true;
        } else {
          const { count, error: countError } = await supabase
            .from("profiles")
            .select("*", { count: "exact", head: true })
            .eq("role", "super_admin");
          if (!countError && count && count > 0) {
            return apiError("Only one super administrator is allowed in the system.", "SUPER_ADMIN_EXISTS", 400);
          }
        }
      }
      if (!transferredOwnership && nextRole) {
        updates.role = nextRole;
      }
    }

    const nextStatus =
      typeof body.status === "string" ? body.status.trim().toUpperCase() : null;
    if (
      nextStatus &&
      Object.prototype.hasOwnProperty.call(profile, "status")
    ) {
      // Graduated and Deleted are retired: there is no graduation or delete flow. Old rows may keep them.
      if ((nextStatus === "GRADUATED" || nextStatus === "DELETED") && nextStatus !== profile.status) {
        return apiError("This account status is no longer available", "VALIDATION_ERROR", 400);
      }
      if (nextStatus === "ARCHIVED" || nextStatus === "SUSPENDED") {
        if (requesterRole !== "super_admin") {
          return apiError("Only admins can archive or suspend users", "FORBIDDEN", 403);
        }
      }
      updates.status = nextStatus;
    }

    if (
      body.patron_type &&
      Object.prototype.hasOwnProperty.call(profile, "patron_type")
    ) {
      updates.patron_type = body.patron_type;
    }

    const effectivePatronType = body.patron_type ?? profile.patron_type;
    const nextDepartment =
      typeof body.department === "string" ? body.department.trim() : null;
    if (
      body.department !== undefined &&
      Object.prototype.hasOwnProperty.call(profile, "department")
    ) {
      updates.department = nextDepartment || (effectivePatronType === "faculty" ? null : "General");
    }

    if (body.permissions !== undefined) {
      if (requesterRole !== "super_admin") {
        return apiError("Only super administrators can modify user permissions", "FORBIDDEN", 403);
      }
      const parsedPermissions = UserPermissionsSchema.safeParse(body.permissions);
      if (!parsedPermissions.success) {
        return apiError(
          parsedPermissions.error.issues[0]?.message || "Invalid permissions object",
          "VALIDATION_ERROR",
          400
        );
      }
      updates.permissions = parsedPermissions.data;
    }

    const nextAddress = typeof body.address === "string" ? body.address.trim() : null;
    if (body.address !== undefined && "address" in profile) {
      updates.address = nextAddress || null;
    }

    const nextPhone = typeof body.phone === "string" ? body.phone.trim() : null;
    if (body.phone !== undefined && "phone" in profile) {
      // A new number must be a mobile number; an older saved number can stay while other fields change.
      if (nextPhone && nextPhone !== profile.phone && !isValidPhoneNumber(nextPhone)) {
        return apiError(PHONE_NUMBER_MESSAGE, "VALIDATION_ERROR", 400);
      }
      updates.phone = nextPhone || null;
    }

    if (Object.keys(updates).length === 0) {
      return apiSuccess({
        user: mapProfileToUser((transferredOwnership ? { ...profile, role: "super_admin" } : profile) as Record<string, unknown>),
      });
    }

    const admin = createAdminClient();

    const { data: rpcUpdated, error: updateError } = await admin.rpc("admin_update_profile", {
      p_actor_id: user.id,
      p_target_id: id,
      p_updates: updates,
    });

    if (updateError) {
      if ((updateError as { code?: string }).code === "23505" && /student_id/i.test(updateError.message ?? "")) {
        return apiError("That patron ID is already used by another account.", "DUPLICATE_PATRON_ID", 409);
      }
      return apiError(updateError.message, "DATABASE_ERROR", 400);
    }

    const updated = Array.isArray(rpcUpdated) ? rpcUpdated[0] : rpcUpdated;

    return apiSuccess({
      user: mapProfileToUser((updated ?? profile) as Record<string, unknown>),
    });
  },
  { allowedRoles: MANAGER_ROLES }
);

