import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createReportSection, type ReportDataset, type ReportSection } from "@/lib/report-builder";
import { cn } from "@/lib/utils";
import { SectionSourceFields } from "./SectionSettings";

/** Picks what a new section shows, either as a report's first section or for the open report. */
export function NewSectionForm({ datasets, dataset, first = false, onAdd, onCancel }: {
  datasets: ReportDataset[];
  dataset: ReportDataset;
  first?: boolean;
  onAdd: (section: ReportSection) => void;
  onCancel: () => void;
}) {
  const [section, setSection] = useState(() => createReportSection(dataset, first ? "initial" : crypto.randomUUID()));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <form aria-label="New section" className="space-y-3 rounded-lg border bg-background p-4" onSubmit={event => {
      event.preventDefault();
      onAdd(section);
    }}>
      <h3 ref={heading} tabIndex={-1} className="font-semibold outline-none">
        {first ? "What should the first section show?" : "Add a section"}
      </h3>
      <div className={cn("grid gap-3", first && "sm:grid-cols-2")}>
        <SectionSourceFields section={section} datasets={datasets} change={setSection} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm">{first ? "Create report" : "Add to report"}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
