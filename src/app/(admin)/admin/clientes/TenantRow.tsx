"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PlanKey } from "@prisma/client";
import { planOf } from "@/modules/billing/plans";
import type { PriceEntry } from "@/modules/billing/price";
import { calendarDateLabel } from "@/lib/calendar-date";
import { formatBRL } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import type { ClientSummary } from "@/modules/client-profile/summary-service";
import { ProfileProgress } from "./[tenantId]/ProfileProgress";
import { ImpersonateButton } from "./ImpersonateButton";
import { WHATSAPP_DOT, WHATSAPP_PT } from "./whatsapp-status";

type Props = {
  id: string;
  name: string;
  summary: ClientSummary;
  planKey: PlanKey;
  status: string;
  whatsappStatus: string;
  /** Se o WhatsApp por QR (Evolution) está liberado; o admin desliga para bloquear a conta. */
  evolutionWhatsappEnabled: boolean;
  /** Cota de mensagens/mês fixada fora do padrão do plano (null = usa o plano). */
  messageLimitOverride: number | null;
  /** Quanto paga hoje; `negotiated` = diferente da tabela por combinação. */
  price: { priceCents: number; negotiated: boolean };
  next: PriceEntry | null;
  /** Fim do período de teste (ISO); null = sem teste em andamento. */
  trialEndsAt: string | null;
  /** O plano da conta é de teste por tempo (hoje só o grátis). */
  planIsTrial: boolean;
  /** Tenant que contém um SUPERADMIN — conta de plataforma, não cliente. */
  isAdminAccount?: boolean;
  /** Usuário usado ao clicar em "Ver como" (dono da conta). */
  ownerUserId?: string;
  createdAt: string;
  counts: { users: number; leads: number; conversations: number };
};

/** Uma conta na tabela do admin. A edição fica na ficha do cliente, que a linha inteira abre. */
export function TenantRow(t: Props) {
  const router = useRouter();
  const href = `/admin/clientes/${t.id}`;
  const suspended = t.status === "suspended";
  const trialUntil = t.trialEndsAt ? new Date(t.trialEndsAt) : null;
  const trialActive = Boolean(trialUntil && trialUntil > new Date());
  const trialDaysLeft = trialActive
    ? Math.ceil((trialUntil!.getTime() - new Date().getTime()) / 86_400_000)
    : 0;
  const effectiveLimit = t.messageLimitOverride ?? planOf(t.planKey).messagesPerMonth;

  return (
    <tr
      className={`cursor-pointer border-t border-white/5 hover:bg-white/5 ${suspended ? "bg-danger/10" : ""}`}
      onClick={(event) => {
        // O nome é o link (teclado); o resto da linha só repete o atalho, sem atropelar botões.
        if (!(event.target as HTMLElement).closest("a, button")) router.push(href);
      }}
    >
      <td className="px-4 py-2.5">
        <p className="flex flex-wrap items-center gap-2 font-medium text-white">
          <Link href={href} className="underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-iris">
            {t.name}
          </Link>
          {t.isAdminAccount && <Badge tone="signal">admin</Badge>}
          {/* Teste em curso ao lado do nome: é o que decide se a conta responde
              hoje, então precisa ser visível sem abrir a ficha. */}
          {t.planIsTrial && trialActive && (
            <Badge tone="signal">
              teste · {trialDaysLeft}d
            </Badge>
          )}
          {t.planIsTrial && !trialActive && <Badge tone="danger">teste encerrado</Badge>}
        </p>
        <p className="font-mono text-micro uppercase tracking-wide text-white/45">
          {t.counts.users} usr · {t.counts.leads} leads · {t.counts.conversations} conv ·{" "}
          {t.createdAt}
        </p>
      </td>

      {/* Preço personalizado aparece sob o plano: quem varre a lista precisa
          ver que o valor daquela conta não é o de tabela, senão o ROI do
          relatório dela parece errado sem explicação. */}
      <td className="px-4 py-2.5 text-white/80">
        {planOf(t.planKey).name}
        {t.price.negotiated && (
          <span className="mt-0.5 block font-mono text-micro uppercase tracking-wide text-signal">
            {formatBRL(t.price.priceCents)}/mês
          </span>
        )}
        {t.next && <span className="mt-0.5 block text-xs text-white/55">{formatBRL(t.next.priceCents)} em {calendarDateLabel(t.next.startsOn)}</span>}
      </td>

      {/* Cota em texto: o override é a exceção, e só ele merece destaque. */}
      <td className="px-4 py-2.5">
        <span className="font-mono text-xs tabular-nums text-white/80">
          {effectiveLimit.toLocaleString("pt-BR")}
        </span>
        <span className="ml-1 font-mono text-micro uppercase tracking-wide text-white/40">
          msg/mês
        </span>
        {t.messageLimitOverride != null && (
          <span className="ml-1.5 font-mono text-micro uppercase tracking-wide text-signal">
            ajustado
          </span>
        )}
      </td>

      <td className="px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-micro uppercase tracking-wide text-white/60">
          <span
            aria-hidden
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${WHATSAPP_DOT[t.whatsappStatus] ?? "bg-white/25"}`}
          />
          {WHATSAPP_PT[t.whatsappStatus] ?? t.whatsappStatus}
        </span>
        {!t.evolutionWhatsappEnabled && (
          <span className="ml-1.5 font-mono text-micro uppercase tracking-wide text-signal">
            QR desligado
          </span>
        )}
      </td>

      <td className="px-4 py-2.5">
        <Badge tone={suspended ? "danger" : "success"}>{suspended ? "Suspenso" : "Ativo"}</Badge>
      </td>

      <td className="min-w-40 px-4 py-2.5">
        <ProfileProgress percent={t.summary.completeness.percent} />
        <span className="mt-1 block text-xs text-white/55">{t.summary.ownerName ?? "Sem responsável"}</span>
      </td>

      <td className="px-4 py-2.5 text-right">
        <ImpersonateButton iconOnly tenantName={t.name} userId={t.ownerUserId} isAdminAccount={Boolean(t.isAdminAccount)} suspended={suspended} />
      </td>
    </tr>
  );
}
