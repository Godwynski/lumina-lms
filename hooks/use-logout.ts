"use client";

import { useState } from "react";
import { toast } from "sonner";
import { loadClient } from "@/lib/supabase/lazy-client";
import { recordSignOut } from "@/lib/actions/sign-out";

export function useLogout() {
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const logout = async () => {
    try {
      setIsLoggingOut(true);

      // A failed audit entry must not keep anyone signed in.
      await recordSignOut().catch(() => {});

      // Offline, this comes back as an error while the session is still there.
      const { error } = await (await loadClient()).auth.signOut();
      if (error) throw error;

      // A full page load drops everything the signed-in session left in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/";
    } catch (error) {
      console.error("Error during logout:", error);
      toast.error("Could not log out. Please try again.");
      setIsLoggingOut(false);
    }
  };

  return { logout, isLoggingOut };
}
