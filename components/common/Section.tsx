import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** A titled block of a page. The title can be hidden on phones, where the page header already says it. */
export function Section({ title, icon: Icon, children, hideHeaderOnMobile }: {
  title: string;
  icon: LucideIcon;
  children: ReactNode;
  hideHeaderOnMobile?: boolean;
}) {
  return (
    <section className={cn("min-w-0 space-y-4", hideHeaderOnMobile && "md:mt-4")}>
      <div className={cn("flex items-center gap-2 border-b border-border/40 pb-3", hideHeaderOnMobile && "hidden md:flex")}>
        <Icon size={16} className="text-muted-foreground/60" aria-hidden="true" />
        <h2 className="text-sm font-medium text-foreground">{title}</h2>
      </div>
      {children}
    </section>
  );
}
