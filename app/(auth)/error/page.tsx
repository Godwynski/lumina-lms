import { Card, CardContent, CardHeader, CardFooter, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ArrowLeft, ShieldAlert, AlertCircle, LogIn } from "lucide-react";
import { Suspense } from "react";
import { AuthPageShell } from "@/components/auth/auth-page-shell";

function getErrorSubtitle(errorCode?: string): string {
  if (!errorCode) return "Something went wrong while signing you in.";
  if (errorCode === "archived_account") {
    return "This account is currently archived and cannot sign in.";
  }
  if (errorCode === "restricted_access" || errorCode === "unauthorized_domain") {
    return "Access is restricted to STI College Alabang accounts.";
  }
  if (
    errorCode.includes("PKCE") ||
    errorCode.includes("code verifier") ||
    errorCode.includes("refresh_token")
  ) {
    return "Your sign-in session timed out or was interrupted.";
  }
  return "Something went wrong while signing you in.";
}

async function ErrorBody({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const subtitle = getErrorSubtitle(params?.error);

  const isPkceOrSessionError =
    params?.error &&
    (params.error.includes("PKCE") ||
      params.error.includes("code verifier") ||
      params.error.includes("refresh_token"));

  return (
    <>
      <CardHeader className="text-center space-y-2 pb-2 pt-8">
        <div className="mx-auto w-12 h-12 rounded-xl bg-destructive/10 flex items-center justify-center mb-1">
          <ShieldAlert className="w-6 h-6 text-destructive" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-foreground">Could not sign you in</h1>
        <CardDescription className="text-sm text-muted-foreground">
          {subtitle}
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-4 px-6 sm:px-8">
        {params?.error === "archived_account" ? (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-destructive/5 border border-destructive/20 flex gap-3 items-start">
              <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              <p className="text-xs text-foreground leading-relaxed font-medium">
                Your account has been <strong>archived</strong>. This typically happens when an account is no longer in use or has been retired.
              </p>
            </div>

            <div className="space-y-2.5">
              <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
                What this means
              </h2>
              <div className="p-4 rounded-xl bg-muted/40 border border-border/60 space-y-3">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Archived accounts cannot sign in or borrow books. Your records are kept.
                </p>
                <div className="pt-2 border-t border-border/50">
                  <p className="text-xs font-semibold text-foreground mb-1">Need assistance?</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    If you believe this is a mistake, please visit the <strong>School Library Administration</strong> to request account reactivation.
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : (params?.error === "restricted_access" || params?.error === "unauthorized_domain") ? (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-primary/5 border border-primary/20 flex gap-3 items-start">
              <AlertCircle className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <p className="text-xs text-foreground leading-relaxed font-medium">
                This system is exclusively for <strong>STI Alabang</strong> students and faculty.
                Please sign in with your <strong>@alabang.sti.edu.ph</strong> Microsoft account.
              </p>
            </div>

            <div className="space-y-2.5">
              <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
                What your school email looks like
              </h2>
              <div className="space-y-2">
                {[
                  ["Student", "lastname.studentnumber@alabang.sti.edu.ph"],
                  ["Faculty", "firstname.lastname@alabang.sti.edu.ph"],
                ].map(([who, format]) => (
                  <div
                    key={format}
                    className="flex items-center gap-3 p-3 rounded-xl bg-muted/40 border border-border/60"
                  >
                    <div className="hidden min-[22.5rem]:flex shrink-0 w-8 h-8 rounded-lg bg-background items-center justify-center border border-border/60">
                      <LogIn className="w-4 h-4 text-muted-foreground" />
                    </div>
                    {/* The whole address must stay readable: it may wrap, preferably before the "@". */}
                    <span className="shrink-0 text-xs text-muted-foreground">{who}</span>
                    <code className="min-w-0 text-xs font-medium text-foreground [overflow-wrap:anywhere]">
                      {format.split("@")[0]}
                      <wbr />@{format.split("@")[1]}
                    </code>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : isPkceOrSessionError ? (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 flex gap-3 items-start">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <p className="text-xs text-foreground leading-relaxed font-medium">
                Your sign-in was not finished. Your account is fine.
              </p>
            </div>

            <div className="space-y-2.5">
              <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
                Why this happens
              </h2>
              <div className="p-4 rounded-xl bg-muted/40 border border-border/60 space-y-2 text-xs text-muted-foreground leading-relaxed">
                <p>• Signing in took too long, or the browser blocked cookies.</p>
                <p>• Signing in was started in one tab or app window and completed in another.</p>
                <p className="pt-1 font-medium text-foreground">
                  Go back to the sign-in page and try again.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-6 gap-4 text-center">
            <div className="p-3.5 rounded-xl bg-muted/50 border border-border/60">
              <AlertCircle className="h-7 w-7 text-muted-foreground" />
            </div>
            <div className="w-full min-w-0 space-y-1 [overflow-wrap:anywhere]">
              <p className="text-sm font-semibold text-foreground">
                Go back and sign in again.
              </p>
              <p className="text-xs text-muted-foreground">
                If it keeps happening, contact the library staff{params?.error ? <> and give them this message: <span className="font-medium text-foreground">{params.error}</span></> : "."}
              </p>
            </div>
          </div>
        )}
      </CardContent>

      <CardFooter className="flex flex-col gap-3 pb-8 px-6 sm:px-8 pt-4">
        <Button
          asChild
          variant="outline"
          className="w-full h-11 rounded-lg group font-semibold border-border hover:bg-muted"
        >
          <Link href="/">
            <ArrowLeft className="mr-2 w-4 h-4 group-hover:-translate-x-1 transition-transform" />
            Back to Sign In
          </Link>
        </Button>
      </CardFooter>
    </>
  );
}

export const metadata = {
  title: "Could not sign you in",
};

export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <AuthPageShell>
      <Card className="border-border bg-card shadow-sm overflow-hidden rounded-2xl">
        <Suspense
          fallback={
            <div className="p-8 space-y-4">
              <div className="h-12 w-12 mx-auto rounded-xl bg-muted animate-pulse" />
              <div className="h-6 w-48 mx-auto rounded bg-muted animate-pulse" />
              <div className="h-32 w-full rounded-xl bg-muted animate-pulse" />
            </div>
          }
        >
          <ErrorBody searchParams={searchParams} />
        </Suspense>
      </Card>
    </AuthPageShell>
  );
}
