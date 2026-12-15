import { Skeleton } from "@/components/ui/skeleton";
export default function LoadingAuctionRoomPage() {
  return (
    <section className="p-6">
      <div className="grid gap-6 xl:grid-cols-12">
        <Skeleton className="h-96 rounded-3xl border border-white/10 xl:col-span-5" />
        <Skeleton className="h-96 rounded-3xl border border-white/10 xl:col-span-4" />
        <Skeleton className="h-96 rounded-3xl border border-white/10 xl:col-span-3" />
      </div>
    </section>
  );
}
