export default function Loading() {
  return (
    <div className="w-full pb-12 animate-pulse">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <div className="xl:col-span-8 h-80 w-full bg-muted rounded-2xl" />
        <div className="xl:col-span-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <div className="h-24 w-full bg-muted rounded-xl" />
          <div className="h-28 w-full bg-muted rounded-xl" />
        </div>
      </div>
    </div>
  );
}
