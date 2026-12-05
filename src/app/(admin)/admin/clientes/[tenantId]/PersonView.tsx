import { NewUser } from "../../usuarios/NewUser";
import Link from "next/link";
import { ArrowLeft, Cake, ExternalLink, Pencil } from "lucide-react";
import { maskPhone } from "@/lib/br-lead";
import { calendarDateLabel } from "@/lib/calendar-date";
import { relativeTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BUYING_ROLES, SEXES, mainContacts, type Person } from "@/modules/client-profile/people";
import { durationLabel, nextAnniversary, todayInBrazil, yearsBetween } from "@/modules/client-profile/profile-view";
import { RELATIONSHIP_LABELS, relationshipText, type RelationshipField } from "@/modules/client-profile/relationship";
import { displayName, rolesOf, type JobRole } from "@/modules/client-profile/roles";
import { cn } from "@/lib/utils";
import { PersonPhoto } from "./PersonPhoto";
import { Avatar, Block, ContactLinks, Info, Missing, personHref, personKey } from "./profile-parts";

export const SENTIMENT_TONES: Record<string, "success" | "neutral" | "danger"> = { entusiasta: "success", neutro: "neutral", resistente: "danger" };

/** Perfil de uma pessoa da equipe do cliente: leitura, com o formulário a um clique. */
export function PersonView({ tenantId, clientName, person, people, roles, lastSeenAt, base }: {
  tenantId: string; clientName: string; person: Person; people: Person[]; roles: JobRole[]; lastSeenAt: Date | null; base: string;
}) {
  const today = todayInBrazil();
  const name = displayName(person, roles);
  const functions = rolesOf(person.jobRoleIds, roles);
  const contacts = mainContacts(people.filter((item) => item.active));
  const position = contacts.findIndex((item) => personKey(item) === personKey(person)) + 1;
  const buying = BUYING_ROLES.find((item) => item.value === person.buyingRole)?.label;
  const sex = SEXES.find((item) => item.value === person.sex)?.label;
  const birthday = person.birthDate ? nextAnniversary(person.birthDate, today) : null;
  const colleagues = people.filter((item) => item.active && personKey(item) !== personKey(person));
  const known = person.relationship;
  const relationshipHref = `${personHref(base, person)}&aba=relacionamento`;
  const show = (field: RelationshipField) => relationshipText(field, known[field]);
  /** Só o que foi preenchido; o bloco vazio oferece o formulário. */
  const filled = (fields: RelationshipField[]) => fields.filter((field) => show(field));
  const approach = filled(["channel", "bestTime", "style", "sentiment", "values", "decides", "notes"]);
  const routine = filled(["joinedOn", "specialty", "clinicDays", "training", "usage"]);
  const about = filled(["instagram", "linkedin", "interests"]);
  const lastDays = known.lastContactOn ? Math.round((Date.parse(today) - Date.parse(known.lastContactOn)) / 86_400_000) : null;
  const fill = <Missing href={relationshipHref} action="Preencher em Relacionamento">Nada registrado ainda.</Missing>;
  const value = (field: RelationshipField) => {
    if (field === "instagram" || field === "linkedin") {
      const url = field === "instagram" ? `https://instagram.com/${known[field]}` : `https://www.linkedin.com/in/${known[field]}`;
      return <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">{known[field]}<ExternalLink size={12} aria-hidden /></a>;
    }
    if (field === "sentiment") return <Badge tone={SENTIMENT_TONES[known.sentiment!] ?? "neutral"}>{show(field)}</Badge>;
    if (field === "joinedOn") return `${show(field)} · ${durationLabel(known.joinedOn!, today)}`;
    return <span className="whitespace-pre-line">{show(field)}</span>;
  };
  const list = (fields: RelationshipField[], className = "space-y-4") => (
    <dl className={cn("text-sm", className)}>
      {fields.map((field) => <Info key={field} label={RELATIONSHIP_LABELS[field]}>{value(field)}</Info>)}
    </dl>
  );
  const unset = <span className="text-sm font-normal text-white/55">Não informado</span>;

  const numbers = [
    { label: "Idade", value: person.birthDate ? `${yearsBetween(person.birthDate, today)} anos` : null, detail: person.birthDate ? `nasceu em ${calendarDateLabel(person.birthDate)}` : null },
    {
      label: "Próximo aniversário",
      value: birthday ? (birthday.inDays === 0 ? "É hoje" : birthday.inDays === 1 ? "Amanhã" : `${birthday.inDays} dias`) : null,
      detail: birthday ? `em ${calendarDateLabel(birthday.date)}` : null,
    },
    { label: "Na compra", value: buying ?? null, detail: null },
    {
      label: "Abordagem",
      value: position ? `${position}º contato` : "Fora da lista",
      detail: position === 1 ? "conquistar primeiro" : position ? `de ${contacts.length} principais` : "não é contato principal",
    },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <Link href={base} className="inline-flex items-center gap-2 text-sm text-white/70 hover:text-white">
        <ArrowLeft size={14} aria-hidden />
        Perfil de {clientName}
      </Link>
      <Card className="settings-surface overflow-hidden p-0">
        <div aria-hidden className="h-28 bg-gradient-to-r from-iris to-iris/40 sm:h-32" />
        <div className="px-5 pb-5 lg:px-6 lg:pb-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="relative -mt-12">
              <PersonPhoto tenantId={tenantId} person={person} className="h-24 w-24 ring-4 ring-white panel:ring-ink" />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {!person.access && <NewUser tenantId={tenantId} person={{ id: person.id!, name: person.name, email: person.email }} label="Criar acesso" />}
              <ButtonLink href={`${personHref(base, person)}&aba=informacoes`} size="sm" variant="soft">
                <Pencil size={14} aria-hidden />
                Editar
              </ButtonLink>
            </div>
          </div>
          <h2 className="font-display mt-3 break-words text-2xl font-semibold leading-tight text-white">{name}</h2>
          <p className="text-sm text-white/70">{functions.map((role) => role.name).join(", ") || "Sem função"} · {clientName}</p>
          {(position > 0 || !person.active) && (
            <p className="mt-2 flex flex-wrap gap-2">
              {position > 0 && <Badge tone="iris">{position}º contato principal</Badge>}
              {!person.active && <Badge tone="danger">Desativado</Badge>}
            </p>
          )}
          <ContactLinks person={person} className="mt-4" />
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-white/10 pt-5 xl:grid-cols-4">
            {numbers.map((item) => (
              <div key={item.label}>
                <dt className="text-xs text-white/55">{item.label}</dt>
                <dd className="font-display mt-1 text-xl font-semibold text-white">{item.value ?? unset}</dd>
                {item.detail && <dd className="text-xs text-white/55">{item.detail}</dd>}
              </div>
            ))}
          </dl>
        </div>
      </Card>

      <Block title="Como abordar">
        {approach.length ? list(approach, "grid gap-4 sm:grid-cols-2") : fill}
      </Block>

      <div className="grid gap-4 xl:grid-cols-2">
        <Block title="Sobre">
          <dl className="space-y-4 text-sm">
            <Info label="Telefone">{person.phone ? maskPhone(person.phone) : unset}</Info>
            <Info label="E-mail">{person.email ?? unset}</Info>
            <Info label="Sexo">{sex ?? unset}</Info>
            <Info label="Aniversário">
              {birthday ? <span className="inline-flex items-center gap-2"><Cake size={14} aria-hidden />{calendarDateLabel(person.birthDate!).slice(0, 5)}, faz {birthday.years} {birthday.years === 1 ? "ano" : "anos"}</span> : unset}
            </Info>
          </dl>
        </Block>
        <Block title="No Fechai">
          {person.access ? (
            <dl className="space-y-4 text-sm">
              <Info label="Cargo de acesso">{person.access}</Info>
              <Info label="Situação">{person.active ? "Ativo" : "Desativado"}</Info>
              <Info label="Último acesso">{lastSeenAt ? relativeTime(lastSeenAt) : "Sem registro"}</Info>
            </dl>
          ) : (
            <p className="text-sm text-white/60">Sem login. Este cadastro não dá acesso ao sistema.</p>
          )}
        </Block>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Block title="Na clínica">{routine.length ? list(routine) : fill}</Block>
        <Block title="Para conhecer">{about.length ? list(about) : fill}</Block>
        <Block title="Nosso último contato">
          {lastDays !== null || known.lastContactSubject ? (
            <div className="space-y-1 text-sm">
              {lastDays !== null && (
                <p className="font-display text-xl font-semibold text-white">{lastDays <= 0 ? "Hoje" : lastDays === 1 ? "Ontem" : `Há ${lastDays} dias`}</p>
              )}
              {known.lastContactOn && <p className="text-xs text-white/55">{calendarDateLabel(known.lastContactOn)}</p>}
              {known.lastContactSubject && <p className="break-words pt-2 text-white/90">{known.lastContactSubject}</p>}
            </div>
          ) : fill}
        </Block>
      </div>

      {colleagues.length > 0 && (
        <Block title="Outras pessoas da equipe" count={colleagues.length}>
          <ul className="flex flex-wrap gap-2">
            {colleagues.map((item) => (
              <li key={personKey(item)}>
                <Link href={personHref(base, item)} className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 pl-1 pr-3 text-sm text-white/85 transition-colors hover:bg-white/10">
                  <Avatar person={item} className="h-8 w-8 text-xs" />
                  {displayName(item, roles)}
                </Link>
              </li>
            ))}
          </ul>
        </Block>
      )}
    </div>
  );
}
