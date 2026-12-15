import { Skeleton } from "@/components/ui/skeleton";

export default function LoadingAchievementsPage() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading achievements">
      <Skeleton className="h-9 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-3xl border border-white/10" />
        ))}
      </div>
    </div>
  );
}
