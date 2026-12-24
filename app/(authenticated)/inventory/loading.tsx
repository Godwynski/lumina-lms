export default function CatalogSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm h-16 w-full" />
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm h-12 w-1/2" />
      <div className="space-y-2 mt-4">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-24 w-full rounded-lg bg-muted border border-border" />
        ))}
      </div>
    </div>
  );
}
