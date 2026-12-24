"use client";

import { useId, useState } from "react";
import { BookCopy, Calendar, Clock, HelpCircle, Megaphone, Ticket, User } from "lucide-react";
import { InfoHint } from "@/components/common/Hint";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DEFAULT_POLICIES, isClockTime, type PolicyConfig, type PolicyValidation } from "@/lib/actions/policy-constants";
import { blockNonIntegerKeys } from "@/lib/input-sanitizers";
import { IdentityListManager } from "./IdentityListManager";
import { SupportFAQManager } from "./SupportFAQManager";

const ICONS = { BookCopy, Calendar, Clock, HelpCircle, Megaphone, Ticket, User };

interface PolicyFieldProps {
  policyKey: string;
  value: string;
  initialValue: string;
  onChange: (value: string) => void;
  /** Told whether the box currently holds a value that cannot be saved, so the parent can block saving. */
  onInvalidChange?: (invalid: boolean) => void;
  disabled: boolean;
}

/** Why `raw` cannot be saved, or null when it can. */
function problemWith(raw: string, { type, min, max }: PolicyValidation): string | null {
  const text = raw.trim();
  if (type === "time") {
    if (!text) return "Enter a closing time.";
    return isClockTime(text) ? null : "Enter a valid time, e.g. 5:00 PM.";
  }
  if (!text) return "Enter a value.";
  if (!/^\d+$/.test(text)) return "Enter a whole number.";
  if (min !== undefined && Number(text) < min) return `Minimum is ${min}.`;
  if (max !== undefined && Number(text) > max) return `Only up to ${max} allowed`;
  return null;
}

function PolicyHeading({ config, htmlFor, modified }: { config: PolicyConfig; htmlFor?: string; modified: boolean }) {
  const Icon = ICONS[config.icon as keyof typeof ICONS] ?? HelpCircle;
  const { type, min, max } = config.validation;
  const range = type !== "number" ? "" : min === max ? "Fixed by the school. " : `Allowed range: ${min} – ${max}. `;
  // The "?" stays on the same line as the last word of the label.
  const cut = config.label.lastIndexOf(" ") + 1;
  return (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border/50 bg-muted/40 text-muted-foreground">
        <Icon size={18} aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div>
          <h2 aria-label={config.label} className="inline text-sm font-semibold text-foreground">
            <label htmlFor={htmlFor}>
              {config.label.slice(0, cut)}
              <span className="whitespace-nowrap">
                {config.label.slice(cut)}
                {(range || config.example) && (
                  <span className="ml-1.5 inline-block align-middle font-normal">
                    <InfoHint label={`About ${config.label}`}>{range}{config.example}</InfoHint>
                  </span>
                )}
              </span>
            </label>
          </h2>
          {modified && <Badge variant="secondary" className="ml-1.5 align-middle">Modified</Badge>}
        </div>
        <p className="max-w-xl text-xs leading-relaxed text-muted-foreground">{config.description}</p>
      </div>
    </div>
  );
}

/** A number or time. A fixed school rule (minimum equals maximum) is text, never a box that looks editable. */
function ValuePolicy({ policyKey, value, initialValue, onChange, onInvalidChange, disabled }: PolicyFieldProps) {
  const config = DEFAULT_POLICIES[policyKey];
  const { unit, validation } = config;
  const isNumber = validation.type === "number";
  // What is typed. Only a value that can be saved goes to the parent; anything else stays here with its error.
  const [draft, setDraft] = useState<string | null>(null);
  const problem = draft === null ? null : problemWith(draft, validation);
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const accessibleName = unit ? `${config.label} (${unit.toLowerCase()})` : config.label;

  const handleChange = (raw: string) => {
    setDraft(raw);
    const invalid = problemWith(raw, validation) !== null;
    onInvalidChange?.(invalid);
    if (!invalid) onChange(isNumber ? String(Number(raw)) : raw.trim());
  };

  return (
    <div className="flex flex-col justify-between gap-4 border-b border-border/50 py-6 first:pt-0 last:border-0 md:flex-row md:items-start md:gap-6">
      <PolicyHeading config={config} htmlFor={fieldId} modified={value !== initialValue} />
      <div className="shrink-0 md:w-52">
        {isNumber && validation.min === validation.max ? (
          <div className="flex items-baseline gap-2 md:justify-end md:pt-2">
            <output id={fieldId} aria-label={accessibleName} className="text-lg font-semibold tabular-nums text-foreground">{value}</output>
            <span className="text-xs font-medium text-muted-foreground">{unit}</span>
            <Badge variant="outline">Fixed</Badge>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Input
                id={fieldId}
                aria-label={accessibleName}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? errorId : undefined}
                type={validation.type}
                inputMode={isNumber ? "numeric" : undefined}
                min={validation.min}
                max={validation.max}
                step={isNumber ? 1 : undefined}
                value={draft ?? value}
                onKeyDown={isNumber ? blockNonIntegerKeys : undefined}
                onChange={(event) => handleChange(event.target.value)}
                onBlur={() => { if (!problem) setDraft(null); }}
                disabled={disabled}
                className="min-w-0 flex-1"
              />
              {unit && <span aria-hidden="true" className="shrink-0 text-xs font-medium text-muted-foreground">{unit}</span>}
            </div>
            {problem && <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-destructive">{problem}</p>}
          </>
        )}
      </div>
    </div>
  );
}

/** One library setting, with the editor that suits it. */
export function PolicyField(props: PolicyFieldProps) {
  const { policyKey, value, initialValue, onChange, disabled } = props;
  const list = { value, initialValue, onChange, disabled };
  if (policyKey === "academic_programs") return <IdentityListManager {...list} />;
  if (policyKey === "student_faq_list") {
    return (
      <div className="space-y-6">
        <PolicyHeading config={DEFAULT_POLICIES[policyKey]} modified={value !== initialValue} />
        <SupportFAQManager {...list} />
      </div>
    );
  }
  return <ValuePolicy {...props} />;
}
