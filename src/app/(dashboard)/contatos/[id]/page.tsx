import type { Metadata } from "next";
import { hasMessagingChannel } from "@/modules/instagram/identity";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CalendarPlus, MessageSquare } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { displayName } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requirePagePermission } from "@/lib/session";
import { HISTORY_TOPICS } from "@/modules/contacts/history";
import { loadContactProfile } from "@/modules/contacts/profile";
import { crmOriginLabel } from "@/modules/crm/lead-origin";
import { listCrmUsers } from "@/modules/crm/board";
import { NICHES } from "@/modules/client-profile/niches";
import { listFunnels } from "@/modules/opportunities/board";
import { getWhatsAppProviderForInstance } from "@/modules/whatsapp/meta-config";
import { isReadyChannel, listWhatsappChannels } from "@/modules/whatsapp/instances";
import { memberUnitScope } from "@/modules/units/units";
import { cn } from "@/lib/utils";
import { SendMessageDialog } from "../SendMessageDialog";
import { ContactHeader } from "./ContactHeader";
import { DataTab } from "./DataTab";
import { HISTORY_PAGE, HistoryTab } from "./HistoryTab";
import { EXPORT_ERRORS, PrivacyTab } from "./PrivacyTab";
import { SummaryTab } from "./SummaryTab";

export const metadata: Metadata = { title: "Contato" };

const TABS = [{ key: "resumo", label: "Resumo" }, { key: "historico", label: "Histórico" }, { key: "dados", label: "Dados" }, { key: "privacidade", label: "Privacidade" }] as const;

/** Endereços das cinco seções anteriores. */
const OLD_SECTIONS: Record<string, string> = {
  visao: "", linha: "?aba=historico", historico: "?aba=historico", oportunidades: "?aba=historico&tipo=oportunidades",
  perfil: "?aba=dados", ligacoes: "?aba=dados",
};

const INTERESTS = NICHES.odontologia.specialties.map(({ value, label }) => ({ value, label }));

export default async function ContatoPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Partial<Record<"aba" | "secao" | "tipo" | "paciente" | "ate" | "marcar" | "exportacao" | "impacto", string | string[]>>>;
}) {
  const { tenantId, member } = await requirePagePermission("conversas:ver");
  const canAttend = hasPermission(member, "conversas:atender");
  const [{ id }, query, scope, tenant] = await Promise.all([
    params,
    searchParams,
    memberUnitScope(tenantId, member),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { crmEnabled: true, status: true } }),
  ]);
  if (typeof query.secao === "string" && Object.hasOwn(OLD_SECTIONS, query.secao)) redirect(`/contatos/${encodeURIComponent(id)}${OLD_SECTIONS[query.secao]}`);
  const showCrm = Boolean(tenant?.crmEnabled && tenant.status === "active" && hasPermission(member, "crm:ver"));
  const canOperate = showCrm && hasPermission(member, "crm:operar");
  const [contact, channels] = await Promise.all([
    loadContactProfile({ tenantId, leadId: id, scope, showCrm }),
    listWhatsappChannels(tenantId),
  ]);
  if (!contact) notFound();
  const [funnels, users] = await Promise.all([
    contact.funnels ? listFunnels(tenantId) : [],
    listCrmUsers(tenantId),
  ]);

  const now = new Date();
  const { lead, patients, overview } = contact;
  const typed = lead.name?.trim();
  const name = !typed ? "Sem nome" : lead.nameEditedAt ? typed : displayName(typed);
  const canManagePrivacy = tenant?.status === "active" && !member.impersonating
    && member.actorUserId === member.userId && hasPermission(member, "pacientes:lgpd");
  const tabs = TABS.filter((item) => item.key !== "privacidade" || canManagePrivacy);
  const exportError = EXPORT_ERRORS.find((error) => error === query.exportacao);
  // Os formulários de privacidade voltam para `?secao=privacidade` ou `?exportacao=`.
  const askedTab = query.aba ?? (query.secao === "privacidade" || exportError ? "privacidade" : undefined);
  const tab = tabs.find((item) => item.key === askedTab)?.key ?? "resumo";
  const base = `/contatos/${lead.id}`;
  const askedToStop = lead.conversation?.followUpReason === "stop";
  const connected = channels.some(
    (c) => (!scope?.ids || scope.ids.includes(c.unitId ?? scope.primaryId))
      && isReadyChannel(c) && getWhatsAppProviderForInstance(c).isConfigured(),
  );
  // "Alto valor" é um elogio, não um aviso.
  const warnings = overview.moods.filter((mood) => !(mood.key === "money" && mood.level === "good"));
  // "Inativo" só com consulta registrada: cadastro sem movimento não prova nada.
  const inactive = contact.situation === "patient_inactive" && Boolean(overview.lastVisit);

  return (
    <div className="mx-auto w-full max-w-[86rem] space-y-4">
      <ButtonLink variant="ghost" size="sm" className="min-h-11" href="/contatos"><ArrowLeft size={14} aria-hidden />Todos os contatos</ButtonLink>
      <ContactHeader name={name} phone={lead.phone} owner={lead.ownerName} origin={crmOriginLabel(lead.originChannel, Boolean(lead.adOrigin))}
        value={contact.value} warnings={warnings} tracked={Boolean(overview.lastVisit || overview.nextVisit)}
        badges={<>
          {inactive && <Badge tone="neutral">Inativo</Badge>}
          {(lead.optOutAt || askedToStop) && <Badge tone="warn">Não enviar disparos</Badge>}
          {patients.length > 1 && <Badge tone="iris">{patients.length} pacientes neste número</Badge>}
        </>}
        actions={<>
          {canAttend && !hasMessagingChannel(connected, lead.phone)
            ? <ButtonLink variant="cta" className="min-h-11 text-ink" href="/whatsapp"><MessageSquare size={16} aria-hidden />Conectar WhatsApp</ButtonLink>
            : lead.conversation
              ? <ButtonLink variant="cta" className="min-h-11 text-ink" href={`/conversas?id=${lead.conversation.id}`}><MessageSquare size={16} aria-hidden />Conversar</ButtonLink>
              : canAttend && <SendMessageDialog contact={{ id: lead.id, name: lead.name ?? "", phone: lead.phone, isSandbox: false, lastInboundAt: null }} canSend primaryLabel="Conversar" />}
          {canOperate && !lead.optOutAt && !askedToStop && (
            <ButtonLink variant="action" className="min-h-11" href={`${base}?marcar=1#proximo-contato`}><CalendarPlus size={16} aria-hidden />Marcar retorno</ButtonLink>
          )}
        </>} />

      <nav aria-label="Abas do contato" className="flex gap-1 border-b border-ink/10 panel:border-white/10">
        {tabs.map((item) => (
          <Link key={item.key} href={item.key === "resumo" ? base : `${base}?aba=${item.key}`} aria-current={tab === item.key ? "page" : undefined}
            className={cn("-mb-px flex min-h-11 items-center border-b-2 px-4 text-sm font-medium",
              tab === item.key ? "border-signal-ink text-white panel:border-signal" : "border-transparent text-white/70 hover:text-white")}>
            {item.label}
          </Link>
        ))}
      </nav>

      {tab === "resumo" && (
        <SummaryTab contact={contact} base={base} users={users} funnels={funnels} interests={INTERESTS} showCrm={showCrm} canOperate={canOperate}
          name={name} startOpen={query.marcar === "1"} now={now} />
      )}
      {tab === "historico" && (
        <HistoryTab contact={contact} canAttend={canAttend} base={base} now={now}
          topic={HISTORY_TOPICS.find((item) => item.value === query.tipo)?.value}
          patient={typeof query.paciente === "string" ? query.paciente : undefined}
          limit={Math.max(HISTORY_PAGE, Math.min(500, Number(query.ate) || HISTORY_PAGE))} />
      )}
      {tab === "dados" && <DataTab contact={contact} tenantId={tenantId} users={users} canAttend={canAttend} canOperate={canOperate} showCrm={showCrm} />}
      {tab === "privacidade" && (
        <PrivacyTab tenantId={tenantId} member={member} leadId={lead.id} base={base} showImpact={query.impacto === "1"} exportError={exportError}
          canReview={canManagePrivacy && (member.teamRole === "OWNER" || member.teamRole === "ADMIN")}
          canSuppress={/^\+?\d{8,15}$/.test(lead.phone) && !lead.optOutAt && !askedToStop} />
      )}
    </div>
  );
}
