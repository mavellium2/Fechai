import { maskCep } from "@/lib/br-lead";
import { dateLabel, dateTimeLabel, displayName, formatBRLWhole, phoneLabel } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { reasonLabel } from "@/modules/agent-engine/disqualify";
import { personalValues } from "@/modules/contacts/personal";
import type { ContactProfile } from "@/modules/contacts/profile";
import { canDeclareOrigin, DECLARED_ORIGINS } from "@/modules/contacts/relationship-shape";
import { CONTACT_TYPES } from "@/modules/contacts/types";
import { contactProfileData } from "@/modules/crm/contact-profile";
import { CRM_ORIGIN_OPTIONS, crmOriginLabel } from "@/modules/crm/lead-origin";
import { CrmLeadTags } from "../../crm/CrmLeadForms";
import { ContactForm } from "./ContactForm";
import { EditDialog } from "./EditDialog";
import { Links } from "./Links";
import { OptOutSwitch } from "./OptOutSwitch";
import { PatientForm, Patients } from "./Patients";
import { RelationshipForm } from "./RelationshipForm";
import { Block, Facts } from "./parts";

/** Consultar e editar: cada informação só se edita aqui. */
export async function DataTab({ contact, tenantId, users, canAttend, canOperate, showCrm }: {
  contact: ContactProfile; tenantId: string; users: { id: string; name: string }[]; canAttend: boolean; canOperate: boolean; showCrm: boolean;
}) {
  const { lead } = contact;
  const allTags = canOperate ? await prisma.tag.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  const profile = contactProfileData(lead, contact.variableDefinitions);
  // O endereço tem os próprios campos; {{endereco}} não aparece como um segundo.
  const data = { ...profile, fields: profile.fields?.filter((field) => field.key !== "endereco") ?? null };
  const personal = personalValues(lead.name, lead);
  const ad = [lead.adOrigin?.code, lead.adOrigin?.name].filter(Boolean).join(" · ");
  const origin = crmOriginLabel(lead.originChannel, Boolean(lead.adOrigin));
  const agent = lead.conversation?.agent?.tenantId === tenantId ? lead.conversation.agent.name : null;
  const address = [personal.street, personal.addressNumber, personal.complement, personal.neighborhood, personal.city, personal.state,
    personal.zipCode && maskCep(personal.zipCode)].filter(Boolean).join(", ") || contact.saidAddress;
  const types = [lead.patientAt ? "Paciente" : null, ...CONTACT_TYPES.filter(({ value }) => lead.types.includes(value)).map(({ label }) => label)].filter(Boolean);
  const edit = (label: string) => (
    <>
      <ContactForm leadId={lead.id} data={data} personal={personal} saidAddress={contact.saidAddress} />
      {label === "tudo" && (
        <div className="mt-6 border-t border-white/10 pt-5">
          <RelationshipForm key={`${lead.ownerUserId}:${lead.originChannel}:${lead.types.join()}:${lead.patientAt?.getTime()}`} leadId={lead.id}
            types={lead.types} patient={Boolean(lead.patientAt)} ownerUserId={lead.ownerUserId ?? ""} users={users} origin={lead.originChannel ?? ""}
            origins={!lead.adOrigin && canDeclareOrigin(lead.originChannel)
              ? DECLARED_ORIGINS.map((value) => ({ value, label: CRM_ORIGIN_OPTIONS[value as keyof typeof CRM_ORIGIN_OPTIONS] })) : []}
            originLabel={origin} />
        </div>
      )}
    </>
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-4">
        <Block title="Contato" action={canAttend && <EditDialog label="Editar" title="Editar contato">{edit("tudo")}</EditDialog>}>
          <div className="space-y-4">
            <Facts rows={[
              ["Nome", data.name || "Sem nome"],
              [lead.phone.startsWith("ig:") ? "Canal" : "Telefone", phoneLabel(lead.phone, data.name)],
              ["Nome no WhatsApp", data.whatsappName ?? "Não informado"],
              ["Responsável", lead.ownerName ?? "Sem responsável"],
              ["Como conheceu", [origin, ad].filter(Boolean).join(" · ")],
              ["Tipo", types.join(", ") || "Não informado"],
              ["Endereço", address || "Não informado"],
              ["Contato desde", `${dateLabel(lead.createdAt)}${lead.importedAt ? " · importado do Clinicorp" : ""}`],
              ["Agente", agent ?? "Nenhum"],
              ["Primeira mensagem", contact.firstMessageAt ? dateTimeLabel(contact.firstMessageAt) : "Nenhuma ainda"],
              ["Última mensagem", contact.lastMessageAt ? dateTimeLabel(contact.lastMessageAt) : "Nenhuma ainda"],
              ["Mensagens", (lead.conversation?._count.messages ?? 0).toLocaleString("pt-BR")],
              ...(lead.stage && !contact.funnels ? [["Etapa no CRM", lead.stage.name] as [string, string]] : []),
              ...(lead.disqualifiedReason ? [["Fora do perfil", reasonLabel(lead.disqualifiedReason)] as [string, string]] : []),
            ]} />
            <div>
              <p className="mb-1 text-xs text-white/55">Aceita disparos</p>
              <OptOutSwitch leadId={lead.id} optedOut={Boolean(lead.optOutAt)} askedToStop={lead.conversation?.followUpReason === "stop"} disabled={!canAttend} />
            </div>
            {showCrm && (
              <div>
                <p className="mb-1 text-xs text-white/55">Etiquetas</p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-white">{lead.tags.join(", ") || "Nenhuma"}</span>
                  {canOperate && (
                    <EditDialog label="Etiqueta" title="Etiquetas do contato" icon="add">
                      <CrmLeadTags leadId={lead.id} tags={allTags} attached={allTags.filter((tag) => lead.tags.includes(tag.name)).map((tag) => tag.id)} />
                    </EditDialog>
                  )}
                </div>
              </div>
            )}
          </div>
        </Block>
        <div id="pacientes">
          <Block title="Pacientes deste número"
            action={canAttend && <EditDialog label="Paciente" title="Novo paciente" icon="add"><PatientForm leadId={lead.id} /></EditDialog>}>
            <Patients leadId={lead.id} patients={contact.patients} canAttend={canAttend} />
          </Block>
        </div>
      </div>
      <div className="min-w-0 space-y-4">
        {(contact.value.approvedCents > 0 || contact.value.openCents > 0) && <ValueBlock value={contact.value} />}
        <Block title="Vínculos"><Links leadId={lead.id} links={contact.links} canAttend={canAttend} /></Block>
        {(data.fields?.length ?? 0) > 0 && (
          <Block title="Campos extras" action={canAttend && <EditDialog label="Editar" title="Editar campos extras">{edit("campos")}</EditDialog>}>
            <Facts rows={data.fields!.map((field): [string, string] => [field.key, field.value || "Não informado"])} />
          </Block>
        )}
      </div>
    </div>
  );
}

const monthYear = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });

function ValueBlock({ value }: { value: ContactProfile["value"] }) {
  return (
    <Block title="Valor do contato">
      <dl className="grid grid-cols-2 gap-3">
        <div>
          <dt className="text-xs text-white/55">Já aprovou</dt>
          {/* O verde puro não tem contraste no fundo claro: escurece só lá. */}
          <dd className="font-display text-2xl font-semibold tabular-nums text-[color-mix(in_srgb,var(--color-success)_55%,var(--color-ink))] panel:text-success">{formatBRLWhole(value.approvedCents)}</dd>
        </div>
        <div>
          <dt className="text-xs text-white/55">Em aberto</dt>
          <dd className="font-display text-2xl font-semibold tabular-nums text-signal-ink panel:text-signal">{formatBRLWhole(value.openCents)}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs text-white/55">Por paciente</p>
      <ul className="mt-1 divide-y divide-white/10">
        {value.patients.map((person) => (
          <li key={person.name ?? ""} className="flex flex-wrap justify-between gap-2 py-2 text-sm text-white">
            <span className="min-w-0 break-words">{person.name ? displayName(person.name) : "Sem paciente informado"}</span>
            <span className="tabular-nums">
              {formatBRLWhole(person.approvedCents)}
              {person.openCents > 0 && <span className="text-white/55"> · {formatBRLWhole(person.openCents)} em aberto</span>}
            </span>
          </li>
        ))}
      </ul>
      {value.since && (
        <p className="mt-3 text-xs text-white/55">
          Soma dos tratamentos aprovados de todos os pacientes deste número, desde {monthYear.format(value.since)}. É o valor aprovado, não o pago.
        </p>
      )}
    </Block>
  );
}
