import { Skeleton } from "@/components/ui/skeleton";

export default function AdminAgentsLoading() {
  return (
    <div role="status" aria-label="Carregando os agentes" className="w-full space-y-6">
      <div className="space-y-3"><Skeleton className="h-8 w-40" /><Skeleton className="h-4 w-96 max-w-full" /></div>
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-6 w-full max-w-prose" />
      <Skeleton className="h-10 w-full" />
      {[0, 1, 2].map((item) => <Skeleton key={item} className="h-36 w-full rounded-surface" />)}
    </div>
  );
}
