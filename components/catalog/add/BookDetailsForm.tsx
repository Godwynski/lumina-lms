"use client";

import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BookTypeSelect } from "@/components/catalog/BookTypeSelect";
import { FieldGroup } from "@/components/common/FieldGroup";
import { FittingInput } from "@/components/common/FittingInput";
import { cn } from "@/lib/utils";
import {
  blockNonIntegerKeys,
  sanitizeIntegerInput,
  sanitizeIsbnInput,
} from "@/lib/input-sanitizers";
import { BookText, MapPin, Layers, Tag } from "lucide-react";
import { OptionalCopyAcquisition } from "@/components/catalog/CopyAcquisitionFields";
import type { CopyAcquisition } from "@/lib/copy-acquisition";
import { MAX_BOOK_TITLE_LENGTH } from "@/lib/validations/limits";

interface BookDetailsFormProps {
  formData: {
    title: string;
    author: string;
    categoryId: string;
    section: string;
    location: string;
    copies: number;
    tags: string;
    dewey_decimal: string;
    isbn: string;
    description: string;
    published_year: string;
    edition: string;
    publisher: string;
    author_number: string;
    copyright_text: string;
    is_fiction: boolean;
  };
  onUpdate: (updates: Partial<BookDetailsFormProps["formData"]>) => void;
  categories: Array<{ id: string; name: string }>;
  hideIsbnField?: boolean;
  validationAttempted?: boolean;
  acquisition?: CopyAcquisition;
  onAcquisitionChange?: (value: CopyAcquisition) => void;
  acquisitionError?: string | null;
}

const UNIFIED_INPUT_CLASS = "h-10 w-full rounded-lg border-border/60 bg-background px-3 text-sm";

function SectionHeader({ icon: Icon, title }: { icon: React.ElementType, title: string }) {
  return (
    <div className="flex items-center gap-2 pb-2 border-b border-border/20 mb-4">
      <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon size={14} aria-hidden="true" />
      </div>
      <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
    </div>
  );
}

export function BookDetailsForm({
  formData, onUpdate, categories, hideIsbnField = false, validationAttempted = false,
  acquisition, onAcquisitionChange, acquisitionError,
}: BookDetailsFormProps) {
  const year = Number(formData.published_year);
  const latestYear = new Date().getFullYear() + 1;
  const problems = validationAttempted ? {
    title: formData.title.trim() ? null : "Enter the book title.",
    author: formData.author.trim() ? null : "Enter the author.",
    year: formData.published_year && (year < 1000 || year > latestYear) ? `Enter a year from 1000 to ${latestYear}.` : null,
    copies: formData.copies >= 1 && formData.copies <= 100 ? null : "Enter 1 to 100 copies.",
  } : {};

  return (
    <div className="space-y-8">
      <p className="text-xs text-muted-foreground">Fields marked * are required.</p>
      {/* 1. Basic Information */}
      <section className="space-y-4">
        <SectionHeader icon={BookText} title="Basic Information" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FieldGroup label="Book Title *" error={problems.title}>
            <Input
              type="text"
              required
              maxLength={MAX_BOOK_TITLE_LENGTH}
              aria-invalid={problems.title ? true : undefined}
              value={formData.title}
              onChange={e => onUpdate({ title: e.target.value })}
              placeholder="e.g. Clean Code"
              className={UNIFIED_INPUT_CLASS}
            />
          </FieldGroup>

          <FieldGroup label="Author *" error={problems.author}>
            <Input
              type="text"
              required
              maxLength={255}
              aria-invalid={problems.author ? true : undefined}
              value={formData.author}
              onChange={e => onUpdate({ author: e.target.value })}
              placeholder="e.g. Robert C. Martin"
              className={UNIFIED_INPUT_CLASS}
            />
          </FieldGroup>

          <FieldGroup label="Edition or volume">
            <Input value={formData.edition} maxLength={120} onChange={event => onUpdate({ edition: event.target.value })} placeholder="e.g. 2nd or Vol 1" className={UNIFIED_INPUT_CLASS} />
          </FieldGroup>

          <FieldGroup label="Publisher">
            <Input value={formData.publisher} maxLength={255} onChange={event => onUpdate({ publisher: event.target.value })} className={UNIFIED_INPUT_CLASS} />
          </FieldGroup>

          <FieldGroup label="Copyright (if not a single year)">
            <Input value={formData.copyright_text} maxLength={40} onChange={event => onUpdate({ copyright_text: event.target.value })} placeholder="e.g. 1998-99" className={UNIFIED_INPUT_CLASS} />
          </FieldGroup>

          <FieldGroup label="Published year" error={problems.year}>
            <FittingInput
              type="number"
              inputMode="numeric"
              min="1000"
              max={latestYear}
              aria-invalid={problems.year ? true : undefined}
              value={formData.published_year}
              onKeyDown={blockNonIntegerKeys}
              onChange={event => onUpdate({ published_year: sanitizeIntegerInput(event.target.value, 4) })}
              placeholder="When available from the ISBN lookup"
              shortPlaceholder="From the ISBN lookup"
              className={cn(UNIFIED_INPUT_CLASS, "placeholder:text-xs xl:placeholder:text-sm")}
            />
          </FieldGroup>

          <FieldGroup label="Description" className="md:col-span-2">
            <Textarea
              rows={4}
              maxLength={4000}
              value={formData.description}
              onChange={event => onUpdate({ description: event.target.value })}
              placeholder="Book summary or description"
              className="w-full rounded-lg border-border/60 bg-background px-3 py-2 text-sm"
            />
          </FieldGroup>
        </div>
      </section>

      {/* 2. Cataloging & Classification */}
      <section className="space-y-4">
        <SectionHeader icon={Layers} title="Cataloging & Classification" />
        <div className={cn("grid grid-cols-1 gap-4", hideIsbnField ? "md:grid-cols-2" : "md:grid-cols-3")}>
          <FieldGroup label="Category">
            <Select value={formData.categoryId || 'none'} onValueChange={(value) => onUpdate({ categoryId: value === 'none' ? '' : value })}>
              <SelectTrigger wrap className={UNIFIED_INPUT_CLASS}>
                <SelectValue placeholder="Uncategorized" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="none">Uncategorized</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FieldGroup>

          <FieldGroup label="Book type">
            <BookTypeSelect isFiction={formData.is_fiction} onChange={(is_fiction) => onUpdate({ is_fiction })} className={UNIFIED_INPUT_CLASS} />
          </FieldGroup>

          <FieldGroup label="Call number">
            <Input
              type="text"
              maxLength={40}
              value={formData.dewey_decimal}
              onChange={e => onUpdate({ dewey_decimal: e.target.value })}
              placeholder="e.g. 621.389"
              className={UNIFIED_INPUT_CLASS}
            />
          </FieldGroup>

          <FieldGroup label="Author number">
            <Input value={formData.author_number} maxLength={40} onChange={e => onUpdate({ author_number: e.target.value })} placeholder="e.g. M37c" className={UNIFIED_INPUT_CLASS} />
          </FieldGroup>

          {!hideIsbnField && (
            <FieldGroup label="ISBN">
              <Input
                type="text"
                maxLength={17}
                value={formData.isbn}
                onChange={e => onUpdate({ isbn: sanitizeIsbnInput(e.target.value, false) })}
                placeholder="9780132350884"
                className={UNIFIED_INPUT_CLASS}
              />
            </FieldGroup>
          )}
        </div>

        <FieldGroup label="Subject tags, separated by commas">
          <div className="relative group">
            <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground group-focus-within:text-primary transition-colors" aria-hidden="true" />
            <FittingInput
              type="text"
              maxLength={300}
              value={formData.tags}
              onChange={e => onUpdate({ tags: e.target.value })}
              placeholder="Programming, Best Practices, Engineering"
              shortPlaceholder="Programming, Design"
              className="w-full rounded-lg border-border/60 bg-background pl-9 pr-3 text-sm"
            />
          </div>
        </FieldGroup>
      </section>

      {/* 3. Inventory & Placement */}
      <section className="space-y-4">
        <SectionHeader icon={MapPin} title="Inventory & Placement" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FieldGroup label="Section">
            <FittingInput
              type="text"
              maxLength={80}
              value={formData.section}
              onChange={e => onUpdate({ section: e.target.value })}
              placeholder="e.g. Reference"
              shortPlaceholder="Reference"
              className={UNIFIED_INPUT_CLASS}
            />
          </FieldGroup>

          <FieldGroup label="Shelf location">
            <Input
              type="text"
              maxLength={80}
              value={formData.location}
              onChange={e => onUpdate({ location: e.target.value })}
              placeholder="e.g. Shelf A-5"
              className={UNIFIED_INPUT_CLASS}
            />
          </FieldGroup>

          <FieldGroup label="Number of copies" error={problems.copies}>
            <Input
              type="number"
              inputMode="numeric"
              min="1"
              max="100"
              aria-invalid={problems.copies ? true : undefined}
              value={formData.copies}
              onKeyDown={blockNonIntegerKeys}
              onChange={e => {
                const clean = sanitizeIntegerInput(e.target.value, 3);
                onUpdate({ copies: clean ? Number.parseInt(clean, 10) : 0 });
              }}
              className="w-full rounded-lg border-border/60 bg-background px-3 text-sm font-semibold text-foreground"
            />
          </FieldGroup>
        </div>
        {acquisition && onAcquisitionChange && (
          <div className="border-t border-border/40 pt-2">
            <OptionalCopyAcquisition value={acquisition} onChange={onAcquisitionChange} />
            {acquisitionError && <p role="alert" className="text-sm text-destructive">{acquisitionError}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
