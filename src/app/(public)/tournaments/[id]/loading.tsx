import { Skeleton } from "@/components/ui/skeleton";
import { Container } from "@/components/layout/container";

export default function LoadingTournamentDetailPage() {
  return (
    <section className="py-10">
      <Container className="space-y-6">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24 rounded-2xl border border-white/10" />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-80 rounded-3xl border border-white/10" />
          <Skeleton className="h-80 rounded-3xl border border-white/10" />
        </div>
      </Container>
    </section>
  );
}
