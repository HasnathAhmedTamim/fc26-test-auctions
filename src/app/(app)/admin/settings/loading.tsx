import { Skeleton } from "@/components/ui/skeleton";
import { Container } from "@/components/layout/container";

export default function LoadingAdminSettingsPage() {
  return (
    <section className="py-10" role="status" aria-label="Loading settings">
      <Container className="max-w-3xl space-y-4">
        <Skeleton className="h-10 w-60" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20 rounded-3xl border border-white/10" />
        ))}
      </Container>
    </section>
  );
}
