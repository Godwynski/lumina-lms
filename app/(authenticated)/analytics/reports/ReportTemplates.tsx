import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { focusOnOpen } from "@/lib/focus-field";
import { reportConfigSchema, withSharedOverdueScope, type ReportConfig } from "@/lib/report-builder";
import { Field, summaryClass } from "./SectionSettings";

const TEMPLATE_LIMIT = 10;

export type SavedTemplate = { name: string; config: ReportConfig; rollingDates?: boolean };
/** Returns the new list, or a message saying why nothing was saved. */
type TemplateChange = (saved: SavedTemplate[]) => SavedTemplate[] | string;

function readTemplates(key: string): SavedTemplate[] {
  const raw = localStorage.getItem(key);
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.flatMap(value => {
      const named = value && typeof value === "object" && "config" in value;
      const parsed = reportConfigSchema.safeParse(named ? value.config : value);
      if (!parsed.success) return [];
      const name = named && typeof value.name === "string" ? value.name.trim() : parsed.data.title;
      return name && name.length <= 100 ? [{
        name,
        config: { ...parsed.data, sections: withSharedOverdueScope(parsed.data.sections) },
        rollingDates: named && "rollingDates" in value && value.rollingDates === true,
      }] : [];
    });
  } catch {
    return [];
  }
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Report setups saved in this browser, one list per account. */
export function useReportTemplates(accountId: string) {
  const storageKey = `lumina-report-templates:${accountId}`;
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);

  useEffect(() => {
    try {
      setTemplates(readTemplates(storageKey));
    } catch {
      setTemplates([]);
    }
  }, [storageKey]);

  /** Returns what went wrong, if anything did. */
  function update(change: TemplateChange) {
    try {
      const next = change(readTemplates(storageKey));
      if (typeof next === "string") return next;
      localStorage.setItem(storageKey, JSON.stringify(next));
      setTemplates(next);
    } catch {
      return "This browser could not update saved templates.";
    }
  }

  return { templates, update };
}

export function TemplatesPanel({ config, template, disabled, usesDates, update, onSelect }: {
  config: ReportConfig;
  /** The template this report was opened from or last saved as. */
  template?: SavedTemplate;
  disabled: boolean;
  usesDates: boolean;
  update: ReturnType<typeof useReportTemplates>["update"];
  onSelect: (name: string) => void;
}) {
  const [rollingDates, setRollingDates] = useState(template?.rollingDates === true);
  const [action, setAction] = useState<"rename" | "remove" | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [message, setMessage] = useState<{ error?: boolean; text: string }>();
  const saveButton = useRef<HTMLButtonElement>(null);
  useReturnFocus(action !== null, saveButton);

  function openAction(next: typeof action) {
    setMessage(undefined);
    setNameDraft(template?.name ?? "");
    setAction(next);
  }

  function apply(change: TemplateChange, done: string, selected: string) {
    const error = update(change);
    setMessage(error ? { error: true, text: error } : { text: done });
    if (error) return;
    setAction(null);
    onSelect(selected);
  }

  function save() {
    const normalized = reportConfigSchema.parse(config);
    const name = template?.name ?? normalized.title;
    apply((saved) => {
      if (!template && saved.some((item) => sameName(item.name, name))) {
        return "A template already uses that report title. Change the title or open that template to update it.";
      }
      if (!template && saved.length >= TEMPLATE_LIMIT) return `This browser already has ${TEMPLATE_LIMIT} templates. Remove one before saving another.`;
      return [{ name, config: normalized, rollingDates: usesDates && rollingDates }, ...saved.filter((item) => item.name !== name)];
    }, "Template saved in this browser.", name);
  }

  function rename(from: string) {
    const name = nameDraft.trim();
    apply((saved) => {
      if (!name || name.length > 100) return "Enter a template name of up to 100 characters.";
      if (saved.some((item) => item.name !== from && sameName(item.name, name))) return "A template already uses that name.";
      if (!saved.some((item) => item.name === from)) return "This template was removed in another tab.";
      return saved.map((item) => item.name === from ? { ...item, name } : item);
    }, "Template renamed.", name);
  }

  return (
    <details data-report-options className="rounded-lg border text-sm [&[open]>summary>svg]:rotate-180">
      <summary className={summaryClass}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{template ? "Template: " + template.name : "Save as a template"}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </summary>
      <div className="space-y-3 border-t p-3">
        <p className="text-sm text-muted-foreground">Templates save this setup for your account in this browser.</p>
        {usesDates && <label className="flex items-start gap-2 text-sm touch:min-h-11">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={rollingDates}
            onChange={event => setRollingDates(event.target.checked)} />
          Use the last 30 days when opened. Section overrides keep their dates.
        </label>}
        <div className="flex flex-wrap gap-2">
          <Button ref={saveButton} type="button" variant="outline" size="sm" onClick={save} disabled={disabled || !!action}>
            {template ? "Update template" : "Save template"}
          </Button>
          {template && !action && <>
            <Button type="button" variant="ghost" size="sm" onClick={() => openAction("rename")}>Rename</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => openAction("remove")}>Remove</Button>
          </>}
        </div>
        {template && action === "rename" && (
          <form className="max-w-xs space-y-2" onSubmit={event => { event.preventDefault(); rename(template.name); }}>
            <Field label="Template name">
              <Input autoFocus maxLength={100} required value={nameDraft} onChange={event => setNameDraft(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-1">
              <Button type="submit" size="sm">Save name</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => openAction(null)}>Cancel</Button>
            </div>
          </form>
        )}
        {template && action === "remove" && (
          <div className="space-y-2">
            <p ref={focusOnOpen} tabIndex={-1} className="break-words text-sm text-muted-foreground outline-none">Remove “{template.name}” from saved templates? Your open report will stay here.</p>
            <div className="flex flex-wrap gap-1">
              <Button type="button" variant="destructive" size="sm"
                onClick={() => apply(saved => saved.filter(item => item.name !== template.name), "Template removed.", "")}>Remove template</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => openAction(null)}>Cancel</Button>
            </div>
          </div>
        )}
        {message && <p role={message.error ? "alert" : "status"} className={message.error ? "text-destructive" : "text-muted-foreground"}>{message.text}</p>}
      </div>
    </details>
  );
}
