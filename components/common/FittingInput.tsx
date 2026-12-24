import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { useFittingHint } from "@/hooks/use-fitting-hint";

/** An `Input` that shows `shortPlaceholder` where the full hint does not fit. */
export function FittingInput({ placeholder, shortPlaceholder, ...props }: Omit<ComponentProps<typeof Input>, "ref"> & {
  placeholder: string;
  shortPlaceholder: string;
}) {
  return <Input {...props} {...useFittingHint(placeholder, shortPlaceholder)} />;
}
