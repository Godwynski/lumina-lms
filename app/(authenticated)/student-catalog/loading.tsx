import { Skeleton } from '@/components/ui/skeleton';
export default function CatalogSkeletonView() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-64 rounded-lg" />
        <Skeleton className="h-4 w-96 rounded-md opacity-40" />
      </div>
      <div className="h-12 w-full rounded-xl border border-border/40 bg-muted/20" />
      <div className="space-y-3">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="h-20 w-full rounded-xl border border-border/40 bg-muted/10" />
        ))}
      </div>
    </div>
  );
}
