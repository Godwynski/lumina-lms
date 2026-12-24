"use client";

import React, { useState, useEffect } from "react";
import { 
  MapPin, 
  Phone, 
  GraduationCap, 
  ArrowRight,
  Loader2,
  CheckCircle2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { actionErrorMessage } from "@/lib/action-error";
import { getAcademicPrograms, submitOnboarding } from "@/lib/actions/onboarding";
import { toast } from "sonner";
import { useLogout } from "@/hooks/use-logout";
import {
  isValidPhoneNumber,
  PHONE_INPUT_MAX_LENGTH,
  PHONE_NUMBER_MESSAGE,
  sanitizePhoneInput,
} from "@/lib/input-sanitizers";


interface OnboardingFormProps {
  /** True when staff already approved the account, so submitting does not wait for approval. */
  activeAccount?: boolean;
  initialData?: {
    address?: string | null;
    phone?: string | null;
    department?: string | null;
    patron_type?: "student" | "faculty" | string | null;
  };
}

export function OnboardingForm({ initialData, activeAccount = false }: OnboardingFormProps) {
  const { logout, isLoggingOut } = useLogout();
  const [programs, setPrograms] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  
  const [formData, setFormData] = useState({
    address: initialData?.address || "",
    phone: initialData?.phone || "",
    patron_type: (initialData?.patron_type === "faculty" ? "faculty" : "student") as "student" | "faculty",
    department: initialData?.department || ""
  });

  useEffect(() => {
    getAcademicPrograms().then(setPrograms);
  }, []);

  const programOptions =
    formData.department.trim() && !programs.includes(formData.department)
      ? [formData.department, ...programs]
      : programs;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const trimmedAddress = formData.address.trim();
    const cleanedPhone = sanitizePhoneInput(formData.phone);
    if (!trimmedAddress || !cleanedPhone || (formData.patron_type === "student" && !formData.department.trim())) {
      toast.error("Please fill in all required fields");
      return;
    }

    if (!isValidPhoneNumber(cleanedPhone)) {
      toast.error(PHONE_NUMBER_MESSAGE);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitOnboarding({
        address: trimmedAddress,
        phone: cleanedPhone,
        patron_type: formData.patron_type,
        department: formData.patron_type === "faculty" ? undefined : formData.department,
      });
      if (!result.success) {
        toast.error(actionErrorMessage(result));
        return;
      }
      setIsSuccess(true);
      toast.success("Profile submitted successfully!");
      
      // Reload to trigger AccountPendingScreen updates
      setTimeout(() => {
        window.location.reload();
      }, 2000);
    } catch {
      toast.error("Failed to submit profile. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSuccess) {
    return (
      <Card className="max-w-md w-full border-primary/20 shadow-2xl animate-in zoom-in duration-500">
        <CardHeader className="text-center space-y-4 pt-8">
          <div className="mx-auto w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
            <CheckCircle2 className="w-10 h-10 text-primary" />
          </div>
          <div className="space-y-2">
            <CardTitle className="text-2xl font-bold tracking-tight">Information Received</CardTitle>
            <CardDescription className="text-base px-4">
              Your profile has been updated successfully. Redirecting you to status page...
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col items-center justify-center pb-12 gap-4">
           <Loader2 className="w-6 h-6 animate-spin text-primary/40" />
           <p className="text-xs text-muted-foreground font-medium uppercase tracking-widest">Processing</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="max-w-md w-full border-border shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-500">
      <CardHeader className="space-y-1 pb-4">
        <CardTitle className="text-2xl font-bold tracking-tight">Complete Your Profile</CardTitle>
        <CardDescription>
          Provide your details to enable your digital library card.
        </CardDescription>
      </CardHeader>
      
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="address" className="text-sm font-semibold flex items-center gap-2">
              <MapPin className="w-4 h-4 text-primary" />
              Home Address
            </Label>
            <Input 
              id="address"
              autoComplete="street-address"
              maxLength={250}
              placeholder="House No., Street, Brgy, City"
              value={formData.address}
              onChange={(e) => setFormData(prev => ({ ...prev, address: e.target.value }))}
              className="h-11 rounded-xl transition-all focus-visible:ring-primary/20"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone" className="text-sm font-semibold flex items-center gap-2">
              <Phone className="w-4 h-4 text-primary" />
              Contact Number
            </Label>
            <Input 
              id="phone"
              autoComplete="tel"
              type="tel"
              inputMode="numeric"
              maxLength={PHONE_INPUT_MAX_LENGTH}
              placeholder="e.g. 09123456789"
              value={formData.phone}
              onChange={(e) => {
                setFormData(prev => ({ ...prev, phone: sanitizePhoneInput(e.target.value) }));
              }}
              className="h-11 rounded-xl transition-all focus-visible:ring-primary/20"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="patron_type" className="text-sm font-semibold flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-primary" />
              Patron Type
            </Label>
            <Select 
              value={formData.patron_type}
              onValueChange={(val) => setFormData(prev => ({ ...prev, patron_type: val as "student" | "faculty" }))}
            >
              <SelectTrigger id="patron_type" className="h-11 w-full rounded-xl transition-all focus-visible:ring-primary/20">
                <SelectValue placeholder="Select patron type" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="student" className="rounded-lg">Student</SelectItem>
                <SelectItem value="faculty" className="rounded-lg">Faculty</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {formData.patron_type === "student" && (
          <div className="space-y-2">
            <Label htmlFor="program" className="text-sm font-semibold flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-primary" />
              Academic Program
            </Label>
            <Select 
              value={formData.department}
              onValueChange={(val) => setFormData(prev => ({ ...prev, department: val }))}
              required
            >
              <SelectTrigger wrap id="program" className="min-h-11 w-full rounded-xl transition-all focus-visible:ring-primary/20">
                <SelectValue placeholder="Select your program" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {programOptions.map((prog) => (
                  <SelectItem key={prog} value={prog} className="rounded-lg">
                    {prog}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          )}

          <div className="pt-2">
            <Button 
              type="submit" 
              className="w-full h-auto min-h-12 whitespace-normal rounded-xl px-2 text-base font-bold group relative overflow-hidden bg-primary text-primary-foreground shadow-lg transition-all active:scale-[0.98]"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <>
                  {activeAccount ? "Save and Continue" : "Submit for Approval"}
                  <ArrowRight className="ml-2 max-[18.6875rem]:ml-0 w-5 h-5 group-hover:translate-x-1 transition-transform" />
                </>
              )}
            </Button>
          </div>
          <div className="text-center">
            <button
              type="button"
              onClick={() => logout()}
              disabled={isLoggingOut}
              className="inline-flex min-h-8 touch:min-h-11 items-center rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              {isLoggingOut ? "Signing out..." : "Return to Landing Page"}
            </button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
