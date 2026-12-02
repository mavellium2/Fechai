import { requireProductAccess } from "@/lib/require-product";
import { requirePagePermission } from "@/lib/session";

/** Porteira do produto: a fila é do agente, quem só afilia não tem. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireProductAccess();
  // Papel na equipe (SEG-05): sem a permissão, a área não existe para a pessoa.
  await requirePagePermission("perguntas:ver");
  return <>{children}</>;
}
