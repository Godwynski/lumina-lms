"use client";

import React, { createContext, useEffect, useState, useCallback, useRef, useContext } from "react";
import { isAbortError } from "@/lib/error-utils";
import { useLiveChanges } from "@/components/providers/RealtimeProvider";
import { type User } from "@supabase/supabase-js";
import { type UserRole, type ProfileData } from "@/lib/types";

type Preferences = Record<string, unknown>;

interface PreferencesContextType {
  preferences: Preferences;
  loading: boolean;
  updatePreferences: (newPrefs: Preferences) => Promise<void>;
  refreshPreferences: () => Promise<void>;
  role: UserRole | null;
  profile: (ProfileData & { role?: string; status?: string }) | null;
  currentMode: "staff" | "student";
}

const PreferencesContext = createContext<PreferencesContextType | undefined>(undefined);

export function PreferencesProvider({ 
  children,
  initialPreferences = {},
  initialRole = null,
  initialProfile = null,
  user = null,
}: { 
  children: React.ReactNode;
  initialPreferences?: Preferences | Promise<Preferences>;
  initialRole?: UserRole | null;
  initialProfile?: (ProfileData & { role?: string; status?: string }) | null;
  user?: User | null;
}) {
  const isPromise = initialPreferences instanceof Promise;
  const resolvedRef = useRef(false);

  const [preferences, setPreferences] = useState<Preferences>(
    isPromise ? {} : (initialPreferences as Preferences)
  );
  const [loading, setLoading] = useState(
    isPromise || 
    !initialPreferences || 
    Object.keys(initialPreferences as Preferences).length === 0
  );

  // Unified role and profile states, listening in real-time
  const [role, setRole] = useState<UserRole | null>(initialRole);
  const [profile, setProfile] = useState<(ProfileData & { role?: string; status?: string }) | null>(initialProfile);

  // Sync initial state if props change on mount
  useEffect(() => {
    setRole(initialRole);
    setProfile(initialProfile);
  }, [initialRole, initialProfile]);

  const fetchPreferences = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/ui-preferences", { signal });
      if (response.ok) {
        const data = await response.json();
        setPreferences(data.preferences || {});
      }
    } catch (error: unknown) {
      if (isAbortError(error)) return;
      console.error("Failed to fetch UI preferences:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (resolvedRef.current) return;

    const isThenable = initialPreferences && 
      (initialPreferences instanceof Promise || typeof (initialPreferences as Record<string, unknown>).then === 'function');

    if (isThenable) {
      resolvedRef.current = true;
      Promise.resolve(initialPreferences as Promise<Preferences>)
        .then((resolved) => {
          if (resolved && Object.keys(resolved).length > 0) {
            setPreferences(resolved);
            setLoading(false);
          } else {
            fetchPreferences();
          }
        })
        .catch((err) => {
          console.error("[PREFERENCES-PROVIDER] Promise hydration failed:", err);
          fetchPreferences();
        });
      return;
    }

    if (initialPreferences && Object.keys(initialPreferences as Preferences).length > 0) {
      resolvedRef.current = true;
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    resolvedRef.current = true;
    fetchPreferences(controller.signal);
    return () => controller.abort();
  }, [fetchPreferences, initialPreferences]);

  // Live: own profile changes (role, status, permissions) arrive on this user's private topic.
  useLiveChanges(["profiles"], (change) => {
    if (change.op !== "UPDATE" || !user?.id) return;
    const own = change.rows.find((row) => row.id === user.id) as (ProfileData & { role?: string; status?: string }) | undefined;
    if (!own || own.role === undefined) return;
    setProfile(own);
    setRole(own.role.toLowerCase() as UserRole);
  });

  const updatePreferences = async (newPrefs: Preferences) => {
    setPreferences(prev => ({ ...prev, ...newPrefs }));

    try {
      const response = await fetch("/api/ui-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newPrefs),
      });

      if (!response.ok) {
        throw new Error("Failed to update preferences");
      }

      const data = await response.json();
      if (data?.preferences) {
        setPreferences(data.preferences);
      }
    } catch (error) {
      console.error("Error updating preferences:", error);
      fetchPreferences();
    }
  };

  // Centrally calculated view mode (staff or student)
  const isDeactivatedSA = role === "library_staff" && profile?.status?.toUpperCase() !== "ACTIVE";
  const hasAnyPermission = role === "library_staff"
    ? !!(profile?.permissions?.manage_circulation || profile?.permissions?.manage_attendance || profile?.permissions?.view_admin_dashboard || profile?.permissions?.manage_inventory)
    : true;

  const currentMode: "staff" | "student" = (isDeactivatedSA || (role === "library_staff" && !hasAnyPermission))
    ? "student" 
    : (role === "super_admin" || role === "librarian" || role === "library_staff")
      ? "staff"
      : "student";

  return (
    <PreferencesContext.Provider
      value={{
        preferences,
        loading,
        updatePreferences,
        refreshPreferences: fetchPreferences,
        role,
        profile,
        currentMode,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

const fallbackContext: PreferencesContextType = {
  preferences: {},
  loading: false,
  updatePreferences: async () => {},
  refreshPreferences: async () => {},
  role: null,
  profile: null,
  currentMode: "student",
};

export function usePreferences() {
  const context = useContext(PreferencesContext);
  return context ?? fallbackContext;
}


