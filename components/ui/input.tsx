import * as React from "react";

import { cn } from "@/lib/utils";
import { useFieldControlId } from "@/components/ui/field-context";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, id, onWheel, ...props }, ref) => {
    const controlId = useFieldControlId(id);
    // The browser changes a focused number field when the mouse wheel turns over it,
    // so scrolling the page could silently edit a value. Blurring lets the page scroll instead.
    const handleWheel = type === "number"
      ? (event: React.WheelEvent<HTMLInputElement>) => {
          if (document.activeElement === event.currentTarget) event.currentTarget.blur();
          onWheel?.(event);
        }
      : onWheel;
    return (
        <input
          id={controlId}
          type={type}
          className={cn(
          "flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        ref={ref}
        onWheel={handleWheel}
        suppressHydrationWarning
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
