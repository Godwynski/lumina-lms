"use client";

import { useState, type FormEvent } from "react";
import { Edit2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { FieldGroup } from "@/components/common/FieldGroup";
import { FittingInput } from "@/components/common/FittingInput";
import { Hint } from "@/components/common/Hint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { count } from "@/lib/format-count";
import { MAX_FAQ_ANSWER_LENGTH, MAX_FAQ_QUESTION_LENGTH, MAX_FAQS } from "@/lib/actions/policy-constants";

type Faq = { question: string; answer: string };

function parseFaqs(value: string): Faq[] {
  try {
    const faqs = JSON.parse(value);
    return Array.isArray(faqs) ? faqs : [];
  } catch {
    return [];
  }
}

/** The questions and answers on the patron dashboard. */
export function SupportFAQManager({ value, initialValue, onChange, disabled }: {
  value: string;
  initialValue: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const faqs = parseFaqs(value);
  const savedFaqs = parseFaqs(initialValue);
  const removedFaqs = savedFaqs.filter((saved) => !faqs.some((faq) => faq.question === saved.question));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const isNew = editingIndex === null;

  const store = (next: Faq[]) => {
    if (next.length > MAX_FAQS) {
      toast.error(`The list can hold up to ${MAX_FAQS} questions.`);
      return false;
    }
    onChange(JSON.stringify(next));
    return true;
  };

  const openDialog = (index: number | null) => {
    setEditingIndex(index);
    setQuestion(index === null ? "" : faqs[index].question);
    setAnswer(index === null ? "" : faqs[index].answer);
    setDialogOpen(true);
  };

  const canSave = !disabled && question.trim() !== "" && answer.trim() !== ""
    && question.length <= MAX_FAQ_QUESTION_LENGTH && answer.length <= MAX_FAQ_ANSWER_LENGTH;
  const saveEntry = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const entry = { question: question.trim(), answer: answer.trim() };
    if (store(isNew ? [...faqs, entry] : faqs.map((faq, index) => index === editingIndex ? entry : faq))) setDialogOpen(false);
  };

  const badgeFor = (faq: Faq) => {
    const saved = savedFaqs.find((item) => item.question === faq.question);
    if (!saved) return "New";
    return saved.answer === faq.answer ? null : "Edited";
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{count(faqs.length, "question")}</p>
        {!disabled && <Button type="button" size="sm" onClick={() => openDialog(null)}><Plus /> Add FAQ</Button>}
      </div>

      {faqs.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border/60 bg-muted/5 p-12 text-center text-sm text-muted-foreground">No FAQs yet. Add a question that patrons often ask.</p>
      )}
      <ul className="grid gap-2.5">
        {faqs.map((faq, index) => {
          const badge = badgeFor(faq);
          return (
            <li key={index} className="flex flex-wrap items-start gap-3 rounded-xl border border-border/60 bg-card p-4">
              <div className="min-w-0 flex-1 basis-36 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-foreground">{faq.question}</p>
                  {badge && <Badge variant="secondary">{badge}</Badge>}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{faq.answer}</p>
              </div>
              {!disabled && (
                <div className="ml-auto flex shrink-0 gap-1">
                  <Hint text="Edit this question and answer.">
                    <Button type="button" variant="ghost" size="icon" onClick={() => openDialog(index)} aria-label="Edit FAQ"><Edit2 /></Button>
                  </Hint>
                  <Hint text="Remove this question from the student help center.">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => store(faqs.filter((_, i) => i !== index))}
                      className="hover:bg-destructive/10 hover:text-destructive"
                      aria-label="Remove FAQ"
                    >
                      <Trash2 />
                    </Button>
                  </Hint>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {removedFaqs.length > 0 && (
        <section className="space-y-2.5 border-t border-border/50 pt-4">
          <h3 className="text-xs font-semibold text-muted-foreground">Removed when you save</h3>
          <ul className="grid gap-2.5">
            {removedFaqs.map((faq) => (
              <li key={faq.question} className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/20 p-4 text-xs text-muted-foreground">
                <div className="min-w-0 flex-1 space-y-1 line-through">
                  <p className="font-semibold">Q: {faq.question}</p>
                  <p>A: {faq.answer}</p>
                </div>
                {!disabled && (
                  <Hint text="Restore this question back to the student help center.">
                    <Button type="button" variant="ghost" size="icon" onClick={() => store([...faqs, faq])} aria-label="Restore FAQ"><RotateCcw /></Button>
                  </Hint>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <form onSubmit={saveEntry} className="grid gap-5">
            <DialogHeader>
              <DialogTitle>{isNew ? "Add FAQ" : "Edit FAQ"}</DialogTitle>
              <DialogDescription>Shown to patrons on their dashboard.</DialogDescription>
            </DialogHeader>
            <FieldGroup label="Question" count={{ used: question.length, max: MAX_FAQ_QUESTION_LENGTH }}>
              <FittingInput
                maxLength={MAX_FAQ_QUESTION_LENGTH}
                placeholder="How do I borrow a book?"
                shortPlaceholder="How do I borrow?"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
              />
            </FieldGroup>
            <FieldGroup label="Answer" count={{ used: answer.length, max: MAX_FAQ_ANSWER_LENGTH }}>
              <Textarea
                maxLength={MAX_FAQ_ANSWER_LENGTH}
                placeholder="Enter the detailed answer here..."
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                className="min-h-36 resize-none"
              />
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!canSave}>{isNew ? "Add FAQ" : "Save Changes"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
