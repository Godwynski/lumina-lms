"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { recordSignOut } from "@/lib/actions/sign-out";

export function useLogout() {
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [supabase] = useState(() => createClient());

  const logout = async () => {
    try {
      setIsLoggingOut(true);
      
      // A failed audit entry must not keep anyone signed in.
      await recordSignOut().catch(() => {});

      // Sign out from Supabase
      await supabase.auth.signOut();
      
      // Brief delay to allow the state to propagate
      // and for the user to see the "Logging out..." indicator
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Use window.location.href for a clean redirected state
      // This is often more reliable than router.push when session state 
      // is being cleared across the whole app.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/";
    } catch (error) {
      console.error("Error during logout:", error);
      setIsLoggingOut(false);
    }
  };

  return { logout, isLoggingOut };
}
