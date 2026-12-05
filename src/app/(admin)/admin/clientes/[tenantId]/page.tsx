import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireSuperadmin } from "@/lib/session";
import { dateTimeLabel } from "@/lib/format";
import { planOf } from "@/modules/billing/plans";
import { getTenantAccount } from "@/modules/admin/service";
import { summarizeWhatsappStatus } from "@/modules/whatsapp/instances";
import { describeValue, FIELD_LABELS, type OpeningHours, type ProfileSection } from "@/modules/client-profile/fields";
import { nicheOf } from "@/modules/client-profile/niches";
import { mainContacts, shortName } from "@/modules/client-profile/people";
import { lastAccessOf, listPeople } from "@/modules/client-profile/people-service";
import { displayName } from "@/modules/client-profile/roles";
import { RELATIONSHIP_FIELDS, RELATIONSHIP_LABELS } from "@/modules/client-profile/relationship";
import { parseContext } from "@/modules/client-profile/context";
import { listMedia } from "@/modules/client-profile/media-service";
import { USAGE_PERIODS, loadFechaiUsage, type UsagePeriod } from "@/modules/product-usage/service";
import { todayInBrazil } from "@/modules/client-profile/profile-view";
import { lastContactWith } from "@/modules/client-profile/timeline";
import { loadTimeline } from "@/modules/client-profile/timeline-service";
import { listMavelliumPeople, loadClientSummaries } from "@/modules/client-profile/summary-service";
import { listRoles } from "@/modules/client-profile/roles-service";
import { getClientProfile } from "@/modules/client-profile/service";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SectionNav } from "@/components/ui/section-nav";
import { ImpersonateButton } from "../ImpersonateButton";
import { AccountAccess } from "./AccountAccess";
import { AccountAdmin } from "./AccountAdmin";
import { PlanPanel } from "./PlanPanel";
import { CompletenessPanel } from "./CompletenessPanel";
import { BusinessForm } from "./BusinessForm";
import { InsightForm } from "./InsightForm";
import { IdentificationForm } from "./IdentificationForm";
import { MediaPanel } from "./MediaPanel";
import { PartnersForm } from "./PartnersForm";
import { SuppliersPanel } from "./SuppliersPanel";
import { LEGACY_FIELDS, type Service } from "@/modules/client-profile/suppliers";
import { listClientSuppliers, listCompanyNames } from "@/modules/client-profile/suppliers-service";
import { contextText } from "@/modules/client-profile/context";
import { PersonForm } from "./PersonForm";
import { PersonPhoto } from "./PersonPhoto";
import { TimelinePanel } from "./TimelinePanel";
import { UsageView } from "./UsageView";
import { PersonView } from "./PersonView";
import { personHref, personKey } from "./profile-parts";
import { ProfileView } from "./ProfileView";
import { RelationshipForm } from "./RelationshipForm";
import { TeamPanel } from "./TeamPanel";

export const metadata: Metadata = { title: "Perfil do cliente" };

type AccountSection = "plan" | "access" | "admin" | "completeness";

const SECTION_BY_PARAM: Record<string, ProfileSection | AccountSection | "usage" | "timeline" | undefined> = { plano: "plan", acessos: "access", administracao: "admin", historico: "timeline", preenchimento: "completeness", identificacao: "identification", negocio: "business", oferta: "market", atendimento: "service", "ponto-de-partida": "baseline", equipe: "team", parceiros: "partners", midias: "media", fechai: "usage" };

/** Ficha do cliente, no mesmo desenho de Configurações: o Perfil (leitura) e as seções que o alimentam. */
export default async function ClientePage({ params, searchParams }: {
  params: Promise<{ tenantId: string }>;
  searchParams: Promise<{ secao?: string; pessoa?: string; aba?: string; periodo?: string; quem?: string }>;
}) {
  await requireSuperadmin();
  const { tenantId } = await params;
  const [data, account] = await Promise.all([getClientProfile(tenantId), getTenantAccount(tenantId)]);
  if (!data || !account) notFound();
  const isAdminAccount = account.users.some((user) => user.role === "SUPERADMIN");
  const ownerUserId = account.users.find((user) => user.role === "OWNER")?.id ?? account.users[0]?.id;
  const { tenant, values } = data;
  const { identification, business } = values;
  const { secao: requested, pessoa, aba, periodo, quem } = await searchParams;
  const section: ProfileSection | AccountSection | "profile" | "usage" | "timeline" = SECTION_BY_PARAM[requested ?? ""] ?? "profile";
  const period: UsagePeriod = USAGE_PERIODS.find((item) => item.value === periodo)?.value ?? "30";
  const [people, roles] = await Promise.all([listPeople(tenantId), listRoles()]);
  const contacts = mainContacts(people);
  const selected = section === "team" && pessoa ? people.find((person) => personKey(person) === pessoa) : undefined;
  // Pessoa removida (ou link antigo) volta para a lista.
  if (section === "team" && pessoa && !selected) redirect(`/admin/clientes/${tenant.id}?secao=equipe`);
  const personTab = aba === "informacoes" ? "person-info" : aba === "relacionamento" ? "person-relationship" : "person-profile";
  const lastSeenAt = selected?.userId ? await lastAccessOf(tenant.id, selected.userId) : null;
  const name = identification.tradeName ?? tenant.name;
  const niche = nicheOf(business.niche)?.label;
  const place = [identification.city, identification.state].filter(Boolean).join("/");
  const base = `/admin/clientes/${tenant.id}`;
  const media = section === "profile" || section === "media" ? await listMedia(tenant.id) : [];
  const usage = section === "profile" || section === "usage" ? await loadFechaiUsage(tenant.id, section === "usage" ? period : "30") : null;
  const context = parseContext(tenant.profile?.context);
  const suppliers = section === "profile" || section === "partners" ? await listClientSuppliers(tenant.id) : [];
  const companyNames = section === "partners" ? await listCompanyNames() : [];
  const legacy = Object.fromEntries(Object.entries(LEGACY_FIELDS).flatMap(([service, [nameField, contactField]]) => {
    const stored = nameField === "managementSystem" && context.managementSystem === "outro" ? context.managementSystemOther : contextText(nameField, context[nameField]);
    return stored ? [[service, { name: stored, contact: contactField ? context[contactField] ?? null : null }]] : [];
  })) as Partial<Record<Service, { name: string; contact: string | null }>>;
  const withSummary = section === "profile" || section === "completeness";
  const mavellium = section === "completeness" ? await listMavelliumPeople() : [];
  const summary = withSummary ? (await loadClientSummaries([tenant.id])).get(tenant.id)! : null;
  const timeline = section === "profile" || section === "timeline" || selected ? await loadTimeline(tenant.id) : [];
  // Reunião ou contato registrado com a pessoa vale como "nosso último contato", se for mais novo.
  const met = selected ? lastContactWith(timeline, personKey(selected)) : null;
  const viewed = selected && met && met.occurredOn >= (selected.relationship.lastContactOn ?? "")
    ? { ...selected, relationship: { ...selected.relationship, lastContactOn: met.occurredOn, lastContactSubject: met.title } }
    : selected;

  const historyOf = (section: ProfileSection | "owner") => data.history
    .filter((row) => row.section === section)
    .map((row) => ({
      id: row.id,
      field: (row.field === "professionalCount" ? nicheOf(business.niche)?.professionalLabel : null) ?? FIELD_LABELS[row.field] ?? row.field,
      before: describeValue(row.field, row.oldValue, business.niche),
      after: describeValue(row.field, row.newValue, business.niche),
      when: dateTimeLabel(row.createdAt),
      by: row.changedByLabel ?? "sistema",
    }));
  const asText = (value: string | number | null) => (value === null ? "" : String(value));

  return (
    <div className="mx-auto w-full max-w-[86rem] space-y-5">
      <PageHeader
        eyebrow="clientes"
        title="Cliente"
        actions={
          <div className="flex flex-wrap items-start justify-end gap-2">
            <ImpersonateButton tenantName={account.name} userId={ownerUserId} isAdminAccount={isAdminAccount} suspended={account.status === "suspended"} />
            {!isAdminAccount && <ButtonLink href={`/admin/relatorios/${tenant.id}`} size="sm" variant="outline">Relatórios</ButtonLink>}
            <ButtonLink href="/admin/clientes" size="sm" variant="outline">
              <ArrowLeft size={14} aria-hidden />
              Clientes
            </ButtonLink>
          </div>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-5">
        <SectionNav
          label="Seções do cliente"
          current={selected ? personTab : section}
          groups={[
            { label: "Cliente", items: [
              { key: "profile", label: "Perfil", icon: "profile", href: base },
              { key: "completeness", label: "Preenchimento", icon: "completeness", href: `${base}?secao=preenchimento` },
              { key: "timeline", label: "Histórico", icon: "timeline", href: `${base}?secao=historico` },
            ] },
            {
              label: "Cadastro",
              items: [
                { key: "identification", label: "Identificação", icon: "identification", href: `${base}?secao=identificacao` },
                { key: "partners", label: "Parceiros e momento", icon: "partners", href: `${base}?secao=parceiros` },
                { key: "media", label: "Mídias", icon: "media", href: `${base}?secao=midias` },
              ],
            },
            { label: "Negócio", items: [
              { key: "business", label: "Estrutura", icon: "business", href: `${base}?secao=negocio` },
              { key: "market", label: "Oferta e público", icon: "market", href: `${base}?secao=oferta` },
              { key: "service", label: "Atendimento", icon: "service", href: `${base}?secao=atendimento` },
              { key: "baseline", label: "Ponto de partida", icon: "baseline", href: `${base}?secao=ponto-de-partida` },
            ] },
            { label: "Pessoas", items: [{ key: "team", label: "Equipe", icon: "team", href: `${base}?secao=equipe` }] },
            { label: "No Fechai", items: [{ key: "usage", label: "Uso e resultados", icon: "usage", href: `${base}?secao=fechai` }] },
            { label: "Conta", items: [
              { key: "plan", label: "Plano e limites", icon: "plan", href: `${base}?secao=plano` },
              { key: "access", label: "Acessos", icon: "security", href: `${base}?secao=acessos` },
              { key: "admin", label: "Administração", icon: "admin", href: `${base}?secao=administracao` },
            ] },
            // Com uma pessoa aberta, as seções só dela.
            ...(selected ? [{
              label: displayName({ ...selected, name: shortName(selected.name) }, roles),
              pinned: true,
              items: [
                { key: "person-profile", label: "Perfil", icon: "profile" as const, href: personHref(base, selected) },
                { key: "person-info", label: "Informações", icon: "identification" as const, href: `${personHref(base, selected)}&aba=informacoes` },
                { key: "person-relationship", label: "Relacionamento", icon: "relationship" as const, href: `${personHref(base, selected)}&aba=relacionamento` },
              ],
            }] : []),
          ]}
        />
        {selected && personTab !== "person-profile" ? (
          <Card className="settings-surface min-w-0 p-5 lg:p-6">
            <header className="mb-5 flex items-center gap-4 border-b border-white/10 pb-5">
              <PersonPhoto tenantId={tenant.id} person={selected} className="h-16 w-16" />
              <div className="min-w-0">
                <h2 className="font-display break-words text-lg font-semibold text-white">{displayName(selected, roles)}</h2>
                <p className="text-sm text-white/70">
                  {personTab === "person-relationship" ? "Interno da Mavellium: o cliente não vê."
                    : selected.access ? `Entra no Fechai como ${selected.access}. Nome e e-mail são os do login.` : "Sem login no Fechai: o cadastro não dá acesso."}
                </p>
              </div>
            </header>
            {personTab === "person-info" ? (
              <PersonForm key={personKey(selected)} tenantId={tenant.id} person={selected} roles={roles} otherContacts={mainContacts(people).filter((person) => person !== selected).length} />
            ) : (
              <RelationshipForm key={personKey(selected)} tenantId={tenant.id} person={{ id: selected.id, userId: selected.userId }} initial={selected.relationship}
                history={historyOf("team").filter((row) => RELATIONSHIP_FIELDS.some((field) => row.field === `${selected.name} · ${RELATIONSHIP_LABELS[field]}`))} />
            )}
          </Card>
        ) : selected ? (
          <PersonView tenantId={tenant.id} clientName={name} person={viewed!} people={people} roles={roles} lastSeenAt={lastSeenAt} base={base} />
        ) : section === "profile" ? (
          <ProfileView data={data} people={people} roles={roles} planName={planOf(tenant.planKey).name} base={base} media={media} usage={usage!} timeline={timeline} summary={summary!} suppliers={suppliers} legacy={legacy} />
        ) : section === "usage" ? (
          <UsageView data={usage!} period={period} person={quem ?? null}
            href={(next, person) => `${base}?secao=fechai&periodo=${next}${person ? `&quem=${encodeURIComponent(person)}` : ""}`} />
        ) : (
          <Card className="settings-surface min-w-0 p-5 lg:p-6">
            <header className="mb-5 flex flex-wrap items-center gap-5 border-b border-white/10 pb-5">
              <span aria-hidden className="font-display flex h-[4.5rem] w-[4.5rem] shrink-0 items-center justify-center rounded-full bg-iris text-2xl font-semibold text-paper">
                {name.trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <h2 className="font-display break-words text-lg font-semibold text-white">{name}</h2>
                <p className="break-words text-sm text-white/70">
                  {contacts.length
                    ? <>Contatos principais: {contacts.map((person, index) => `${index + 1}º ${displayName(person, roles)}`).join(" · ")}</>
                    : <>Sem contato principal. <Link href={`${base}?secao=equipe`} className="underline">Definir na Equipe</Link></>}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/55">
                  <Badge>{planOf(tenant.planKey).name}</Badge>
                  <Badge tone={tenant.status === "suspended" ? "danger" : "success"}>{tenant.status === "suspended" ? "Suspenso" : "Ativo"}</Badge>
                  {[niche, place].filter(Boolean).join(" · ")}
                </p>
              </div>
            </header>
            {section === "completeness" ? (
              <CompletenessPanel tenantId={tenant.id} base={base} ownerId={tenant.profile?.mavelliumOwnerId ?? null}
                mavellium={mavellium} progress={summary!.completeness} history={historyOf("owner")} />
            ) : section === "plan" ? (
              <PlanPanel account={account} />
            ) : section === "access" ? (
              <AccountAccess key={`access-${tenant.id}`} account={account}
                whatsappStatus={account.whatsappInstances.length ? summarizeWhatsappStatus(account.whatsappInstances) : "—"} />
            ) : section === "admin" ? (
              <AccountAdmin key={`admin-${tenant.id}`} account={account} />
            ) : section === "timeline" ? (
              <TimelinePanel tenantId={tenant.id} items={timeline} today={todayInBrazil()}
                people={people.map((person) => ({ key: personKey(person), name: displayName(person, roles) }))} />
            ) : section === "market" || section === "service" || section === "baseline" ? (
              <InsightForm key={`${section}-${tenant.id}`} tenantId={tenant.id} section={section} initial={context} history={historyOf(section)} />
            ) : section === "partners" ? (
              <div className="space-y-6">
                <SuppliersPanel tenantId={tenant.id} rows={suppliers} companies={companyNames} legacy={legacy} />
                <PartnersForm key={`partners-${tenant.id}`} tenantId={tenant.id} initial={context} history={historyOf("partners")} />
              </div>
            ) : section === "media" ? (
              <MediaPanel key={`media-${tenant.id}`} tenantId={tenant.id} media={media} initial={context} history={historyOf("media")} />
            ) : section === "team" ? (
              <TeamPanel tenantId={tenant.id} people={people} roles={roles} history={historyOf("team")} />
            ) : section === "identification" ? (
              <IdentificationForm
                key={`identification-${tenant.id}`}
                tenantId={tenant.id}
                history={historyOf("identification")}
                initialRegistry={{ cnaes: identification.cnaes ?? [], companyData: identification.companyData }}
                initial={{
                  tradeName: asText(identification.tradeName),
                  legalName: asText(identification.legalName),
                  cnpj: asText(identification.cnpj),
                  foundedOn: asText(identification.foundedOn),
                  zipCode: asText(identification.zipCode),
                  street: asText(identification.street),
                  addressNumber: asText(identification.addressNumber),
                  complement: asText(identification.complement),
                  neighborhood: asText(identification.neighborhood),
                  city: asText(identification.city),
                  state: asText(identification.state),
                }}
              />
            ) : (
              <BusinessForm
                key={`business-${tenant.id}`}
                tenantId={tenant.id}
                history={historyOf("business")}
                initial={{
                  niche: asText(business.niche),
                  nicheOther: asText(business.nicheOther),
                  specialties: business.specialties,
                  serviceModel: asText(business.serviceModel),
                  unitCount: asText(business.unitCount),
                  professionalCount: asText(business.professionalCount),
                  attendantCount: asText(business.attendantCount),
                  openingHours: (business.openingHours ?? {}) as OpeningHours,
                }}
              />
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
