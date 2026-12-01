export default function Loading() {
  return (
    <div className="w-full pb-12 animate-pulse">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-96 w-full bg-muted rounded-2xl sm:h-56 lg:col-span-4 lg:h-[26rem]" />
        <div className="h-[26rem] w-full bg-muted rounded-2xl lg:col-span-8" />
      </div>
    </div>
  );
}
