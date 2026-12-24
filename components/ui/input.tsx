import * as React from "react";

import { cn } from "@/lib/utils";
import { useFieldControlId } from "@/components/ui/field-context";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, id, onWheel, onChange, onBlur, ...props }, ref) => {
    const controlId = useFieldControlId(id);
    // The browser changes a focused number field when the mouse wheel turns over it,
    // so scrolling the page could silently edit a value. Blurring lets the page scroll instead.
    const handleWheel = type === "number"
      ? (event: React.WheelEvent<HTMLInputElement>) => {
          if (document.activeElement === event.currentTarget) event.currentTarget.blur();
          onWheel?.(event);
        }
      : onWheel;
    // Number fields snap into range (panel request): typing past `max` turns the
    // value into `max` before the caller sees it, and leaving the field with a
    // number below `min` raises it to `min` through a normal change event.
    const max = type === "number" ? toNumber(props.max) : null;
    const min = type === "number" ? toNumber(props.min) : null;
    const handleChange = max !== null
      ? (event: React.ChangeEvent<HTMLInputElement>) => {
          const typed = toNumber(event.target.value);
          if (typed !== null && typed > max) event.target.value = String(max);
          onChange?.(event);
        }
      : onChange;
    const handleBlur = min !== null
      ? (event: React.FocusEvent<HTMLInputElement>) => {
          const typed = toNumber(event.currentTarget.value);
          if (typed !== null && typed < min) setValueAndNotify(event.currentTarget, String(min));
          onBlur?.(event);
        }
      : onBlur;
    return (
        <input
          id={controlId}
          type={type}
          className={cn(
          "flex h-10 touch:min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-ellipsis text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
          className,
        )}
        ref={ref}
        onWheel={handleWheel}
        onChange={handleChange}
        onBlur={handleBlur}
        suppressHydrationWarning
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

function toNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string" || !/^-?\d+(\.\d+)?$/.test(raw.trim())) return null;
  return Number(raw.trim());
}

// Sets the value the way typing would, so React fires the caller's onChange.
function setValueAndNotify(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export { Input };
