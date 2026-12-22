import { Skeleton } from "@/components/ui/skeleton";

/** Só o painel da seção: título e menu de Configurações continuam na tela. */
export default function AdminSettingsLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Carregando a seção">
      <div className="space-y-2">
        <Skeleton className="h-7 w-64 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-48 w-full rounded-surface" />
    </div>
  );
}
