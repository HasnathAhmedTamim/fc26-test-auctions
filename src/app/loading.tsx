import { Skeleton } from "@/components/ui/skeleton";
import { Container } from "@/components/layout/container";

export default function LoadingHomePage() {
  return (
    <div role="status" aria-label="Loading">
      <section className="py-16">
        <Container className="grid gap-8 lg:grid-cols-2">
          <div className="space-y-4">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-16 w-full max-w-md" />
            <Skeleton className="h-16 w-4/5 max-w-sm" />
            <Skeleton className="h-5 w-full max-w-lg" />
            <div className="flex gap-3 pt-2">
              <Skeleton className="h-11 w-36" />
              <Skeleton className="h-11 w-36" />
            </div>
          </div>
          <Skeleton className="h-72 rounded-3xl border border-white/10" />
        </Container>
      </section>
      <Container className="grid gap-4 pb-16 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-64 rounded-3xl border border-white/10" />
        ))}
      </Container>
    </div>
  );
}
