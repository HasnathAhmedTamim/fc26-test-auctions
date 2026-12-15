import { Skeleton } from "@/components/ui/skeleton";
export default function LoadingDashboardPage() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-56" />
      <div className="grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton
            key={index}
            className="h-28 rounded-3xl border border-white/10"
          />
        ))}
      </div>
      <Skeleton className="h-64 rounded-3xl border border-white/10" />
    </div>
  );
}
