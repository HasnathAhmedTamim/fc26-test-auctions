import { Skeleton } from "@/components/ui/skeleton";
export default function LoadingAdminPage() {
  return (
    <section className="py-10">
      <div className="mx-auto max-w-7xl space-y-6 px-4 sm:px-6 lg:px-8">
        <Skeleton className="h-10 w-60" />
        <div className="grid gap-8 lg:grid-cols-[380px_1fr]">
          <Skeleton className="h-96 rounded-3xl border border-white/10" />
          <Skeleton className="h-96 rounded-3xl border border-white/10" />
        </div>
      </div>
    </section>
  );
}
