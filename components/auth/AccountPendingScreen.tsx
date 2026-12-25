"use client";

import React, { useRef, useState } from "react";
import { 
  ShieldAlert, 
  MapPin, 
  UserCheck, 
  Clock, 
  ArrowRight,
  LogOut,
  School
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useLogout } from "@/hooks/use-logout";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { focusOnOpen } from "@/lib/focus-field";
import Link from "next/link";
import { Home } from "lucide-react";
import { OnboardingForm } from "./OnboardingForm";


interface AccountPendingScreenProps {
  /** Profile status from the database. A missing value is treated as PENDING. */
  status?: string | null;
  profile: {
    onboarding_completed?: boolean;
    address?: string | null;
    phone?: string | null;
    department?: string | null;
    patron_type?: string | null;
  };
  isStudent: boolean;
}

// Copy for accounts that are blocked outright. PENDING and ACTIVE accounts never get this screen.
const BLOCKED_COPY: Record<string, { title: string; description: string }> = {
  SUSPENDED: { title: "Account Suspended", description: "Your account is suspended, so you cannot borrow or reserve books." },
  INACTIVE: { title: "Account Inactive", description: "Your account is inactive, so you cannot borrow or reserve books." },
  GRADUATED: { title: "Account Graduated", description: "Graduated accounts no longer have access to borrowing or reservations." },
  DELETED: { title: "Account Removed", description: "This account has been removed and can no longer be used." },
  ARCHIVED: { title: "Account Archived", description: "This account is archived and can no longer be used." },
};

export function AccountPendingScreen({ 
  profile, 
  isStudent,
  status
}: AccountPendingScreenProps) {
  const { logout, isLoggingOut } = useLogout();
  const [isEditing, setIsEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  useReturnFocus(isEditing, editButton);
  const accountStatus = (status ?? "PENDING").trim().toUpperCase();
  const isActive = accountStatus === "ACTIVE";

  if (accountStatus !== "PENDING" && !isActive) {
    const copy = BLOCKED_COPY[accountStatus] ?? { title: "Account Unavailable", description: "Your account cannot be used right now." };
    return (
      <div className="min-h-svh flex items-center justify-center p-4 bg-gradient-to-b from-background to-muted/20">
        <Card className="max-w-md w-full border-border shadow-2xl" role="alert">
          <CardHeader className="text-center space-y-4 pb-2">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-destructive/10 flex items-center justify-center">
              <ShieldAlert className="w-8 h-8 text-destructive" />
            </div>
            <div className="space-y-1">
              <CardTitle className="text-2xl font-bold tracking-tight">{copy.title}</CardTitle>
              <CardDescription className="text-base font-medium text-muted-foreground">{copy.description}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground text-center leading-relaxed">
              If you think this is a mistake, visit the Library Circulation Desk and ask a librarian to review your account.
            </p>
          </CardContent>
          <CardFooter className="flex flex-col gap-3 pb-8 px-4 min-[22.5rem]:px-8">
            <Button
              variant="outline"
              className="w-full h-11 rounded-xl font-semibold"
              onClick={() => logout()}
              disabled={isLoggingOut}
            >
              <Home className="mr-2 w-4 h-4" />
              Return to Landing Page
            </Button>
            <Button
              variant="ghost"
              className="w-full text-muted-foreground hover:text-destructive rounded-lg font-medium"
              onClick={() => logout()}
              disabled={isLoggingOut}
            >
              <LogOut className="mr-2 w-4 h-4" />
              {isLoggingOut ? "Signing out..." : "Sign Out"}
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  // An approved patron only needs the profile flag; a pending one also needs the fields staff verify.
  const needsOnboarding = isStudent && (
    !profile?.onboarding_completed || 
    (!isActive && (
      !profile?.address || 
      !profile?.phone || 
      (profile?.patron_type !== "faculty" && !profile?.department)
    ))
  );

  if (needsOnboarding || isEditing) {
    return (
      <div
        ref={isEditing ? focusOnOpen : undefined}
        tabIndex={-1}
        className="min-h-svh flex flex-col items-center justify-center p-4 bg-gradient-to-b from-background to-muted/20 gap-6 outline-none"
      >
        <OnboardingForm initialData={profile} activeAccount={isActive} />
        {isEditing && (
          <Button 
            variant="ghost" 
            onClick={() => setIsEditing(false)}
            className="text-muted-foreground hover:text-foreground transition-colors font-medium"
          >
            Cancel and Return
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-svh flex items-center justify-center p-4 bg-gradient-to-b from-background to-muted/20">
      <Card className="max-w-md w-full border-border shadow-2xl animate-in fade-in zoom-in duration-500">
        <CardHeader className="text-center space-y-4 pb-2">
          <div className="mx-auto w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
            <ShieldAlert className="w-8 h-8 text-primary" />
          </div>
          <div className="space-y-1">
            <CardTitle className="text-2xl font-bold tracking-tight">Activation Required</CardTitle>
            <CardDescription className="text-base font-medium text-muted-foreground">
              Your account is currently pending approval.
            </CardDescription>
          </div>
        </CardHeader>
        
        <CardContent className="space-y-6 px-3 pt-4 min-[22.5rem]:px-6">
          <div className="space-y-4">
            <h4 className="text-[0.6875rem] font-bold uppercase tracking-widest text-muted-foreground text-center px-4">
              How to activate your account
            </h4>
            
            <div className="space-y-3 px-1">
              {[
                {
                  icon: UserCheck,
                  title: "Present your ID",
                  description: "Show your valid School ID to the Librarian for verification."
                },
                {
                  icon: MapPin,
                  title: "Library Desk",
                  description: "Visit the main Library Circulation Desk during school hours."
                },
                {
                  icon: Clock,
                  title: "Instant Activation",
                  description: "Once verified, the librarian will activate your access immediately."
                }
              ].map((step, idx) => (
                <div 
                  key={idx}
                  className="flex gap-3 p-3 min-[22.5rem]:gap-4 min-[22.5rem]:p-4 rounded-xl bg-muted/40 border border-border/50 group transition-all hover:bg-muted hover:border-primary/20"
                >
                  <div className="shrink-0 w-10 h-10 rounded-lg bg-background flex items-center justify-center border group-hover:border-primary/30 transition-colors shadow-sm">
                    <step.icon className="w-5 h-5 text-primary" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-bold text-sm">{step.title}</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {step.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-primary/5 border border-primary/10 flex gap-3 items-start mx-1 shadow-inner">
            <School className="w-5 h-5 text-primary shrink-0 mt-0.5 opacity-70" />
            <p className="text-xs text-primary/70 leading-relaxed font-medium italic">
              &quot;This security measure ensures that library resources are reserved exclusively for active students and faculty members.&quot;
            </p>
          </div>
        </CardContent>

        <CardFooter className="flex flex-col gap-3 pb-8 px-4 min-[22.5rem]:px-8">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(6rem,1fr))] gap-3 w-full">
            <Button 
              variant="outline" 
              className="w-full h-11 rounded-xl group font-semibold shadow-sm"
              onClick={() => window.location.reload()}
            >
              Status
              <ArrowRight className="ml-2 w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </Button>
            <Button 
              ref={editButton}
              variant="outline" 
              className="w-full h-11 rounded-xl group border-primary/20 hover:bg-primary/5 font-semibold shadow-sm transition-all"
              onClick={() => setIsEditing(true)}
            >
              Edit Info
            </Button>
          </div>
          
          <Button 
            asChild
            variant="ghost" 
            className="w-full text-muted-foreground hover:text-foreground rounded-lg font-medium transition-colors"
          >
            <Link href="/">
              <Home className="mr-2 w-4 h-4" />
              Return to Landing Page
            </Link>
          </Button>

          <Button 
            variant="ghost" 
            className="w-full text-muted-foreground hover:text-destructive rounded-lg font-medium transition-colors"
            onClick={() => logout()}
            disabled={isLoggingOut}
          >
            <LogOut className="mr-2 w-4 h-4" />
            {isLoggingOut ? "Signing out..." : "Sign Out"}
          </Button>
        </CardFooter>
      </Card>
      

    </div>
  );
}
