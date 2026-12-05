import { auth } from "@/auth";
import { getImpersonation } from "@/lib/impersonation";
import { isArea } from "@/modules/product-usage/areas";
import { recordVisit } from "@/modules/product-usage/track";

export const runtime = "nodejs";

/** Marca que a pessoa abriu uma tela do painel. Só conta o uso dela mesma. */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return new Response(null, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!isArea(body?.area)) return new Response(null, { status: 400 });
  // O suporte navegando não é uso do cliente.
  if (session.user.role !== "SUPERADMIN" && !(await getImpersonation())) {
    await recordVisit({ tenantId: session.user.tenantId, userId: session.user.id, area: body.area }).catch((error) => {
      console.error("[uso] não foi possível registrar a visita", error);
    });
  }
  return new Response(null, { status: 204 });
}
