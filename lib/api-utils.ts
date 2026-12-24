import { NextResponse } from 'next/server';
import { getMe } from './auth-helpers';
import { isAccessBlocked } from './auth/permissions';
import { ProfileData, UserPermissions, UserRole } from './types';
import { logger } from './logger';
import { ACCOUNT_BLOCKED_MESSAGE, isAbortError } from './error-utils';
import { SupabaseClient, User } from '@supabase/supabase-js';


/**
 * Standardized success response for API routes.
 */
export function apiSuccess<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, ...data }, { status });
}

/**
 * Standardized error response for API routes.
 */
export function apiError(
  message: string,
  code = "ERROR",
  status = 500,
  details?: unknown
) {
  if (code === "DATABASE_ERROR") {
    console.error("[API DATABASE_ERROR]:", message);
    const safeMessage = "A database error occurred. Please try again.";
    return NextResponse.json(
      { ok: false, message: safeMessage, error: safeMessage, code, details },
      { status }
    );
  }
  // `error` repeats `message` for clients written against the older `{ error }` responses.
  return NextResponse.json({ ok: false, message, error: message, code, details }, { status });
}

interface AuthOptions {
  allowedRoles?: UserRole[];
  /** Library staff need at least one of these. Librarians and super admins have them all. */
  allowedPermissions?: (keyof UserPermissions)[];
}

type AuthRouteContext = { params: Promise<Record<string, string>> };

/**
 * A higher-order function to wrap API route handlers with authentication and role checks.
 * Handles common error cases like 401 Unauthorized and 403 Forbidden.
 */
export function withAuthApi(
  handler: (
    req: Request,
    context: {
      user: User;
      profile: ProfileData & {
        id: string;
        email: string | null;
        role: string;
      };
      role: UserRole;
      supabase: SupabaseClient;
      params: Promise<Record<string, string>>;
    }
  ) => Promise<Response>,
  options: AuthOptions = {}
) {
  function handle(req: Request): Promise<Response>;
  function handle(req: Request, context: AuthRouteContext): Promise<Response>;
  async function handle(req: Request, context: AuthRouteContext = { params: Promise.resolve({}) }) {
    try {
      const me = await getMe();

      if (!me) {
        return apiError("Unauthorized", "UNAUTHORIZED", 401);
      }

      const { user, profile, role, supabase } = me;

      if (isAccessBlocked(profile)) {
        return apiError(ACCOUNT_BLOCKED_MESSAGE, "FORBIDDEN", 403);
      }

      if (options.allowedRoles && !options.allowedRoles.includes(role)) {
        return apiError("Forbidden: Insufficient permissions", "FORBIDDEN", 403);
      }

      if (options.allowedPermissions && !options.allowedPermissions.some(me.hasPermission)) {
        return apiError("Forbidden: Missing required permission for this action", "PERMISSION_DENIED", 403);
      }

      return await handler(req, {
        ...context,
        user,
        profile,
        role,
        supabase,
      });
    } catch (error: unknown) {
      let errorMessage = "Unknown error";
      let errorStack = undefined;

      if (error instanceof Error) {
        errorMessage = error.message;
        errorStack = error.stack;
      } else if (typeof error === "object" && error !== null) {
        // Handle Supabase error objects which have a message property but aren't Error instances
        errorMessage = (error as { message?: string }).message || JSON.stringify(error);
      } else {
        errorMessage = String(error);
      }

      if (isAbortError(error)) {
        // Quietly log aborts as they are expected when users navigate away or connections close
        logger.debug("api", `Request aborted: ${req.url}`);
        return new NextResponse(null, { status: 499 }); // Client Closed Request
      }

      logger.error("api", `Unhandled API error: ${errorMessage}`, {
        url: req.url,
        stack: errorStack,
      });

      return apiError(
        process.env.NODE_ENV === "development"
          ? errorMessage
          : "An internal server error occurred",
        "INTERNAL_SERVER_ERROR",
        500
      );
    }
  }
  return handle;
}
