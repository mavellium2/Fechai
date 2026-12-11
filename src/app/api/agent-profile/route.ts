import { NextResponse } from "next/server";
import { z } from "zod";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { setProfileField } from "@/modules/agent-profile/service";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";

const schema = z.object({ field: z.string().max(40), value: z.unknown() });

/** Edição direta da ficha (clique no campo). `value: null` apaga. */
export async function PATCH(req: Request) {
  if (!chatOnboardingEnabled()) return NextResponse.json({ error: "Indisponível." }, { status: 404 });

  let tenantId: string;
  try {
    ({ tenantId } = await requirePermission("conta:gerenciar"));
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });

  const saved = await setProfileField(tenantId, { field: parsed.data.field, value: parsed.data.value ?? null, origin: "form", confirmed: true });
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: 400 });
  return NextResponse.json({ profile: saved.profile });
}
