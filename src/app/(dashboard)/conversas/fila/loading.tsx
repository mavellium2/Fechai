import { LoadingDots } from "@/components/ui/loading-dots";

export default function Loading() {
  return <div className="flex justify-center py-16" role="status" aria-label="Carregando a fila"><LoadingDots /></div>;
}
