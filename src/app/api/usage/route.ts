import { logProtectedFailure } from "@/lib/protected-log";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { isArea } from "@/modules/product-usage/areas";
import { recordVisit } from "@/modules/product-usage/track";

export const runtime = "nodejs";

/** Marca que a pessoa abriu uma tela do painel. Só conta o uso dela mesma. */
export async function POST(request: Request) {
  const access = await requirePermission("conversas:ver").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  if (!access) return new Response(null, { status: 403 });

  const body = await request.json().catch(() => null);
  if (!isArea(body?.area)) return new Response(null, { status: 400 });
  await recordVisit({ tenantId: access.tenantId, userId: access.member.userId, area: body.area }).catch(() => {
    logProtectedFailure("[uso] não foi possível registrar a visita");
  });
  return new Response(null, { status: 204 });
}
