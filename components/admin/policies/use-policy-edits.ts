import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { DEFAULT_POLICIES } from "@/lib/actions/policy-constants";
import { sendJson } from "@/lib/send-json";
import { errorText } from "@/lib/action-error";
import type { PolicySetting } from "@/types/admin";

/** `base` is the saved value when the edit began, to notice a change made by someone else. */
type Edit = { value: string; base: string };

const without = (edits: Record<string, Edit>, keys: string[]) =>
  Object.fromEntries(Object.entries(edits).filter(([key]) => !keys.includes(key)));

/**
 * The library settings being edited. Only typed values live here, so untouched settings
 * always follow the server and a live refresh cannot turn them into edits.
 */
export function usePolicyEdits(settings: Pick<PolicySetting, "key" | "value">[]) {
  const router = useRouter();
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  // Boxes holding a value that cannot be saved. Saving is blocked while there are any.
  const [invalidKeys, setInvalidKeys] = useState<string[]>([]);
  // Part of each field's key: counting up remounts the fields, which drops what they hold.
  const [resetCount, setResetCount] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();

  const saved = useMemo(() => {
    const byKey = new Map(settings.map(({ key, value }) => [key, value]));
    return Object.fromEntries(Object.entries(DEFAULT_POLICIES).map(([key, config]) => [key, byKey.get(key) ?? config.value]));
  }, [settings]);
  const values = { ...saved };
  for (const [key, edit] of Object.entries(edits)) values[key] = edit.value;
  const changedKeys = Object.keys(edits).filter((key) => edits[key].value !== saved[key]);
  const conflictKeys = changedKeys.filter((key) => edits[key].base !== saved[key]);

  const change = (key: string, value: string) => setEdits((all) =>
    value === saved[key] ? without(all, [key]) : { ...all, [key]: { value, base: all[key]?.base ?? saved[key] } });

  const setInvalid = (key: string, invalid: boolean) => setInvalidKeys((keys) =>
    invalid === keys.includes(key) ? keys : invalid ? [...keys, key] : keys.filter((other) => other !== key));

  const discard = () => {
    setEdits({});
    setInvalidKeys([]);
    setResetCount((count) => count + 1);
  };

  const resolveConflicts = (keep: "mine" | "server") => setEdits((all) => keep === "server"
    ? without(all, conflictKeys)
    : { ...all, ...Object.fromEntries(conflictKeys.map((key) => [key, { value: all[key].value, base: saved[key] }])) });

  async function save(reason: string) {
    setIsSaving(true);
    const done: string[] = [];
    try {
      for (const key of changedKeys) {
        const { description } = DEFAULT_POLICIES[key];
        await sendJson("/api/admin/policy-settings", "POST", { key, value: values[key], description, reason }, "Failed to save some settings");
        done.push(key);
      }
      toast.success("Changes saved");
    } catch (error) {
      toast.error(errorText(error, "Failed to save some settings"));
    }
    setIsSaving(false);
    // Together with the refresh, so a saved field never jumps back to its old value on the way.
    startRefresh(() => {
      router.refresh();
      setEdits((all) => without(all, done));
    });
  }

  return {
    saved, values, changedKeys, conflictKeys, resetCount,
    isValid: invalidKeys.length === 0,
    isSaving: isSaving || isRefreshing,
    change, setInvalid, discard, resolveConflicts, save,
  };
}
