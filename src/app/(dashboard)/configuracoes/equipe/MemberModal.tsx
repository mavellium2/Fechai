"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import { useSaveFeedback } from "@/components/ui/toast";
import { TEAM_ROLE_LABELS, isTeamRoleKey, type Grantee } from "@/lib/permissions";
import { MemberPermissions } from "./MemberPermissions";
import { RolesHelp } from "./RolesHelp";
import type { MemberData } from "./TeamTable";
import { deactivateMemberAction, deleteMemberAction, memberTiesAction, reactivateMemberAction, updateMemberAction } from "./actions";
import { useVocabulary } from "@/components/vocabulary";

type Option = { value: string; label: string };
export type MemberView = "edit" | "deactivate" | "delete";
type Ties = Extract<Awaited<ReturnType<typeof memberTiesAction>>, { ok: true }>;

const TITLES: Record<MemberView, string> = { edit: "Usuário", deactivate: "Desativar acesso", delete: "Excluir usuário" };

type Props = {
  member: MemberData;
  view: MemberView;
  onView: (view: MemberView) => void;
  onClose: () => void;
  successors: Option[];
  roleOptions: Option[];
  units: Option[];
  actor: Grantee;
};

/** Os modais de uma pessoa: editar, desativar (passando o CRM adiante) e excluir, cada um aberto pela tabela. */
export function MemberModal(props: Props) {
  const { member, view, onClose } = props;
  return (
    <Modal open onClose={onClose} size="wide" title={TITLES[view]} description={`${member.name} · ${member.email}`}>
      {!member.editable ? <ReadOnly member={member} />
        : view === "edit" ? <EditMember {...props} />
        : view === "deactivate" ? <Deactivate {...props} />
        : <Remove {...props} />}
    </Modal>
  );
}

function ReadOnly({ member }: { member: MemberData }) {
  return (
    <p className="text-sm text-white/70">
      {member.isSelf
        ? <>Este é o seu usuário. Nome, foto e senha mudam em <Link href="/configuracoes" className="font-medium text-iris underline panel:text-white">Perfil</Link>; o cargo só outra pessoa da gestão muda.</>
        : "Só um Dono pode mudar os dados ou o acesso de um Dono."}
    </p>
  );
}

function EditMember({ member, onClose, roleOptions, units, actor }: Props) {
  const save = useSaveFeedback({ entity: "usuário" });
  const nameId = useId();
  const emailId = useId();
  const roleId = useId();
  const unitsId = useId();
  const [name, setName] = useState(member.name === member.email ? "" : member.name);
  const [email, setEmail] = useState(member.email);
  const [teamRole, setTeamRole] = useState(member.teamRole);
  const [permissions, setPermissions] = useState(member.extraPermissions);
  const [unitIds, setUnitIds] = useState(member.unitIds);
  const [error, setError] = useState<string | null>(null);
  const role = isTeamRoleKey(teamRole) ? teamRole : null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const result = await save.run(() => updateMemberAction(member.id, { name, email, teamRole, permissions, unitIds }));
    if (result.ok) onClose();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
  }

  async function reactivate() {
    setError(null);
    const result = await save.run(() => reactivateMemberAction(member.id));
    if (!result.ok) setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível reativar.");
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {!member.active && (
        <p className="rounded-lg border border-white/10 p-3 text-sm text-white/70">
          Desativado em {member.deactivatedAt ?? "data não registrada"}{member.deactivationReason ? ` · ${member.deactivationReason}` : ""}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" htmlFor={nameId}>
          <Input {...fieldProps(nameId)} value={name} onChange={(e) => setName(e.currentTarget.value)} minLength={2} maxLength={120} autoComplete="off" required />
        </Field>
        <Field label="E-mail" htmlFor={emailId} about="É o login da pessoa. Se mudar, ela precisa entrar de novo com o e-mail novo.">
          <Input {...fieldProps(emailId)} type="email" value={email} onChange={(e) => setEmail(e.currentTarget.value)} autoComplete="off" required />
        </Field>
        <Field label="Cargo" htmlFor={`${roleId}-menu`} labelId={roleId}>
          <SelectMenu label="Cargo" labelledBy={roleId} value={teamRole} options={roleOptions}
            // Papel novo começa sem extras, como no servidor.
            onChange={(next) => { setTeamRole(next); setPermissions(next === member.teamRole ? member.extraPermissions : []); }} />
        </Field>
        {units.length > 0 && (teamRole === "AGENT" || teamRole === "VIEWER") && (
          <Field label="Unidades" htmlFor={`${unitsId}-menu`} labelId={unitsId} about="Sem nenhuma marcada, a pessoa vê todas.">
            <SelectMenu multiple label="Unidades" labelledBy={unitsId} placeholder="Todas as unidades" value={unitIds} onChange={setUnitIds} options={units} />
          </Field>
        )}
      </div>

      <div className="space-y-3 border-t border-white/10 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Permissões</h3>
          <RolesHelp className="text-xs font-medium text-iris panel:text-white">Entenda os cargos</RolesHelp>
        </div>
        {role && role !== "OWNER"
          ? <MemberPermissions teamRole={role} chosen={permissions} onChange={setPermissions} actor={actor} disabled={save.saving} />
          : <p className="text-sm text-white/60">{role === "OWNER" ? `${TEAM_ROLE_LABELS.OWNER} pode tudo.` : "Sem permissões para este cargo."}</p>}
      </div>

      <FormFeedback error={error} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
        {!member.active && <Button type="button" size="sm" variant="outline" disabled={save.saving} onClick={reactivate}>Reativar</Button>}
        <Button type="submit" variant="soft" className="ml-auto" loading={save.saving}>Salvar alterações</Button>
      </div>
    </form>
  );
}

function useTies(userId: string) {
  const [ties, setTies] = useState<Ties | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    memberTiesAction(userId)
      .then((result) => { if (!alive) return; if (result.ok) setTies(result); else setError(result.error); })
      .catch(() => { if (alive) setError("Não foi possível conferir os vínculos. Feche e tente de novo."); });
    return () => { alive = false; };
  }, [userId]);
  return { ties, error };
}

const plural = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

function Deactivate({ member, onClose, successors }: Props) {
  const v = useVocabulary();
  const save = useSaveFeedback({ entity: "acesso" });
  const { ties, error: loadError } = useTies(member.id);
  const reasonId = useId();
  const successorLabel = useId();
  const [reason, setReason] = useState("");
  const [successorId, setSuccessorId] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!ties) return loadError ? <FormFeedback error={loadError} /> : <p role="status" className="text-sm text-white/60">Conferindo o CRM…</p>;
  const hasWork = ties.conversations > 0 || ties.tasks > 0;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const result = await save.run(() => deactivateMemberAction(member.id, reason, successorId || null));
    if (result.ok) onClose();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível desativar.");
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-white/70">A pessoa deixa de entrar e as sessões abertas caem. O nome continua no histórico, e dá para reativar depois.</p>
      {hasWork ? (
        <div className="space-y-3 rounded-lg border border-white/10 p-4">
          <p className="text-sm font-medium text-white">
            No CRM com {member.name}: {[
              ties.conversations ? plural(ties.conversations, "atendimento", "atendimentos") : null,
              ties.tasks ? plural(ties.tasks, "tarefa aberta", "tarefas abertas") : null,
            ].filter(Boolean).join(" e ")}.
          </p>
          <Field label="Quem vai assumir" htmlFor={`${successorLabel}-menu`} labelId={successorLabel}>
            <SelectMenu label="Quem vai assumir" labelledBy={successorLabel} placeholder="Escolha uma pessoa" value={successorId} onChange={setSuccessorId} options={successors} />
          </Field>
        </div>
      ) : (
        <p className="text-sm text-white/70">Não há atendimento nem tarefa aberta no CRM para transferir.</p>
      )}
      <Field label="Motivo" htmlFor={reasonId} about="Fica no histórico da pessoa.">
        <Input {...fieldProps(reasonId)} value={reason} onChange={(e) => setReason(e.currentTarget.value)} minLength={3} maxLength={300} placeholder={`Ex.: saiu da ${v.business}`} required />
      </Field>
      <FormFeedback error={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button type="submit" variant="destructive" loading={save.saving} disabled={reason.trim().length < 3 || (hasWork && !successorId)}>
          {hasWork ? "Transferir e desativar" : "Desativar acesso"}
        </Button>
      </div>
    </form>
  );
}

function Remove({ member, onView, onClose }: Props) {
  const save = useSaveFeedback({ entity: "usuário", action: "delete" });
  const { ties, error: loadError } = useTies(member.id);
  const [error, setError] = useState<string | null>(null);

  if (!ties) return loadError ? <FormFeedback error={loadError} /> : <p role="status" className="text-sm text-white/60">Conferindo os vínculos…</p>;
  const linked = ties.links.length > 0;

  async function remove() {
    setError(null);
    const result = await save.run(() => deleteMemberAction(member.id));
    if (result.ok) onClose();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível excluir.");
  }

  return (
    <div className="space-y-4">
      {linked ? (
        <>
          <p className="text-sm text-white/70">Não dá para excluir: {member.name} tem vínculos nesta conta.{member.active ? " Desative o acesso para a pessoa deixar de entrar sem perder o histórico." : ""}</p>
          <ul className="space-y-1 rounded-lg border border-white/10 p-4 text-sm text-white/80">
            {ties.links.map((link) => <li key={link.label} className="flex justify-between gap-4"><span>{link.label}</span><span className="tabular-nums">{link.count}</span></li>)}
          </ul>
        </>
      ) : (
        <p className="text-sm text-white/70">Esta pessoa não está vinculada a nada. A exclusão é definitiva e não dá para desfazer.</p>
      )}
      <FormFeedback error={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
        {!linked
          ? <Button type="button" variant="destructive" loading={save.saving} onClick={remove}>Excluir definitivamente</Button>
          : member.active && <Button type="button" variant="soft" onClick={() => onView("deactivate")}>Desativar acesso</Button>}
      </div>
    </div>
  );
}
