import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { rateLimit, formatWait } from "@/lib/rate-limit";
import { passesTurnstile } from "@/lib/turnstile";
import { readDraft, saveDraft } from "@/modules/signup/draft";
import { draftFormSchema } from "@/modules/signup/draft-form";
import { signupBlock } from "@/modules/signup/gate";

const schema = z.object({
  form: draftFormSchema,
  step: z.number().int().min(1).max(3),
  token: z.string().max(200).optional(),
  turnstileToken: z.string().max(2048).optional(),
});

/**
 * Chamada a cada tela do /cadastro. Antes de ter um rascunho, confere se a
 * pessoa pode abrir uma conta; depois, só guarda onde ela parou. O rascunho só
 * existe para quem autorizou contato pelo WhatsApp.
 */
export async function POST(req: Request) {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "desconhecido";
  const limit = await rateLimit("register:draft", ip, 40, 60 * 60);
  if (!limit.allowed) {
    return NextResponse.json({ error: `Muitas tentativas. Tente de novo em ${formatWait(limit.retryAfterSeconds)}.` }, { status: 429 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  const { form, step, token, turnstileToken } = parsed.data;

  const owned = token ? await readDraft(token) : null;
  if (!owned || owned.email !== form.email) {
    if (!(await passesTurnstile(turnstileToken, ip))) {
      return NextResponse.json({ error: "Não conseguimos confirmar que você não é um robô. Recarregue a página e tente de novo." }, { status: 400 });
    }
    const block = await signupBlock(form.email, form.jobFunction);
    if (block) return NextResponse.json({ block });
  }

  if (!form.whatsappOptIn) return NextResponse.json({});
  return NextResponse.json({ token: await saveDraft(form, step) });
}
