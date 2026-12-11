import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { activateAgent, finishWithoutConnecting, requestHelp, syncConnection } from "@/modules/onboarding-chat/activation";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";

const schema = z.object({ action: z.enum(["sync", "activate", "later", "help"]) });

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Etapa do WhatsApp no onboarding. A conexão usa as actions e a rota de /integracoes. */
export async function POST(req: Request) {
  if (!chatOnboardingEnabled()) return reply({ error: "Indisponível." }, 404);

  let context: Awaited<ReturnType<typeof requirePermission>>;
  try {
    context = await requirePermission("conta:gerenciar");
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return reply({ error: error.message }, 403);
  }
  const { tenantId, member } = context;

  // Só JSON: um formulário de outro site não consegue mandar este tipo.
  const json = req.headers.get("content-type")?.startsWith("application/json") ? await req.json().catch(() => null) : null;
  const parsed = schema.safeParse(json);
  if (!parsed.success) return reply({ error: "Solicitação inválida." }, 400);
  const { action } = parsed.data;

  if (action === "help" && !(await rateLimit("onboarding:ajuda", tenantId, 3, 3600)).allowed) {
    return reply({ error: "Seu pedido já está registrado." }, 429);
  }

  const result =
    action === "sync"
      ? await syncConnection(tenantId, member)
      : action === "activate"
        ? await activateAgent(tenantId)
        : action === "later"
          ? await finishWithoutConnecting(tenantId)
          : await requestHelp(tenantId);
  if (!result.ok) return reply({ error: result.error }, result.code);

  if (action === "activate" || action === "later") {
    for (const path of ["/inicio", "/agentes", "/integracoes"]) revalidatePath(path);
  }
  return reply(result);
}
