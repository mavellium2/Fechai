"use client";

import { useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { useSaveFeedback } from "@/components/ui/toast";
import { TEAM_ROLE_LABELS, isTeamRoleKey } from "@/lib/permissions";
import { changeMemberRoleAction, deactivateMemberAction, reactivateMemberAction, setMemberUnitsAction } from "./actions";

type Option = { value: string; label: string };

export type MemberRowData = {
  id: string;
  name: string;
  email: string;
  teamRole: string;
  active: boolean;
  lastSeen: string | null;
  deactivatedAt: string | null;
  deactivationReason: string | null;
  unitIds: string[];
};

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * Uma pessoa da equipe. Os controles seguem as travas do servidor: ninguém
 * mexe em si mesmo, e Admin não mexe em Dono (`canManage`).
 */
export function MemberRow({ member, isSelf, canManage, roleOptions, units }: {
  member: MemberRowData;
  isSelf: boolean;
  canManage: boolean;
  roleOptions: Option[];
  /** Unidades ativas; vazio quando a conta tem uma só (não há o que escolher). */
  units: Option[];
}) {
  const save = useSaveFeedback({ entity: "acesso" });
  const reasonId = useId();
  const [unitIds, setUnitIds] = useState(member.unitIds);
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const editable = canManage && !isSelf;
  const roleLabel = isTeamRoleKey(member.teamRole) ? TEAM_ROLE_LABELS[member.teamRole] : member.teamRole;
  const restricted = member.teamRole === "AGENT" || member.teamRole === "VIEWER";
  // O menu mostra o papel atual mesmo quando o Admin não pode escolher "Dono".
  const options = roleOptions.some((option) => option.value === member.teamRole)
    ? roleOptions
    : [{ value: member.teamRole, label: roleLabel }, ...roleOptions];

  async function deactivate() {
    const result = await save.run(() => deactivateMemberAction(member.id, reason));
    if (result.ok) { setConfirming(false); setReason(""); }
  }

  return (
    <li className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-medium text-white">
            <span className="truncate">{member.name}</span>
            {isSelf && <Badge tone="iris">Você</Badge>}
            {!member.active && <Badge tone="danger">Desativado</Badge>}
          </p>
          <p className="truncate text-sm text-white/60">{member.email}</p>
          <p className="text-xs text-white/50">
            {member.active
              ? member.lastSeen ? `Último acesso ${member.lastSeen}` : "Ainda não entrou"
              : `Desativado em ${member.deactivatedAt ?? "data não registrada"}${member.deactivationReason ? ` · ${member.deactivationReason}` : ""}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editable && member.active
            ? <SelectMenu size="sm" className="min-w-36" label={`Papel de ${member.name}`} value={member.teamRole} disabled={save.saving}
                onChange={(next) => { if (next !== member.teamRole) void save.run(() => changeMemberRoleAction(member.id, next)); }}
                options={options} />
            : <Badge>{roleLabel}</Badge>}
          {editable && member.active && !confirming && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(true)}>Desativar</Button>
          )}
          {editable && !member.active && (
            <Button type="button" size="sm" variant="outline" loading={save.saving} onClick={() => save.run(() => reactivateMemberAction(member.id))}>
              Reativar
            </Button>
          )}
        </div>
      </div>

      {editable && member.active && units.length > 0 && restricted && (
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu multiple size="sm" className="min-w-48" label={`Unidades de ${member.name}`} placeholder="Todas as unidades"
            value={unitIds} onChange={setUnitIds} options={units} disabled={save.saving} />
          {!sameSet(unitIds, member.unitIds) && (
            <Button type="button" size="sm" variant="outline" loading={save.saving} onClick={() => save.run(() => setMemberUnitsAction(member.id, unitIds))}>
              Salvar unidades
            </Button>
          )}
        </div>
      )}

      {confirming && (
        <div className="space-y-2 rounded-lg border border-danger/30 p-3">
          <label htmlFor={reasonId} className="block text-sm text-white/80">
            Motivo (fica no histórico da pessoa). As sessões dela caem e as conversas dela voltam para a fila.
          </label>
          <Input id={reasonId} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} placeholder="Ex.: saiu da clínica" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="destructive" loading={save.saving} disabled={reason.trim().length < 3} onClick={deactivate}>
              Desativar acesso
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>Cancelar</Button>
          </div>
        </div>
      )}
    </li>
  );
}
