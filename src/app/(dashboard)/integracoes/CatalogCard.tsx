import type { ReactNode } from "react";
import { Badge, StatusDot } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { CardStatus, IntegrationState } from "@/modules/integrations/overview";

const STATE_VIEW: Record<IntegrationState, { label: string; tone: "success" | "warn" | "neutral" }> = {
  connected: { label: "Conectado", tone: "success" },
  disconnected: { label: "Desconectado", tone: "neutral" },
  attention: { label: "Atenção", tone: "warn" },
  disabled: { label: "Desativado", tone: "neutral" },
};

/** Texto do botão: o estado decide, o mesmo texto vale em todos os cartões. */
function actionLabel(status: CardStatus): string | null {
  if (!status.actionable) return null;
  switch (status.state) {
    case "disconnected":
      return "Conectar";
    case "disabled":
      return "Ativar";
    default:
      return "Configurar";
  }
}

export function CatalogCard({
  name,
  description,
  icon,
  href,
  status,
  soon,
}: {
  name: string;
  description: string;
  icon: ReactNode;
  href?: string;
  status?: CardStatus;
  /** Integração que ainda não existe: sem estado e sem botão. */
  soon?: boolean;
}) {
  const view = status ? STATE_VIEW[status.state] : null;
  const label = status ? actionLabel(status) : null;
  return (
    <Card className={soon ? "flex flex-col gap-4 p-5 opacity-70" : "flex flex-col gap-4 p-5"}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 shrink-0">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium text-white">{name}</h3>
          <p className="mt-1 text-xs text-white/60">{description}</p>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {soon ? (
            <Badge>em breve</Badge>
          ) : (
            view && (
              <>
                <StatusDot tone={view.tone}>{view.label}</StatusDot>
                {status?.detail && <p className="mt-1 text-xs text-white/50">{status.detail}</p>}
              </>
            )
          )}
        </div>
        {href && label && (
          <ButtonLink href={href} size="sm" variant={status?.state === "disconnected" ? "soft" : "outline"}>
            {label}
          </ButtonLink>
        )}
      </div>
    </Card>
  );
}
