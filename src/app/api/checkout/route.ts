import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { logProtectedFailure } from "@/lib/protected-log";
import { isStripeConfigured } from "@/modules/billing/stripe";
import { createCheckoutSession } from "@/modules/billing/checkout";
import { isValidPlan } from "@/modules/billing/service";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }
  // O superadmin troca planos pelo admin; aqui ele mudaria a própria conta.
  if (session.user.role === "SUPERADMIN") {
    return NextResponse.json({ error: "Altere o plano pela ficha do cliente no admin." }, { status: 403 });
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      { error: "Pagamento indisponível: Stripe não configurado neste ambiente." },
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => null);
  const planKey = body?.planKey;
  if (!planKey || !isValidPlan(planKey) || planKey === "FREE") {
    return NextResponse.json({ error: "Plano inválido" }, { status: 400 });
  }

  // URL canônica do app (NEXTAUTH_URL) para os redirects de retorno do Stripe.
  // `new URL(req.url).origin` não serve: no dev do Next ele volta como
  // "https://localhost:3000" mesmo rodando em outra porta.
  const origin = process.env.NEXTAUTH_URL
    ? new URL(process.env.NEXTAUTH_URL).origin
    : new URL(req.url).origin;
  try {
    const checkout = await createCheckoutSession({
      tenantId: session.user.tenantId,
      planKey,
      customerEmail: session.user.email ?? undefined,
      origin,
    });
    return NextResponse.json({ url: checkout.url });
  } catch {
    logProtectedFailure("[checkout] falha ao iniciar o pagamento");
    return NextResponse.json(
      { error: "Não foi possível iniciar o pagamento. Tente novamente." },
      { status: 500 },
    );
  }
}
