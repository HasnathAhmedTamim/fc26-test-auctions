import { Skeleton } from "@/components/ui/skeleton";

export default function LoadingProfilePage() {
  return (
    <div className="max-w-xl space-y-4" role="status" aria-label="Loading profile">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-12" />
      <Skeleton className="h-12" />
      <Skeleton className="h-12" />
      <Skeleton className="h-11 w-32" />
    </div>
  );
}
