"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { isUuid } from "@/lib/identifiers";

// Explicit mapping for professional labels
const ROUTE_LABELS: Record<string, string> = {
  "inventory": "Inventory",
  "catalog": "Inventory",
  "student-catalog": "Catalog",
  "circulation": "Circulation Desk",
  "history": "My Borrowing",
  "users": "User Directory",
  "policies": "System Configuration",
  "audit": "Audit Logs",
  "profile": "My Profile",
  "attendance": "Attendance Logs",
  "notifications": "Notifications",
  "reports": "Report Builder",
};

// Context-aware labels for UUID segments based on their parent path
const DYNAMIC_SEGMENT_LABELS: Record<string, string> = {
  "student-catalog": "Book Details",
  "inventory": "Book Details",
  "catalog": "Book Details",
  "users": "User Profile",
  "audit": "Log Entry",
};

// Helper to capitalize and format route segments
function formatSegment(segment: string, parentSegment?: string) {
  if (ROUTE_LABELS[segment]) return ROUTE_LABELS[segment];

  // Specific contextual overrides for "new" or "add" segments
  if (segment === "new" || segment === "add") {
    if (parentSegment === "inventory" || parentSegment === "catalog") return "Add Book";
    return "New Entry";
  }

  // Detect UUID-like dynamic segments and show a contextual label
  if (isUuid(segment)) return DYNAMIC_SEGMENT_LABELS[parentSegment ?? ""] ?? "Details";

  return segment
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function BreadcrumbNav() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { role } = usePreferences();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const clean = pathname.replace(/\?.*$/, "");
  if (clean === "/dashboard" || clean === "/dashboard/") {
    return (
      <div className="flex items-center gap-2">
        <h1 className="text-base font-bold tracking-tight text-foreground md:text-xl">Dashboard</h1>
      </div>
    );
  }

  const pathSegments = clean.split("/").filter(Boolean);
  if (pathSegments.length === 0) return null;

  const current = pathSegments[pathSegments.length - 1];
  const parentSegment = pathSegments.length > 1 ? pathSegments[pathSegments.length - 2] : undefined;

  const viewParam = mounted ? searchParams.get("view") : null;
  // Managers always see everyone's records here; library staff only with ?view=logs.
  const showsAllRecords = role === "super_admin" || role === "librarian" || (role === "library_staff" && viewParam === "logs");
  let title = formatSegment(current, parentSegment);
  if (current === "history") title = showsAllRecords ? "Borrowing Logs" : "My Borrowing";
  else if (current === "attendance") title = showsAllRecords ? "Attendance Logs" : "My Attendance";

  // For the back link, navigate to the parent path (e.g. /student-catalog) not the root segment
  let backHref = pathSegments.length > 1 ? `/${pathSegments.slice(0, -1).join("/")}` : null;
  let backLabel = parentSegment ? formatSegment(parentSegment) : null;

  // Redirect "Inventory" (catalog) back links to inventory page
  // And update the label to reflect the destination
  if (backHref === "/catalog") {
    backHref = "/inventory";
    backLabel = "Inventory";
  }

  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 lg:gap-3">
      {backHref && backLabel && (
        <Link
          href={backHref}
          aria-label={`Back to ${backLabel}`}
          className="inline-flex size-11 shrink-0 items-center justify-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground lg:w-auto lg:px-2"
        >
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
          <span className="hidden whitespace-nowrap lg:inline">{backLabel}</span>
        </Link>
      )}
      <h1 className="line-clamp-2 min-w-0 break-words text-base font-bold leading-tight tracking-tight text-foreground [@media(max-width:14.5rem)]:text-xs md:text-xl md:leading-tight">
        {title}
      </h1>
    </nav>
  );
}

