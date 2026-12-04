import { requireProductAccess } from "@/lib/require-product";
import { requirePagePermission } from "@/lib/session";

/**
 * Unidades são do produto e só para quem gerencia
 * pessoas (SEG-06/07). Sem a permissão, a tela não existe.
 */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireProductAccess();
  await requirePagePermission("usuarios:gerenciar");
  return <>{children}</>;
}
