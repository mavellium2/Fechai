import Link from "next/link";
import { AlertTriangle, Cake, ExternalLink, MapPin } from "lucide-react";
import { maskCep, maskCnpj, maskPhone, REFERRAL_SOURCES } from "@/lib/br-lead";
import { answerLines, type Answers } from "@/modules/signup/questions";
import { clinicLines, jobs, personalSchema } from "@/modules/signup/progressive-profile";
import { calendarDateLabel } from "@/lib/calendar-date";
import { relativeTime } from "@/lib/format";
import { CONTEXT_LABELS, contextText, parseContext } from "@/modules/client-profile/context";
import type { FechaiUsage } from "@/modules/product-usage/service";
import type { MediaItem } from "./MediaPanel";
import type { TimelineItem } from "@/modules/client-profile/timeline";
import { TimelineList } from "./TimelineList";
import type { ClientSummary } from "@/modules/client-profile/summary-service";
import { ProfileProgress } from "./ProfileProgress";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { companyDataLines, maskCnae, SERVICE_MODELS, WEEKDAYS, type OpeningHours } from "@/modules/client-profile/fields";
import { INSIGHT_KEYS, INSIGHTS, insightFields, insightText } from "@/modules/client-profile/insights";
import { nicheOf } from "@/modules/client-profile/niches";
import { BUYING_ROLES, mainContacts, type Person } from "@/modules/client-profile/people";
import { relationshipText } from "@/modules/client-profile/relationship";
import { durationLabel, initialsOf, isOwnerOrPartner, todayInBrazil, upcomingDates, yearsBetween } from "@/modules/client-profile/profile-view";
import { displayName, rolesOf, type JobRole } from "@/modules/client-profile/roles";
import type { getClientProfile } from "@/modules/client-profile/service";
import { SENTIMENT_TONES } from "./PersonView";
import { byService, periodLabel, supplierName, type ClientSupplierRow, type Service } from "@/modules/client-profile/suppliers";
import { SupplierContacts } from "./SupplierContacts";
import { Avatar, Block, ContactLinks, Info, Missing, personHref, personKey } from "./profile-parts";

type Data = NonNullable<Awaited<ReturnType<typeof getClientProfile>>>;

/** Perfil do cliente: só leitura, para quem é da Mavellium saber quem é. */
export function ProfileView({ data, people, roles, planName, base, media, usage, timeline, summary, suppliers, legacy }: { suppliers: ClientSupplierRow[]; legacy: Partial<Record<Service, { name: string; contact: string | null }>>; summary: ClientSummary; data: Data; people: Person[]; roles: JobRole[]; planName: string; base: string; media: MediaItem[]; usage: FechaiUsage; timeline: TimelineItem[] }) {
  const names = Object.fromEntries(people.map((person) => [personKey(person), displayName(person, roles)]));
  const context = parseContext(data.tenant.profile?.context);
  const logo = media.find((item) => item.kind === "logo" && item.mime.startsWith("image/"));
  const photos = media.filter((item) => item.kind === "foto" && item.mime.startsWith("image/")).slice(0, 8);
  const colors = context.brandColors?.split(", ") ?? [];
  const partners = (["adBudget", "origin"] as const).filter((field) => context[field]);
  const services = byService(suppliers).map((service) => ({ ...service, old: !service.current && !service.past.length ? legacy[service.value] : undefined }))
    .filter((service) => service.current || service.past.length || service.old);
  const moment = (["goals", "difficulties", "results"] as const).filter((field) => context[field]);
  const { tenant, values: { identification: id, business } } = data;
  const today = todayInBrazil();
  const name = id.tradeName ?? tenant.name;
  const niche = nicheOf(business.niche);
  const nicheName = business.niche === "outro" ? business.nicheOther ?? niche?.label : niche?.label;
  const place = [id.city, id.state].filter(Boolean).join("/");
  const team = people.filter((person) => person.active);
  const owners = team.filter((person) => isOwnerOrPartner(person, roles));
  const others = team.filter((person) => !owners.includes(person));
  const contacts = mainContacts(team);
  const dates = upcomingDates(team.map((person) => ({ name: displayName(person, roles), birthDate: person.birthDate })), id.foundedOn, today);
  const since = todayInBrazil(tenant.createdAt);
  const edit = (section: string) => `${base}?secao=${section}`;
  // O que o próprio cliente respondeu, como respondeu: a ficha pode ser editada depois.
  const answered = answerLines(tenant.businessSegment ?? "", (tenant.signupAnswers ?? {}) as Answers);
  const heardFrom = tenant.referralSource === "outro" ? tenant.referralSourceOther : REFERRAL_SOURCES.find((item) => item.value === tenant.referralSource)?.label;
  const signer = tenant.users[0];
  const clinic = clinicLines(tenant.clinicSurvey);
  const respondents = data.teamProfiles.flatMap(user => {
    const parsed = personalSchema.safeParse(user.workProfile);
    return parsed.success ? [{ id: user.id, name: user.name || user.email, ...parsed.data }] : [];
  });

  const numbers = [
    {
      label: "De empresa",
      value: id.foundedOn ? durationLabel(id.foundedOn, today) : null,
      detail: id.foundedOn ? `aberta em ${calendarDateLabel(id.foundedOn)}` : null,
      href: edit("identificacao"),
    },
    { label: "No Fechai", value: durationLabel(since, today), detail: `desde ${calendarDateLabel(since)}`, href: null },
    { label: "Unidades", value: business.unitCount, detail: null, href: edit("negocio") },
    { label: niche?.professionalLabel ?? "Profissionais", value: business.professionalCount, detail: null, href: edit("negocio") },
    { label: "No atendimento", value: business.attendantCount, detail: null, href: edit("negocio") },
  ];

  const address = [
    [id.street, id.addressNumber].filter(Boolean).join(", "),
    id.complement,
    id.neighborhood,
    place,
    id.zipCode && `CEP ${maskCep(id.zipCode)}`,
  ].filter(Boolean).join(" · ");
  const specialties = niche?.specialties.filter((item) => business.specialties.includes(item.value)) ?? [];
  const serviceModel = SERVICE_MODELS.find((item) => item.value === business.serviceModel)?.label;
  const hours = (business.openingHours ?? {}) as OpeningHours;
  const week = WEEKDAYS.filter((day) => hours[day.value]);

  return (
    <div className="min-w-0 space-y-4">
      <Card className="settings-surface overflow-hidden p-0">
        <div aria-hidden className="h-28 bg-gradient-to-r from-iris to-iris/40 sm:h-32" />
        <div className="px-5 pb-5 lg:px-6 lg:pb-6">
          <div>
            {logo ? (
              <span className="relative -mt-12 flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-paper ring-4 ring-white panel:ring-ink">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={logo.url} alt={`Logo de ${name}`} className="max-h-full max-w-full object-contain p-2" />
              </span>
            ) : (
              <span aria-hidden className="font-display relative -mt-12 flex h-24 w-24 items-center justify-center rounded-full bg-iris text-3xl font-semibold text-paper ring-4 ring-white panel:ring-ink">
                {initialsOf(name)}
              </span>
            )}
          </div>
          <h2 className="font-display mt-3 break-words text-2xl font-semibold leading-tight text-white">{name}</h2>
          {id.legalName && <p className="break-words text-sm text-white/60">{id.legalName}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-white/70">
            {nicheName && <span>{nicheName}</span>}
            {place && <span className="inline-flex items-center gap-1"><MapPin size={14} aria-hidden />{place}</span>}
            <Badge>{planName}</Badge>
            <Badge tone={tenant.status === "suspended" ? "danger" : "success"}>{tenant.status === "suspended" ? "Suspenso" : "Ativo"}</Badge>
          </p>
          <div className="mt-5 border-t border-white/10 pt-5">
            <h3 className="text-xs text-white/55">Contatos principais, na ordem de abordagem</h3>
            {contacts.length ? (
              <ol className="mt-3 grid gap-3 sm:grid-cols-2">
                {contacts.map((person, index) => <Contact key={personKey(person)} person={person} position={index + 1} roles={roles} base={base} />)}
              </ol>
            ) : (
              <Missing href={edit("equipe")} action="Definir na Equipe">Nenhum definido.</Missing>
            )}
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-white/10 pt-5 sm:grid-cols-3 xl:grid-cols-5">
            {numbers.map((item) => (
              <div key={item.label}>
                <dt className="text-xs text-white/55">{item.label}</dt>
                <dd className="font-display mt-1 text-xl font-semibold text-white">
                  {item.value ?? <Link href={item.href!} className="text-sm font-normal text-white/60 underline">Informar</Link>}
                </dd>
                {item.detail && <dd className="text-xs text-white/55">{item.detail}</dd>}
              </div>
            ))}
          </dl>
        </div>
      </Card>

      <Block title="Perfil preenchido">
        <ProfileProgress percent={summary.completeness.percent} />
        <p className="mt-4 text-sm"><Link href={edit("preenchimento")} className="text-white/70 underline">Ver o que falta saber</Link></p>
      </Block>

      {usage.attention.length > 0 && (
        <Block title="Pontos de atenção">
          <ul className="space-y-2">
            {usage.attention.map((point) => <li key={point} className="flex items-start gap-2 text-sm text-white/90"><AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0 text-warn" />{point}</li>)}
          </ul>
        </Block>
      )}

      <Block title="No Fechai, últimos 30 dias">
        <dl className="grid grid-cols-2 gap-4 text-sm xl:grid-cols-4">
          <Info label="Leads novos">{usage.results.kpis.leads}</Info>
          <Info label="Agendamentos">{usage.results.kpis.scheduled}</Info>
          <Info label="Quem mais usa">{usage.people[0]?.total ? usage.people[0].name : "Sem uso registrado"}</Info>
          <Info label="Último acesso">{usage.account.lastSeenAt ? relativeTime(usage.account.lastSeenAt) : "Nunca"}</Info>
        </dl>
        <p className="mt-4 text-sm"><Link href={edit("fechai")} className="text-white/70 underline">Ver uso e resultados</Link></p>
      </Block>

      <Block title="Histórico recente">
        <TimelineList items={timeline.slice(0, 5)} names={names} />
        <p className="mt-4 text-sm"><Link href={edit("historico")} className="text-white/70 underline">Ver o histórico completo ou registrar algo</Link></p>
      </Block>

      <div className="grid gap-4 xl:grid-cols-2">
        <Block title="Parceiros e softwares">
          {services.length || partners.length ? (
            <dl className="space-y-4 text-sm">
              {services.map((service) => (
                <Info key={service.value} label={service.label}>
                  {service.current ? <>{supplierName(service.current)} <span className="text-xs text-white/55">{periodLabel(service.current)}</span></> : service.old?.name ?? "Sem atual"}
                  {service.past.filter((row) => row.company).slice(0, 2).map((row) => (
                    <span key={row.id} className="block text-xs text-white/60">Antes: {supplierName(row)} {periodLabel(row)}{row.endReason ? ` · ${row.endReason}` : ""}</span>
                  ))}
                  {service.current?.company && service.current.company.contacts.length > 0 && <div className="mt-2"><SupplierContacts contacts={service.current.company.contacts} /></div>}
                </Info>
              ))}
              {partners.map((field) => <Info key={field} label={CONTEXT_LABELS[field]}>{contextText(field, context[field])}</Info>)}
            </dl>
          ) : <Missing href={edit("parceiros")} action="Preencher em Parceiros e momento">Marketing, tráfego e softwares não informados.</Missing>}
        </Block>
        <Block title="Momento">
          {moment.length ? (
            <dl className="space-y-4 text-sm">{moment.map((field) => <Info key={field} label={CONTEXT_LABELS[field]}><span className="whitespace-pre-line">{context[field]}</span></Info>)}</dl>
          ) : <Missing href={edit("parceiros")} action="Registrar">Objetivos, dificuldades e resultados não registrados.</Missing>}
        </Block>
      </div>

      {respondents.length > 0 && <Block title="Quem usa o Fechai">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
          {respondents.map(person => <Info key={person.id} label={person.name}>
            {jobs[person.job]} · {person.tenure} na função{person.age && ` · ${person.age}`}
          </Info>)}
        </dl>
      </Block>}
      {clinic.length > 0 && <Block title="Respostas da clínica no painel">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
          {clinic.map(([label, value]) => <Info key={label} label={label}>{value}</Info>)}
        </dl>
      </Block>}
      {answered.length > 0 && (
        <Block title="Respostas do cadastro">
          <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
            {answered.map(([label, value]) => <Info key={label} label={label}>{value}</Info>)}
            {heardFrom && <Info label="Como conheceu o Fechai">{heardFrom}</Info>}
            {signer?.termsAcceptedAt && <Info label="Novidades e ajuda pelo WhatsApp">{signer.whatsappOptInAt ? "Autorizou" : "Não autorizou"}</Info>}
          </dl>
        </Block>
      )}

      {INSIGHT_KEYS.map((key) => {
        const filled = insightFields(key).filter((field) => context[field.key]);
        const href = edit({ purchase: "compra", market: "oferta", service: "atendimento", baseline: "ponto-de-partida" }[key]);
        return (
          <Block key={key} title={INSIGHTS[key].title}>
            {filled.length ? (
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                {filled.map((field) => (
                  <div key={field.key} className={field.kind === "area" ? "sm:col-span-2" : undefined}>
                    <Info label={field.label}>
                      {field.kind === "link"
                        ? <a href={context[field.key]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all underline">{context[field.key]}<ExternalLink size={12} aria-hidden /></a>
                        : <span className="whitespace-pre-line">{insightText(field, context[field.key]!)}</span>}
                    </Info>
                  </div>
                ))}
              </dl>
            ) : <Missing href={href} action="Preencher">Nada registrado ainda.</Missing>}
          </Block>
        );
      })}

      <Block title="Marca e fotos">
        {photos.length > 0 && (
          <ul className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {photos.map((item) => (
              <li key={item.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.url} alt={item.title} className="aspect-square w-full rounded-control object-cover" />
              </li>
            ))}
          </ul>
        )}
        {colors.length > 0 && (
          <ul className="mb-4 flex flex-wrap gap-3" aria-label="Cores da marca">
            {colors.map((color) => <li key={color} className="flex items-center gap-2 text-xs text-white/70"><span aria-hidden className="h-6 w-6 rounded-control border border-white/20" style={{ background: color }} />{color}</li>)}
          </ul>
        )}
        {context.brandFonts && <p className="mb-3 text-sm text-white/90">Fontes: {context.brandFonts}</p>}
        <p className="flex flex-wrap gap-4 text-sm">
          <Link href={edit("midias")} className="text-white/70 underline">{media.length ? `Ver os ${media.length} arquivos` : "Enviar logo, identidade e fotos"}</Link>
          {context.mediaFolder && <a href={context.mediaFolder} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-white/70 underline">Pasta de arquivos<ExternalLink size={12} aria-hidden /></a>}
        </p>
      </Block>

      <Block title="Donos e sócios" count={owners.length}>
        {owners.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {owners.map((person) => <PersonCard key={personKey(person)} person={person} roles={roles} today={today} base={base} />)}
          </ul>
        ) : (
          <Missing href={edit("equipe")} action="Marcar na Equipe">Ninguém com a função Dono ou Sócio.</Missing>
        )}
      </Block>

      <Block title="Equipe" count={others.length}>
        {others.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {others.map((person) => <PersonCard key={personKey(person)} person={person} roles={roles} today={today} base={base} />)}
          </ul>
        ) : (
          <Missing href={edit("equipe")} action="Adicionar na Equipe">{owners.length ? "Só os donos e sócios estão cadastrados." : "Nenhuma pessoa cadastrada."}</Missing>
        )}
      </Block>

      <div className="grid gap-4 xl:grid-cols-2">
        <Block title="Sobre">
          <dl className="space-y-4 text-sm">
            <Info label="Especialidades">
              {specialties.length
                ? <span className="flex flex-wrap gap-2">{specialties.map((item) => <span key={item.value} className="rounded-full border border-white/10 bg-white/5 px-3 py-1">{item.label}</span>)}</span>
                : <Missing href={edit("negocio")} action="Informar em Negócio" />}
            </Info>
            {serviceModel && <Info label="Atendimento">{serviceModel}</Info>}
            <Info label="Endereço">
              {address ? (
                <>
                  {address}{" "}
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                    Ver no mapa<ExternalLink size={12} aria-hidden />
                  </a>
                </>
              ) : <Missing href={edit("identificacao")} action="Informar em Identificação" />}
            </Info>
            <Info label="CNPJ">{id.cnpj ? maskCnpj(id.cnpj) : <Missing href={edit("identificacao")} action="Informar em Identificação" />}</Info>
            {id.cnaes && (
              <Info label="CNAEs">
                <ul className="space-y-1">
                  {id.cnaes.map((item, index) => <li key={item.code}><span className="font-mono text-xs">{maskCnae(item.code)}</span> {item.description}{index === 0 && <span className="text-white/55"> (principal)</span>}</li>)}
                </ul>
              </Info>
            )}
            {id.companyData && companyDataLines(id.companyData).map(([label, value]) => <Info key={label} label={label}>{value}</Info>)}
            <Info label="Horário de funcionamento">
              {week.length ? (
                <ul className="max-w-xs space-y-1">
                  {week.map((day) => (
                    <li key={day.value} className="flex justify-between gap-4">
                      <span className="text-white/60">{day.label}</span>
                      <span>{hours[day.value]!.closed ? "Fechado" : `${hours[day.value]!.open} às ${hours[day.value]!.close}`}</span>
                    </li>
                  ))}
                </ul>
              ) : <Missing href={edit("negocio")} action="Informar em Negócio" />}
            </Info>
          </dl>
        </Block>

        <Block title="Próximos aniversários">
          {dates.length ? (
            <ul className="divide-y divide-white/10">
              {dates.map((item) => (
                <li key={`${item.name}-${item.date}`} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-white/5 text-white/70"><Cake size={16} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium text-white">{item.name}</span>
                    <span className="block text-xs text-white/55">{calendarDateLabel(item.date).slice(0, 5)} · faz {item.years} {item.years === 1 ? "ano" : "anos"}</span>
                  </span>
                  <span className="whitespace-nowrap text-xs text-white/70">{item.inDays === 0 ? "é hoje" : item.inDays === 1 ? "amanhã" : `em ${item.inDays} dias`}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-white/60">Nenhum nos próximos 60 dias. Só aparecem datas preenchidas na Equipe e na Identificação.</p>
          )}
        </Block>
      </div>
    </div>
  );
}

function Contact({ person, position, roles, base }: { person: Person; position: number; roles: JobRole[]; base: string }) {
  const buying = BUYING_ROLES.find((item) => item.value === person.buyingRole)?.label;
  const { channel, bestTime, sentiment } = person.relationship;
  const how = [relationshipText("channel", channel), bestTime].filter(Boolean).join(", ");
  return (
    <li className={cn("flex min-w-0 gap-3 rounded-control border p-4", position === 1 ? "border-iris bg-iris/10" : "border-white/10 bg-white/5")}>
      <span aria-hidden className={cn("font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold", position === 1 ? "bg-iris text-paper" : "bg-white/10 text-white")}>{position}º</span>
      <div className="min-w-0 flex-1">
        <Link href={personHref(base, person)} className="break-words text-sm font-medium text-white hover:underline">{displayName(person, roles)}</Link>
        <p className="text-xs text-white/60">{[position === 1 ? "Conquistar primeiro" : null, buying].filter(Boolean).join(" · ") || "Contato principal"}</p>
        {how && <p className="mt-1 break-words text-xs text-white/80">Prefere: {how}</p>}
        {sentiment && <p className="mt-2"><Badge tone={SENTIMENT_TONES[sentiment] ?? "neutral"}>{relationshipText("sentiment", sentiment)}</Badge></p>}
        <ContactLinks person={person} className="mt-3" />
      </div>
    </li>
  );
}

function PersonCard({ person, roles, today, base }: { person: Person; roles: JobRole[]; today: string; base: string }) {
  const name = displayName(person, roles);
  const functions = rolesOf(person.jobRoleIds, roles).map((role) => role.name).join(", ");
  const buying = BUYING_ROLES.find((item) => item.value === person.buyingRole)?.label;
  return (
    <li className="min-w-0">
      <Link href={personHref(base, person)} className="flex h-full gap-3 rounded-control border border-white/10 bg-white/5 p-4 transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-iris">
        <Avatar person={person} className="h-12 w-12 text-sm" />
        <span className="min-w-0 flex-1 text-sm">
          <span className="block break-words font-medium text-white">{name}</span>
          <span className="block text-white/70">{functions || "Sem função"}</span>
          {person.birthDate && <span className="block text-xs text-white/55">{yearsBetween(person.birthDate, today)} anos</span>}
          {person.phone && <span className="block text-xs text-white/55">{maskPhone(person.phone)}</span>}
          {person.email && <span title={person.email} className="block truncate text-xs text-white/55">{person.email}</span>}
          {(person.contactRank || buying) && (
            <span className="mt-2 flex flex-wrap gap-1">
              {person.contactRank && <Badge tone="iris">Contato principal</Badge>}
              {buying && <Badge>{buying}</Badge>}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
