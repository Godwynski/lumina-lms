import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Trash2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isOverdueReport, REPORT_SECTION_LIMIT, type ReportResult, type ReportSection } from "@/lib/report-builder";
import { cn } from "@/lib/utils";
import { sectionName } from "./SectionSettings";

/** "12 rows", or "3 weeks" for a section grouped by week. */
function countLabel(section: ReportSection, count: number) {
  const unit = isOverdueReport(section) || section.metric === "records" ? "row" : section.group;
  const plural = unit === "category" ? "categories" : unit === "status" ? "statuses" : `${unit}s`;
  return `${count.toLocaleString()} ${count === 1 ? unit : plural}`;
}

function RowAction({ title, label, icon: Icon, disabled, onClick }: {
  title: string; label: string; icon: LucideIcon; disabled: boolean; onClick: () => void;
}) {
  return (
    <Button type="button" variant="ghost" size="icon" className="size-9 focus-visible:-outline-offset-2" title={title} aria-label={label} disabled={disabled} onClick={onClick}>
      <Icon aria-hidden="true" />
    </Button>
  );
}

export function SectionList({ sections, activeId, report, onSelect, onChange, onDuplicate }: {
  sections: ReportSection[];
  activeId: string;
  /** The loaded preview, for the row counts. */
  report?: ReportResult;
  onSelect: (id: string) => void;
  onChange: (sections: ReportSection[]) => void;
  onDuplicate: (section: ReportSection) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  /** `neighborId` is the section that took over when the removed one was open. */
  const [removed, setRemoved] = useState<{ section: ReportSection; index: number; neighborId?: string }>();
  const isFull = sections.length >= REPORT_SECTION_LIMIT;

  // The pressed button is about to be disabled or removed, so focus moves to a section instead of being lost.
  function focusSection(index: number) {
    list.current?.querySelectorAll<HTMLButtonElement>("[data-preview-section]")[index]?.focus({ preventScroll: true });
  }

  function remove(index: number) {
    const section = sections[index];
    const neighborIndex = index === sections.length - 1 ? index - 1 : index + 1;
    const neighborId = section.id === activeId ? sections[neighborIndex].id : undefined;
    focusSection(neighborIndex);
    setRemoved({ section, index, neighborId });
    if (neighborId) onSelect(neighborId);
    onChange(sections.filter(item => item.id !== section.id));
  }

  function undoRemove() {
    if (!removed) return;
    focusSection(sections.findIndex(section => section.id === activeId));
    onChange(sections.toSpliced(removed.index, 0, removed.section));
    if (removed.neighborId === activeId) onSelect(removed.section.id);
    setRemoved(undefined);
  }

  function move(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex === 0 || nextIndex === sections.length - 1) focusSection(index);
    onChange(sections.with(index, sections[nextIndex]).with(nextIndex, sections[index]));
  }

  return <>
    <ol ref={list} aria-label="Report sections" className="divide-y overflow-hidden rounded-lg border">
      {sections.map((section, index) => {
        const name = sectionName(section);
        const selected = section.id === activeId;
        const count = report?.sections.find(item => item.id === section.id)?.rowCount;
        return (
          <li key={section.id} className={cn("flex flex-wrap items-center gap-1 border-l-4 pr-1", selected ? "border-l-primary bg-primary/10" : "border-l-transparent")}>
            <button type="button" data-preview-section={section.id} aria-pressed={selected} aria-controls="section-preview"
              className={cn("min-h-14 min-w-0 flex-1 basis-32 px-2.5 py-2 text-left text-sm [overflow-wrap:anywhere] hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                selected ? "font-semibold" : "font-medium")}
              onClick={() => onSelect(section.id)}>
              {index + 1}. {name}
              {count !== undefined && <> <span className="block text-xs font-normal tabular-nums text-muted-foreground">{countLabel(section, count)}</span></>}
            </button>
            <div className="ml-auto flex max-w-full flex-wrap justify-end" role="group" aria-label={"Actions for " + name}>
              <RowAction title="Move up" label={`Move ${name} up`} icon={ArrowUp} disabled={index === 0} onClick={() => move(index, -1)} />
              <RowAction title="Move down" label={`Move ${name} down`} icon={ArrowDown} disabled={index === sections.length - 1} onClick={() => move(index, 1)} />
              <RowAction title="Duplicate" label={`Duplicate ${name}`} icon={Copy} disabled={isFull}
                onClick={() => onDuplicate({ ...section, id: crypto.randomUUID(), name: `${name.slice(0, 75)} copy` })} />
              <RowAction title="Remove" label={`Remove ${name}`} icon={Trash2} disabled={sections.length === 1} onClick={() => remove(index)} />
            </div>
          </li>
        );
      })}
    </ol>
    {removed && <div className="flex flex-wrap items-center gap-1">
      <p role="status" className="text-sm text-muted-foreground">Removed {sectionName(removed.section)}.</p>
      <Button type="button" variant="ghost" size="sm" disabled={isFull} onClick={undoRemove}>Undo removal</Button>
    </div>}
  </>;
}
