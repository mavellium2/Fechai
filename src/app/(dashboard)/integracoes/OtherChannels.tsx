import { AtSign, Globe } from "lucide-react";
import type { Tenant } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SnippetBox } from "./SnippetBox";

type WidgetSettings = Pick<Tenant, "widgetEnabled" | "widgetColor" | "widgetGreeting" | "widgetIconType" | "widgetIconEmoji" | "widgetIconUrl" | "widgetShape" | "widgetBorderColor">;

/** O botão no site e o Instagram (em breve). `AtSign` e não um ícone de marca: o lucide removeu os logos de terceiros. */
export function OtherChannels({ tenantId, tenant }: { tenantId: string; tenant: WidgetSettings | null }) {
  return (
    <section className="space-y-3">
      <h2 className="font-display text-lg font-semibold text-white">Outros canais</h2>
      <p className="max-w-prose text-sm text-white/60">
        Seu agente pode atender em mais de um lugar. O que estiver ligado usa a mesma persona e a
        mesma base de conhecimento.
      </p>

      <Card className="p-0">
        {/* `<details>` nativo: abre sem JS, é navegável por teclado e não
            precisa de estado nem de biblioteca de acordeão. Fechado por
            padrão — quem quer instalar abre e vê o código. */}
        <details className="group">
          <summary className="flex cursor-pointer flex-wrap items-center gap-3 rounded-surface p-4 transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris">
            <Globe size={18} aria-hidden className="text-iris" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-white">Botão no seu site</span>
              <span className="block text-xs text-white/55">
                Um código pronto para colar — quem visita o site fala com o agente sem sair da
                página.
              </span>
            </span>
            <span className="font-mono text-micro uppercase tracking-wide text-white/50 group-open:hidden">
              abrir
            </span>
            <span className="hidden font-mono text-micro uppercase tracking-wide text-white/50 group-open:inline">
              fechar
            </span>
          </summary>
          <div className="border-t border-white/10 p-4">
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
          </div>
        </details>
      </Card>

      <Card className="flex flex-wrap items-center gap-3 p-4 opacity-70">
        <AtSign size={18} aria-hidden className="text-white/50" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-white/80">Instagram Direct</span>
          <span className="block text-xs text-white/50">
            Responder mensagens do Direct com o mesmo agente.
          </span>
        </span>
        <Badge>em breve</Badge>
      </Card>
    </section>
  );
}
