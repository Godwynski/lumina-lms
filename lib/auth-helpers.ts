import { createClient } from './supabase/server';
import { cache } from 'react';
import type { User } from '@supabase/supabase-js';
import { ProfileData, UserRole, UserPermissions } from './types';
export type { UserRole, UserPermissions };


export const normalizeUserRole = (value: unknown): UserRole | null => {
  if (typeof value !== 'string') return null;
  const role = value.trim().toLowerCase();
  
  if (role === 'student') return 'patron';
  if (role === 'student_assistant') return 'library_staff';
  if (role === 'super_admin' || role === 'librarian' || role === 'library_staff' || role === 'patron') {
    return role as UserRole;
  }
  return null;
};

type Claims = { sub: string; email?: string; phone?: string; app_metadata?: object; user_metadata?: object; aud?: string | string[]; role?: string; is_anonymous?: boolean };

/** The parts of the Supabase User the app reads (id, email, metadata), from verified token claims. */
export function userFromClaims(claims: Claims): User {
  return {
    id: claims.sub,
    email: claims.email,
    phone: claims.phone,
    app_metadata: (claims.app_metadata ?? {}) as User['app_metadata'],
    user_metadata: (claims.user_metadata ?? {}) as User['user_metadata'],
    aud: (Array.isArray(claims.aud) ? claims.aud[0] : claims.aud) ?? 'authenticated',
    role: claims.role,
    is_anonymous: claims.is_anonymous,
    created_at: '',
  };
}

const getAuthSession = cache(async () => {
  try {
    const supabase = await createClient();
    // getClaims() verifies the session token's signature locally (asymmetric signing keys), instead of
    // a round trip to Supabase Auth on every render, refresh and server action. Account status is still
    // read from profiles below, so blocked accounts are stopped on the next request.
    const { data, error: claimsError } = await supabase.auth.getClaims();

    // Missing, expired or invalid token: treat the visitor as unauthenticated.
    if (claimsError || !data?.claims?.sub) return null;

    return { supabase, user: userFromClaims(data.claims) };
  } catch {
    return null;
  }
});

const getProfileRow = cache(async (
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
) => {
  try {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (profileError || !profile) return null;
    return profile;
  } catch {
    return null;
  }
});

/**
 * Returns the currently authenticated user's profile and role.
 * Wrapped in React cache() for request-level memoization.
 * 
 * Resilient against invalid or expired refresh tokens (AuthApiError 400 refresh_token_not_found):
 * returns null cleanly without throwing unhandled exceptions to server runtimes.
 */
export const getMe = cache(async () => {
  try {
    const session = await getAuthSession();
    if (!session) return null;

    const { supabase, user } = session;

    // Faster path: Get role from metadata if available
    const metadataRole = normalizeUserRole(user.app_metadata?.role);

    const profile = await getProfileRow(supabase, user.id);
    if (!profile) return null;

    const role = normalizeUserRole(profile.role) || metadataRole || 'patron';

    return {
      user,
      profile: profile as unknown as ProfileData & { 
        id: string; 
        email: string | null; 
        role: string; 
        status: string;
        permissions: UserPermissions | null;
      },
      role: role as UserRole,
      isStaff: ['super_admin', 'librarian', 'library_staff'].includes(role),
      isAdmin: role === 'super_admin',
      isDeactivatedSA: role === 'library_staff' && profile.status?.toUpperCase() !== 'ACTIVE',
      hasPermission: (permission: keyof UserPermissions) => {
        if (role === 'super_admin' || role === 'librarian') return true;
        const perms = (profile.permissions as UserPermissions | null);
        return !!perms?.[permission];
      },
      supabase
    };
  } catch {
    // Intercept any thrown AuthApiError, network issues, or unexpected exceptions.
    // Invalid/expired refresh tokens indicate an unauthenticated guest/expired session,
    // so return null cleanly without throwing unhandled exceptions.
    return null;
  }
});

/**
 * Returns the currently authenticated user's UI preferences.
 * Wrapped in React cache() for request-level memoization.
 */
export const getPreferences = cache(async () => {
  try {
    const session = await getAuthSession();
    if (!session) return {};

    const { supabase, user } = session;
    const [profile, prefsResult] = await Promise.all([
      getProfileRow(supabase, user.id),
      supabase
        .from('ui_preferences')
        .select('preferences')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    if (!profile) return {};

    const { data, error } = prefsResult;

    if (error) {
      console.error('[AUTH-HELPERS] Failed to fetch preferences:', error.message);
      return {};
    }

    return (data?.preferences as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
});

/**
 * Returns the role for the currently authenticated user.
 */
export const getUserRole = cache(async () => {
  const me = await getMe();
  return me?.role ?? null;
});

/**
 * Asserts that the current user has one of the required roles.
 * Throws an error if not authorized. Useful for Server Actions.
 */
export async function assertRole(allowedRoles: UserRole[]) {
  const me = await getMe();
  
  if (!me) {
    throw new Error('Unauthorized');
  }

  if (!allowedRoles.includes(me.role)) {
    throw new Error('Forbidden');
  }

  const isStaffOnly = !allowedRoles.includes('patron');
  if (isStaffOnly && me.profile.status?.toUpperCase() !== 'ACTIVE') {
    throw new Error('Forbidden');
  }

  return me;
}

