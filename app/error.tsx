"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Logged to the browser console only; no external reporting is wired up.
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-[80svh] flex-col items-center justify-center px-4 py-8 text-center animate-in fade-in-0 zoom-in-95 duration-300">
      <div className="relative mb-8 [@media(max-height:480px)]:mb-4 flex h-20 w-20 items-center justify-center rounded-3xl bg-destructive/10 text-destructive shadow-sm ring-1 ring-destructive/20">
        <AlertCircle size={40} />
        <div className="absolute -inset-1 animate-pulse rounded-3xl bg-destructive/5" />
      </div>

      <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
        Something went wrong
      </h1>

      <p className="mt-4 max-w-md text-muted-foreground">
        An unexpected error occurred while processing your request. Try again, and if it keeps happening, contact the library staff.
      </p>

      {process.env.NODE_ENV === "development" && (
        <div className="mt-6 w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-muted/50 p-4 text-left text-xs text-muted-foreground">
          <p className="font-mono font-bold uppercase tracking-wider text-muted-foreground">Error Digest: {error.digest}</p>
          <pre className="mt-2 overflow-auto whitespace-pre-wrap break-words font-mono uppercase">
            {error.message || "No error message available"}
          </pre>
        </div>
      )}

      <div className="mt-10 [@media(max-height:480px)]:mt-6 flex flex-col items-center gap-3 sm:flex-row">
        <Button
          onClick={() => reset()}
          size="lg"
          className="h-12 w-full rounded-2xl bg-primary text-primary-foreground px-8 text-sm font-semibold shadow-lg transition-transform hover:scale-[1.02] active:scale-[0.98] sm:w-auto"
        >
          <RefreshCcw className="mr-2 h-4 w-4" />
          Try again
        </Button>
        <Button
          asChild
          variant="outline"
          size="lg"
          className="h-12 w-full rounded-2xl border-input px-8 text-sm font-semibold hover:bg-muted sm:w-auto"
        >
          <Link href="/">
            <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
            Go to Home
          </Link>
        </Button>
      </div>
    </main>
  );
}
