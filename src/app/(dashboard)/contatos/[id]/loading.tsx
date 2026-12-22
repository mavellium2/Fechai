import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-[86rem] space-y-4" role="status" aria-label="Carregando o contato">
      <Skeleton className="h-32 w-full rounded-surface" />
      <Skeleton className="h-11 w-72" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <Skeleton className="h-72 rounded-surface" />
        <Skeleton className="h-72 rounded-surface" />
      </div>
    </div>
  );
}
