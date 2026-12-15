import { Skeleton } from "@/components/ui/skeleton";
export default function LoadingPlayerDetailsPage() {
  return (
    <section className="py-10">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-[420px_1fr] lg:px-8">
        <Skeleton className="h-130 rounded-3xl border border-white/10" />
        <div className="space-y-5">
          <Skeleton className="h-44 rounded-3xl border border-white/10" />
          <Skeleton className="h-72 rounded-3xl border border-white/10" />
          <Skeleton className="h-72 rounded-3xl border border-white/10" />
        </div>
      </div>
    </section>
  );
}
