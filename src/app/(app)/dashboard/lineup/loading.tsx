import { Skeleton } from "@/components/ui/skeleton";

export default function LoadingLineupPage() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading lineup">
      <Skeleton className="h-9 w-48" />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Skeleton className="h-[520px] rounded-3xl border border-white/10" />
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      </div>
    </div>
  );
}
