'use client';

export function ChartSkeleton({ title }: { title: string }) {
  return (
    <div className="w-full h-[280px] flex flex-col animate-pulse">
      <div className="flex items-center justify-between mb-6 px-1">
        <div className="flex flex-col gap-0.5">
          <p className="text-[0.6875rem] font-black uppercase tracking-[0.3em] text-muted-foreground">{title}</p>
          <div className="h-0.5 w-4 bg-muted/20" />
        </div>
      </div>
      <div className="flex-1 w-full bg-muted/5 rounded-xl border border-dashed border-border/10" />
    </div>
  );
}
