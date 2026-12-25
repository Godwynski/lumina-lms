"use client";

import { useState, type FormEvent } from "react";
import { Check, Edit2, Edit3, GraduationCap, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { FieldGroup } from "@/components/common/FieldGroup";
import { FittingInput } from "@/components/common/FittingInput";
import { Hint } from "@/components/common/Hint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MAX_PROGRAM_LENGTH, MAX_PROGRAMS, parseProgramList } from "@/lib/actions/policy-constants";

const HINTS = { placeholder: "e.g. BS Computer Science", shortPlaceholder: "e.g. BS Nursing" };

/** Same rule as the server: names differing only in letter case are one program. */
const programKey = (name: string) => name.trim().toLowerCase();

/** The academic programs students choose from, edited one at a time or all at once. */
export function IdentityListManager({ value, initialValue, onChange, disabled }: {
  value: string;
  initialValue: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const programs = parseProgramList(value);
  const savedPrograms = parseProgramList(initialValue);
  // The rows being edited together, or null outside Bulk Management.
  const [rows, setRows] = useState<string[] | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [nameProblem, setNameProblem] = useState("");
  const isNew = editingIndex === null;

  const store = (next: string[], done: string) => {
    if (next.length > MAX_PROGRAMS) {
      toast.error(`The list can hold up to ${MAX_PROGRAMS} programs.`);
      return false;
    }
    onChange(JSON.stringify(next));
    toast.success(done);
    return true;
  };

  const saveRows = () => {
    const unique = new Map<string, string>();
    for (const row of rows ?? []) {
      if (row.trim() && !unique.has(programKey(row))) unique.set(programKey(row), row.trim());
    }
    if (store([...unique.values()], `Updated ${unique.size} academic programs`)) setRows(null);
  };

  const openDialog = (index: number | null) => {
    setEditingIndex(index);
    setName(index === null ? "" : programs[index]);
    setNameProblem("");
    setDialogOpen(true);
  };

  const canSave = !disabled && name.trim() !== "" && name.length <= MAX_PROGRAM_LENGTH && (isNew || name.trim() !== programs[editingIndex]);
  const saveName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // The dialog is drawn inside this screen's tree, so its submit must not reach a form around it.
    event.stopPropagation();
    if (!canSave) return;
    const clash = programs.find((other, index) => index !== editingIndex && programKey(other) === programKey(name));
    if (clash) {
      setNameProblem(`"${clash}" is already in the list`);
      event.currentTarget.querySelector("input")?.focus();
      return;
    }
    const next = isNew ? [...programs, name.trim()] : programs.map((program, index) => index === editingIndex ? name.trim() : program);
    if (store(next, isNew ? "Program added" : "Program updated")) setDialogOpen(false);
  };

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <GraduationCap className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">
            {programs.length} Registered {programs.length === 1 ? "Program" : "Programs"}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rows ? (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={() => setRows(null)} disabled={disabled}><X /> Discard</Button>
              <Button type="button" size="sm" onClick={saveRows} disabled={disabled || rows.join("\n") === programs.join("\n")}><Check /> Save Changes</Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" size="sm" onClick={() => setRows(programs)} disabled={disabled}><Edit3 /> Bulk Management</Button>
              <Button type="button" size="sm" onClick={() => openDialog(null)} disabled={disabled}><Plus /> Add Program</Button>
            </>
          )}
        </div>
      </div>

      {rows ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/50 bg-muted/40 p-3 text-xs text-muted-foreground">
            <span>Edit course and program names directly in the fields below.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, ""])}><Plus /> Add Row</Button>
          </div>
          <ol className="grid gap-2.5">
            {rows.map((row, index) => (
              <li key={index} className="flex items-center gap-3 rounded-xl border border-border/60 bg-card p-2.5">
                <span className="w-6 shrink-0 text-center font-mono text-xs text-muted-foreground">{index + 1}</span>
                <FittingInput
                  value={row}
                  onChange={(event) => setRows(rows.map((other, i) => i === index ? event.target.value : other))}
                  {...HINTS}
                  aria-label={`Program ${index + 1} name`}
                  disabled={disabled}
                  maxLength={MAX_PROGRAM_LENGTH}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                  disabled={disabled}
                  aria-label={row.trim() ? `Remove ${row}` : `Remove program ${index + 1}`}
                  className="shrink-0 hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ol>
        </div>
      ) : programs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 bg-muted/5 p-12 text-center">
          <h3 className="mb-1 text-sm font-semibold text-foreground">No Academic Programs</h3>
          <p className="mx-auto max-w-xs text-xs text-muted-foreground">
            No programs have been registered. Add your first program for student registration.
          </p>
        </div>
      ) : (
        <ul className="grid gap-2.5">
          {programs.map((program, index) => (
            <li key={`${program}-${index}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-card p-2 pl-3.5">
              <div className="flex min-w-0 flex-1 basis-32 flex-wrap items-center gap-2">
                <span className="min-w-0 break-words text-sm font-semibold text-foreground">{program}</span>
                {!savedPrograms.includes(program) && <Badge variant="secondary">New</Badge>}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                <Hint text="Rename this academic program.">
                  <Button type="button" variant="ghost" size="icon" onClick={() => openDialog(index)} disabled={disabled} aria-label="Edit program name">
                    <Edit2 />
                  </Button>
                </Hint>
                <Hint text="Remove this course option from new student registrations.">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => store(programs.filter((_, i) => i !== index), "Program removed")}
                    disabled={disabled}
                    className="hover:bg-destructive/10 hover:text-destructive"
                    aria-label="Remove program"
                  >
                    <Trash2 />
                  </Button>
                </Hint>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={saveName} className="grid gap-5">
            <DialogHeader>
              <DialogTitle>{isNew ? "Add Academic Program" : "Edit Program"}</DialogTitle>
              <DialogDescription>
                {isNew ? "Add a new degree program for student onboarding and filtering." : "Update the academic program title."}
              </DialogDescription>
            </DialogHeader>
            <FieldGroup label="Program Name" count={{ used: name.length, max: MAX_PROGRAM_LENGTH }} error={nameProblem}>
              <FittingInput {...HINTS} value={name} aria-invalid={Boolean(nameProblem)} onChange={(event) => { setName(event.target.value); setNameProblem(""); }} disabled={disabled} autoFocus />
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!canSave}>{isNew ? "Add Program" : "Save Changes"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
