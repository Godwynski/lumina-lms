"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { useLiveChanges } from "@/components/providers/RealtimeProvider";
import { sendJson } from "@/lib/send-json";
import { type User } from "@supabase/supabase-js";
import { type UserRole, type ProfileData } from "@/lib/types";

type Preferences = Record<string, unknown>;
type LiveProfile = ProfileData & { role?: string; status?: string };

interface PreferencesContextType {
  preferences: Preferences;
  updatePreferences: (newPrefs: Preferences) => Promise<void>;
  role: UserRole | null;
  profile: LiveProfile | null;
}

const PreferencesContext = createContext<PreferencesContextType>({
  preferences: {},
  updatePreferences: async () => {},
  role: null,
  profile: null,
});

/** The signed-in user's role, profile and saved view choices, loaded by the layout and kept live. */
export function PreferencesProvider({
  children,
  initialPreferences = {},
  initialRole = null,
  initialProfile = null,
  user = null,
}: {
  children: React.ReactNode;
  initialPreferences?: Preferences;
  initialRole?: UserRole | null;
  initialProfile?: LiveProfile | null;
  user?: User | null;
}) {
  const [preferences, setPreferences] = useState<Preferences>(initialPreferences);
  const [role, setRole] = useState<UserRole | null>(initialRole);
  const [profile, setProfile] = useState<LiveProfile | null>(initialProfile);

  // A page refresh brings newer values from the server.
  useEffect(() => {
    setRole(initialRole);
    setProfile(initialProfile);
  }, [initialRole, initialProfile]);

  // Live: own profile changes (role, status, permissions) arrive on this user's private topic.
  useLiveChanges(["profiles"], (change) => {
    if (change.op !== "UPDATE" || !user?.id) return;
    const own = change.rows.find((row) => row.id === user.id) as LiveProfile | undefined;
    if (!own || own.role === undefined) return;
    setProfile(own);
    setRole(own.role.toLowerCase() as UserRole);
  });

  // Applied at once; put back if the server does not save it.
  const updatePreferences = async (newPrefs: Preferences) => {
    const previous = preferences;
    setPreferences({ ...previous, ...newPrefs });
    try {
      const saved = await sendJson<{ preferences?: Preferences }>("/api/ui-preferences", "PATCH", newPrefs, "Failed to update preferences");
      if (saved.preferences) setPreferences(saved.preferences);
    } catch (error) {
      console.error("Error updating preferences:", error);
      setPreferences(previous);
    }
  };

  return (
    <PreferencesContext.Provider value={{ preferences, updatePreferences, role, profile }}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  return useContext(PreferencesContext);
}
