import { Skeleton } from "@/components/ui/skeleton";

export default function AgentIntelligenceLoading() {
  return (
    <div role="status" aria-label="Carregando o agente" className="w-full space-y-4">
      <div className="space-y-3"><Skeleton className="h-4 w-20" /><Skeleton className="h-8 w-56" /><Skeleton className="h-4 w-96 max-w-full" /></div>
      <Skeleton className="h-11 w-full" />
      <div className="grid gap-4 lg:h-[calc(100dvh-19.5rem)] lg:min-h-[36rem] lg:grid-cols-[minmax(0,1fr)_21rem] 2xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Skeleton className="h-[50rem] min-[960px]:h-[42rem] rounded-surface lg:h-full" />
        <Skeleton className="h-96 rounded-surface lg:h-full" />
      </div>
    </div>
  );
}
