import { prisma } from "@/lib/prisma";

/** Aparência do botão de chat no site do cliente (cores, ícone, forma e saudação). */
export async function readWidgetSettings(tenantId: string) {
  return prisma.tenant.findUnique({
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
}
