import type { KeyboardEventHandler } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFittingHint } from "@/hooks/use-fitting-hint";
import { cn } from "@/lib/utils";

interface ToolbarSearchFieldProps {
  label: string;
  placeholder: string;
  /** Shown where the field is too narrow for `placeholder`. */
  shortPlaceholder?: string;
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}

export function ToolbarSearchField({
  label,
  placeholder,
  shortPlaceholder = placeholder,
  value,
  onChange,
  onClear,
  onKeyDown,
}: ToolbarSearchFieldProps) {
  const hint = useFittingHint(placeholder, shortPlaceholder);

  return (
    <>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        {...hint}
        type="search"
        autoComplete="off"
        maxLength={120}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className={cn("app-toolbar-control w-full border-border/50 bg-background pl-9", value ? "pr-11" : "pr-3")}
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Clear search"
          className="absolute right-0 top-1/2 size-9 touch:size-11 sm:right-1 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          onClick={() => {
            onClear();
            // This button goes away, so keep the cursor in the field.
            hint.ref.current?.focus();
          }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      )}
    </>
  );
}
