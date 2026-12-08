import type { Metadata } from "next";
import { Check, X } from "lucide-react";
import { requireTenant } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { tenantChecks, type Check as HealthCheck } from "@/lib/health";
import { getUsageSummary, type UsageSummary } from "@/modules/billing/usage";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getAccountRoles, isAffiliateOnly } from "@/modules/affiliates/roles";
import { AvatarPicker } from "@/components/ui/avatar-picker";
import { removeAvatar, updateAvatar } from "./actions";
import { ProfileForm } from "./ProfileForm";
import { RolesForm } from "./RolesForm";
import { PasswordForm } from "./PasswordForm";
import { SessionsForm } from "./SessionsForm";
import { ServiceAreaForm } from "./ServiceAreaForm";
import { getServiceArea } from "@/modules/lead-insights/service-area-store";
import { getTeamWhatsapp } from "@/modules/crm/team-whatsapp";
import { findWhatsappChannel } from "@/modules/whatsapp/instances";
import { TeamWhatsappForm } from "./TeamWhatsappForm";
import { teamLimits } from "@/modules/billing/team-limits";
import { WhatsappBlocklist } from "./WhatsappBlocklist";
import { listBlockedNumbers } from "@/modules/whatsapp/blocklist";
import { settingsAccess, type SettingsSectionKey } from "./sections";

export const metadata: Metadata = { title: "Configurações" };

/** Traduz o status cru do provedor que vem no `detail` do check de WhatsApp. */
const DETAIL_PT: Record<string, string> = {
  connected: "conectado",
  pending_qr: "aguardando QR",
  disconnected: "desconectado",
};

function CheckRow({ c }: { c: HealthCheck }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
            c.ok ? "bg-success text-white" : "bg-white/10 text-white/60"
          }`}
        >
          {c.ok ? <Check size={12} strokeWidth={3} /> : <X size={12} />}
        </span>
        <span className="truncate text-sm text-white/85">
          {c.label}
          {/* o ícone é decorativo: o estado precisa existir em texto */}
          <span className="sr-only">{c.ok ? " — pronto" : " — pendente"}</span>
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {c.detail && (
          <span className="font-mono text-micro uppercase tracking-wide text-white/55">
            {DETAIL_PT[c.detail] ?? c.detail}
          </span>
        )}
        {!c.ok && c.href && (
          <ButtonLink href={c.href} variant="outline" size="sm" aria-label={`Resolver: ${c.label}`}>
            Resolver
          </ButtonLink>
        )}
      </div>
    </li>
  );
}

function UsageBlock({ usage }: { usage: UsageSummary }) {
  const pct = usage.limit > 0 ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 100;
  const barTone = usage.atLimit ? "bg-danger" : pct >= 80 ? "bg-warn" : "bg-iris";

  return (
    <>
      <CardTitle
        hint="Mensagens que a IA respondeu neste mês. O chat de teste não conta."
        action={
          <span
            className={`font-mono text-micro uppercase tracking-[0.15em] ${
              usage.atLimit ? "text-danger" : "text-white/60"
            }`}
          >
            {usage.trialExpired
              ? "teste encerrado"
              : usage.outOfMessages
                ? "limite atingido"
                : `${usage.used.toLocaleString("pt-BR")} de ${usage.limit.toLocaleString("pt-BR")}`}
          </span>
        }
      >
        Uso atual
      </CardTitle>

      {/* Teste em andamento: o prazo pode acabar antes da cota, então ele vem
          antes do número — é a informação que decide o que a pessoa faz agora. */}
      {usage.isTrial && !usage.trialExpired && (
        <p className="mb-4 rounded-surface border border-white/10 bg-white/5 px-4 py-3 text-sm leading-relaxed text-white/85">
          Você está no período de teste: faltam{" "}
          <strong className="font-semibold text-white">
            {usage.trialDaysLeft} dia{usage.trialDaysLeft === 1 ? "" : "s"}
          </strong>
          {usage.trialEndsAt && <> (até {usage.trialEndsAt.toLocaleDateString("pt-BR")})</>}. Quando
          o prazo acabar, a IA para de responder e você escolhe um plano para continuar — seus
          contatos e conversas ficam salvos.
        </p>
      )}

      <div>
        <p className="font-mono text-micro uppercase tracking-[0.15em] text-white/55">
          Mensagens da IA · este mês
        </p>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <p className="font-display text-lg font-semibold text-white">
            {usage.used.toLocaleString("pt-BR")}
            <span className="text-white/55"> de {usage.limit.toLocaleString("pt-BR")}</span>
          </p>
          <span
            className={`font-mono text-micro uppercase tracking-[0.15em] ${
              usage.outOfMessages ? "text-danger" : "text-white/45"
            }`}
          >
            {pct}%
          </span>
        </div>
        <div aria-hidden className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
          <div className={`h-full rounded-full ${barTone}`} style={{ width: `${pct}%` }} />
        </div>

        <p className="mt-2 text-sm leading-relaxed text-white/85">
          {usage.trialExpired ? (
            <>
              Seu período de teste terminou e a IA parou de responder. As novas mensagens continuam
              chegando em Conversas, marcadas como “precisa de você”, e você pode responder à mão —
              escolha um plano para o agente voltar a atender sozinho.
            </>
          ) : usage.outOfMessages ? (
            <>
              Você chegou às {usage.limit.toLocaleString("pt-BR")} mensagens do plano{" "}
              {usage.plan.name} neste mês. A IA parou de responder automaticamente — as novas
              mensagens ficam registradas em Conversas, marcadas como “precisa de você”.
            </>
          ) : (
            <>
              Você usou {pct}% das mensagens do plano {usage.plan.name} neste mês.
              {usage.override && " (limite definido pelo suporte)"}
            </>
          )}
        </p>

        {usage.atLimit ? (
          usage.nextPlan ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-surface border border-white/10 bg-white/5 p-4">
              <p className="text-sm text-white/75">
                O plano <span className="font-medium text-white">{usage.nextPlan.name}</span>{" "}
                oferece {usage.nextPlan.messagesPerMonth.toLocaleString("pt-BR")} mensagens/mês.
              </p>
              <ButtonLink href="/planos" size="sm">
                Ver planos
              </ButtonLink>
            </div>
          ) : (
            <p className="mt-3 text-sm text-white/55">
              Você está no plano máximo. Fale com o suporte para aumentar o limite.
            </p>
          )
        ) : null}
      </div>
    </>
  );
}

/** Um assunto por cartão; em tela larga eles dividem a linha. */
function Block({ children, className }: { children: React.ReactNode; className?: string }) {
  return <Card className={cn("settings-surface min-w-0 p-5 lg:p-6", className)}>{children}</Card>;
}

function Columns({ children }: { children: React.ReactNode }) {
  return <div className="grid items-start gap-4 xl:grid-cols-2 lg:gap-5">{children}</div>;
}

/** Assunto dentro do painel do perfil: título pequeno, sem moldura própria. */
function Group({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <p className="mb-4 mt-0.5 text-xs text-white/55">{description}</p>
      {children}
    </section>
  );
}

/** Conta sem nome salvo é chamada pelo começo do e-mail, nunca pelo endereço inteiro. */
function nameFromEmail(email: string) {
  return email
    .split("@")[0]!
    .split(/[._+-]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
}

export default async function ConfiguracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ secao?: string | string[] }>;
}) {
  const { session, tenantId, member } = await requireTenant();
  const roles = await getAccountRoles(session.user.id);
  const affiliateOnly = isAffiliateOnly(roles);
  // SEG-05: blocos que são configuração da conta só para quem pode alterá-los.
  const access = settingsAccess(member, affiliateOnly);

  // Seção desconhecida ou sem permissão cai no perfil. Cada seção consulta só
  // o que mostra.
  const { secao } = await searchParams;
  const section: SettingsSectionKey =
    typeof secao === "string" && Object.hasOwn(access.sections, secao) && access.sections[secao as SettingsSectionKey]
      ? (secao as SettingsSectionKey)
      : "perfil";

  if (section === "seguranca") {
    return (
      <Columns>
        <Block>
          <CardTitle>Verificação em duas etapas</CardTitle>
          <ButtonLink href="/configuracoes/seguranca" variant="outline" size="sm">Gerenciar verificação</ButtonLink>
        </Block>
        <Block>
          <CardTitle hint="Recomendado a cada alguns meses.">Senha</CardTitle>
          <PasswordForm />
        </Block>
        <Block>
          <CardTitle hint="Trocar a senha também encerra as outras sessões.">Sessões</CardTitle>
          <SessionsForm />
        </Block>
      </Columns>
    );
  }
  if (section === "plano") return <PlanSection tenantId={tenantId} showTeam={access.team} />;
  if (section === "atendimento") {
    return <ServiceSection tenantId={tenantId} serviceArea={access.serviceArea} blocklist={access.integrations} />;
  }
  if (section === "status") return <StatusSection tenantId={tenantId} />;
  return <ProfileSection tenantId={tenantId} userId={session.user.id} roles={roles} />;
}

async function ProfileSection({
  tenantId,
  userId,
  roles,
}: {
  tenantId: string;
  userId: string;
  roles: Awaited<ReturnType<typeof getAccountRoles>>;
}) {
  const affiliateOnly = isAffiliateOnly(roles);
  // Direto do banco, não da sessão: o nome no JWT só atualiza no próximo
  // login, então relendo aqui o formulário sempre mostra o valor salvo.
  const [user, teamWhatsapp, qrChannel] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { tenantId, id: userId },
      select: { name: true, email: true, avatarUrl: true },
    }),
    affiliateOnly ? null : getTeamWhatsapp(tenantId, userId),
    affiliateOnly ? null : findWhatsappChannel(tenantId, "evolution"),
  ]);
  const renderedAt = new Date();
  const savedName = user.name?.trim();
  const displayName = savedName || nameFromEmail(user.email) || user.email;

  return (
    <Card className="settings-surface p-5 lg:p-7">
      <div className="flex items-center gap-4 border-b border-white/10 pb-6">
        <AvatarPicker url={user.avatarUrl} initials={initials(displayName)} upload={updateAvatar} remove={removeAvatar} />
        <div className="min-w-0">
          <h2 className="font-display truncate text-xl font-semibold text-white">{displayName}</h2>
          <p className="truncate text-sm text-white/60">{user.email}</p>
          <p className="mt-1 text-xs text-white/55">
            Clique na foto para alterar.{!savedName && " Preencha seu nome abaixo."}
          </p>
        </div>
      </div>

      <div className="pt-6">
        <ProfileForm name={user.name ?? ""} email={user.email} />
      </div>

      <div className="mt-6 grid gap-8 border-t border-white/10 pt-6 xl:grid-cols-2">
        {teamWhatsapp && (
          <Group title="Seu WhatsApp na equipe" description="Identifica você quando escreve no grupo de transbordo.">
            <TeamWhatsappForm
              phone={teamWhatsapp.phone}
              verifiedAt={teamWhatsapp.verifiedAt?.toISOString() ?? null}
              pendingPhone={teamWhatsapp.pendingPhone}
              codeExpiresAt={teamWhatsapp.codeExpiresAt?.toISOString() ?? null}
              codeValid={Boolean(teamWhatsapp.codeExpiresAt && teamWhatsapp.codeExpiresAt > renderedAt)}
              qrConnected={Boolean(qrChannel)}
            />
          </Group>
        )}
        <Group title="Como você usa o fechai" description="Define o que aparece no menu. Você pode marcar as duas.">
          <RolesForm usesProduct={roles.usesProduct} isAffiliate={roles.isAffiliate} />
        </Group>
      </div>
    </Card>
  );
}

async function PlanSection({ tenantId, showTeam }: { tenantId: string; showTeam: boolean }) {
  const [usage, limits] = await Promise.all([
    getUsageSummary(tenantId),
    showTeam ? teamLimits(tenantId) : null,
  ]);

  return (
    <Columns>
      <Block>
        <UsageBlock usage={usage} />
      </Block>
      {limits && (
        <Block>
          <CardTitle hint="Quem entra na conta, com que papel e em que unidades.">Equipe</CardTitle>
          <ul className="mb-4 space-y-1 text-sm text-white/70">
            <li>Pessoas: {limits.users.used} de {limits.users.limit}</li>
            <li>Unidades: {limits.units.used} de {limits.units.limit}</li>
            <li>Números de WhatsApp: {limits.whatsappNumbers.used} de {limits.whatsappNumbers.limit}</li>
          </ul>
          <ButtonLink href="/configuracoes/equipe" variant="outline" size="sm">Gerenciar equipe</ButtonLink>
        </Block>
      )}
    </Columns>
  );
}

async function ServiceSection({
  tenantId,
  serviceArea,
  blocklist,
}: {
  tenantId: string;
  serviceArea: boolean;
  blocklist: boolean;
}) {
  const [area, tenant, blocked] = await Promise.all([
    serviceArea ? getServiceArea(tenantId) : null,
    serviceArea ? prisma.tenant.findUnique({ where: { id: tenantId }, select: { city: true } }) : null,
    blocklist ? listBlockedNumbers(tenantId) : null,
  ]);

  return (
    <Columns>
      {serviceArea && (
        <Block>
          <CardTitle hintInline hint="Define o que é lead de fora do raio nos relatórios de qualidade dos leads.">
            Área de atendimento
          </CardTitle>
          <ServiceAreaForm baseCity={area?.baseCity ?? null} cities={area?.cities ?? []} suggestedCity={tenant?.city ?? null} />
        </Block>
      )}
      {blocked && (
        <Block>
          <WhatsappBlocklist blocked={blocked} />
        </Block>
      )}
    </Columns>
  );
}

async function StatusSection({ tenantId }: { tenantId: string }) {
  const checks = await tenantChecks(tenantId);
  const pending = checks.filter((c) => !c.ok).length;

  return (
    <Block>
      <CardTitle
        hint="Complete todos para o agente funcionar 100%."
        action={
          <span className="font-mono text-micro uppercase tracking-[0.15em] text-white/60">
            {pending === 0 ? "tudo pronto" : `${pending} pendente${pending > 1 ? "s" : ""}`}
          </span>
        }
      >
        Sua configuração
      </CardTitle>
      <ul className="grid gap-x-8 md:grid-cols-2">
        {checks.map((c) => (
          <CheckRow key={c.label} c={c} />
        ))}
      </ul>
    </Block>
  );
}
