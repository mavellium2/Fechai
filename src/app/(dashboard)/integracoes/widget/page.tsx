import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { ensureTenantWidgetDeployed } from "@/lib/widget/deploy";
import { SnippetBox } from "../SnippetBox";
import { IntegrationShell } from "../_components/IntegrationShell";

export const metadata: Metadata = { title: "Botão no seu site · Integrações" };

export default async function WidgetPage() {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      widgetColor: true,
      widgetGreeting: true,
      widgetIconType: true,
      widgetIconEmoji: true,
      widgetIconUrl: true,
      widgetShape: true,
      widgetBorderColor: true,
      widgetEnabled: true,
    },
  });

  // Publica o widget.js do tenant na CDN na primeira visita — sem comando
  // manual. No-op se já foi publicado (ver ensureTenantWidgetDeployed).
  await ensureTenantWidgetDeployed(tenantId);

  return (
    <IntegrationShell
      tenantId={tenantId}
      impersonating={member.impersonating}
      title="Botão no seu site"
      hint="Um código pronto para colar — quem visita o site fala com o agente sem sair da página."
    >
      <SnippetBox
        tenantId={tenantId}
        widgetEnabled={tenant?.widgetEnabled ?? false}
        widgetColor={tenant?.widgetColor ?? "#6d5ef8"}
        widgetGreeting={tenant?.widgetGreeting ?? "Olá! Como posso ajudar?"}
        widgetIconType={tenant?.widgetIconType ?? "emoji"}
        widgetIconEmoji={tenant?.widgetIconEmoji ?? "💬"}
        widgetIconUrl={tenant?.widgetIconUrl ?? null}
        widgetShape={tenant?.widgetShape ?? "circle"}
        widgetBorderColor={tenant?.widgetBorderColor ?? null}
      />
    </IntegrationShell>
  );
}
