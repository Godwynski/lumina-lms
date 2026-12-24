import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** A titled block of a page. */
export function Section({ title, icon: Icon, children }: {
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-4">
      <div className="flex items-center gap-2 border-b border-border/40 pb-3">
        <Icon size={16} className="text-muted-foreground/60" aria-hidden="true" />
        <h2 className="text-sm font-medium text-foreground">{title}</h2>
      </div>
      {children}
    </section>
  );
}
