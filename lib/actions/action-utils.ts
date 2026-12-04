import { logger } from "../logger";
import { getMe, UserRole, UserPermissions } from "../auth-helpers";
import { ProfileData } from "../types";
import { logAuditActivity, AuditEntityType } from "../audit";
import { ZodError, ZodSchema, ZodIssue } from "zod";
import { SupabaseClient } from "@supabase/supabase-js";

/**
 * Standard response type for all Server Actions.
 * Ensures consistent handling on the client side.
 */
type ActionResult<T> = 
  | { success: true; data: T; error?: never }
  | { success: false; data?: never; error: string; validationErrors?: Record<string, string[]> };

/**
 * Handlers can optionally return metadata for auditing.
 */
type AuditMetadata = {
  reason?: string;
  details?: Record<string, unknown>;
  oldValue?: unknown;
  newValue?: unknown;
  entityId?: string | null;
  /** Overrides the action name for this result. */
  action?: string;
  /** The database trigger already wrote the entry with the change. */
  recorded?: boolean;
};

type SafeActionOptions = {
  /** The audit action name (e.g., 'create_book'). If provided, an audit log will be created. */
  auditAction?: string;
  /** The entity type being audited (e.g., 'book'). Required if auditAction is provided. */
  auditEntity?: string;
  /** Whether this action requires a specific role. */
  allowedRoles?: UserRole[];
  /** Optional: Required permissions for library_staffs. 
   * If provided, an SA must have at least one of these permissions.
   * Admins and Librarians bypass this check.
   */
  allowedPermissions?: string[];
};

/**
 * Higher-order function to create a standardized Server Action.
 * Handles auth, error mapping, and logging centrally.
 */
export function createSafeAction<TInput, TOutput>(
  schema: ZodSchema<TInput> | null,
  handler: (
    input: TInput, 
    context: { userId: string; supabase: SupabaseClient; profile: ProfileData; role: UserRole }
  ) => Promise<TOutput | [TOutput, AuditMetadata]>,
  options: SafeActionOptions = {}
) {
  return async (input: unknown): Promise<ActionResult<TOutput>> => {
    try {
      // 1. Auth Check
      const me = await getMe();
      if (!me) {
        return { success: false, error: "Authentication required" };
      }

      if (options.allowedRoles && !options.allowedRoles.includes(me.role)) {
        return { success: false, error: "Unauthorized access" };
      }

      // Permission check for staff roles (excluding student role if allowed)
      const isStaffOnlyAction = options.allowedRoles && !options.allowedRoles.includes('patron');
      const isStaffRole = me.role === 'super_admin' || me.role === 'librarian' || me.role === 'library_staff';
      const isInactiveStaff = isStaffRole && me.profile?.status?.toUpperCase() !== 'ACTIVE';

      if (isStaffOnlyAction && (me.isDeactivatedSA || isInactiveStaff)) {
        return { success: false, error: "Access denied: Staff account is currently deactivated." };
      }

      if (options.allowedPermissions) {
        const hasPermission = options.allowedPermissions.some(p => me.hasPermission(p as keyof UserPermissions));
        if (!hasPermission) {
          return { success: false, error: "Access denied: Missing required permission." };
        }
      }

      // 2. Validation
      let validatedInput: TInput;
      if (schema) {
        const result = schema.safeParse(input);
        if (!result.success) {
          const validationErrors: Record<string, string[]> = {};
          result.error.issues.forEach((err: ZodIssue) => {
            const path = err.path.join(".");
            if (!validationErrors[path]) validationErrors[path] = [];
            validationErrors[path].push(err.message);
          });
          return { success: false, error: "Validation failed", validationErrors };
        }
        validatedInput = result.data;
      } else {
        validatedInput = input as TInput;
      }

      // 3. Execution
      const result = await handler(validatedInput, { 
        userId: me.user.id, 
        supabase: me.supabase,
        profile: me.profile,
        role: me.role
      });

      let data: TOutput;
      let auditMeta: AuditMetadata | undefined;

      if (Array.isArray(result) && result.length === 2) {
        [data, auditMeta] = result;
      } else {
        data = result as TOutput;
      }

      // 4. Audit Logging (Optional)
      if (options.auditAction && options.auditEntity && !auditMeta?.recorded) {
        // audit_logs.entity_id is a uuid, so "no id" must be null.
        const entityId = auditMeta?.entityId === null
          ? null
          : auditMeta?.entityId || ((data as Record<string, unknown> | null)?.id as string | undefined) || null;
        
        await logAuditActivity(
          me.user.id,
          options.auditEntity as AuditEntityType,
          entityId,
          auditMeta?.action ?? options.auditAction,
          auditMeta?.reason || `Action ${options.auditAction} performed on ${options.auditEntity}`,
          auditMeta?.details || null,
          auditMeta?.oldValue || null,
          auditMeta?.newValue || null
        );
      }

      return { success: true, data };

    } catch (error: unknown) {
      const err = error as Error;
      logger.error("action-utils", "Server action failed", { error: err?.message ?? String(error), stack: err?.stack });
      
      if (err instanceof ZodError) {
          return { success: false, error: "Input validation error" };
      }

      // A malformed record ID reaches Postgres as text it cannot read as a uuid.
      if (/invalid input syntax for type uuid/i.test(err?.message ?? "")) {
        return { success: false, error: "That record could not be found. Refresh the page and try again." };
      }

      return { 
        success: false, 
        error: err?.message || "An unexpected error occurred. Please try again." 
      };
    }
  };
}
