import { Skeleton } from "@/components/ui/skeleton";
import { Container } from "@/components/layout/container";

export default function LoadingTournamentsPage() {
  return (
    <section className="py-10" role="status" aria-label="Loading tournaments">
      <Container className="space-y-6">
        <Skeleton className="h-10 w-60" />
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-3xl border border-white/10" />
          ))}
        </div>
      </Container>
    </section>
  );
}
