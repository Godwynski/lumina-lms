"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { bookTypeLabel } from "@/lib/borrow-period";

/** Fiction or Non-fiction; the choice sets how long the title can be borrowed. */
export function BookTypeSelect({ isFiction, onChange, className }: {
  isFiction: boolean;
  onChange: (isFiction: boolean) => void;
  className?: string;
}) {
  return (
    <Select value={isFiction ? "fiction" : "nonfiction"} onValueChange={(value) => onChange(value === "fiction")}>
      <SelectTrigger aria-label="Book type" className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="rounded-xl">
        <SelectItem value="nonfiction">{bookTypeLabel(false)}</SelectItem>
        <SelectItem value="fiction">{bookTypeLabel(true)}</SelectItem>
      </SelectContent>
    </Select>
  );
}
