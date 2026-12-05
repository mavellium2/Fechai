"use client";

import { useState } from "react";
import { Pencil, Trash2, UserCheck, UserX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useSaveFeedback } from "@/components/ui/toast";
import { TEAM_ROLE_LABELS, extrasFor, isTeamRoleKey, type Grantee } from "@/lib/permissions";
import { MemberModal, type MemberView } from "./MemberModal";
import { reactivateMemberAction } from "./actions";

type Option = { value: string; label: string };

export type MemberData = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  teamRole: string;
  extraPermissions: string[];
  active: boolean;
  lastSeen: string | null;
  deactivatedAt: string | null;
  deactivationReason: string | null;
  unitIds: string[];
  /** Ninguém mexe em si mesmo, e Admin não mexe em Dono. */
  isSelf: boolean;
  editable: boolean;
  /** Pode assumir atendimentos de quem for desativado. */
  canAttend: boolean;
};

const roleLabel = (role: string) => (isTeamRoleKey(role) ? TEAM_ROLE_LABELS[role] : role);

const ICON_BUTTON = "flex h-8 w-8 cursor-pointer items-center justify-center rounded-control text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-iris disabled:cursor-not-allowed disabled:opacity-40";

/** A equipe em tabela; clicar na pessoa abre a ficha dela. */
export function TeamTable({ members, roleOptions, units, actor }: {
  members: MemberData[];
  roleOptions: Option[];
  /** Unidades ativas; vazio quando a conta tem uma só (não há o que escolher). */
  units: Option[];
  /** Quem está olhando: ninguém libera o que não tem. */
  actor: Grantee;
}) {
  const [open, setOpen] = useState<{ id: string; view: MemberView } | null>(null);
  const reactivate = useSaveFeedback({ entity: "acesso" });
  const selected = members.find((member) => member.id === open?.id) ?? null;

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[48rem] border-collapse text-sm">
          <caption className="sr-only">Pessoas da equipe</caption>
          <thead>
            <tr className="border-b border-white/10 text-left text-xs text-white/55">
              <th scope="col" className="pb-2 pr-4 font-medium">Nome</th>
              <th scope="col" className="px-4 pb-2 font-medium">E-mail</th>
              <th scope="col" className="px-4 pb-2 font-medium">Cargo</th>
              <th scope="col" className="px-4 pb-2 font-medium">Acesso</th>
              <th scope="col" className="pb-2 pl-4 text-right font-medium">Ações</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const extras = isTeamRoleKey(member.teamRole) ? extrasFor(member.teamRole, member.extraPermissions).length : 0;
              const initials = member.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
              const show = (view: MemberView) => setOpen({ id: member.id, view });
              return (
                <tr key={member.id} onClick={() => show("edit")} className="cursor-pointer border-t border-white/10 transition-colors first:border-t-0 hover:bg-white/5">
                  <th scope="row" className="py-3 pr-4 text-left font-medium">
                    <button type="button" aria-haspopup="dialog" className="flex cursor-pointer items-center gap-3 rounded-control text-left focus-visible:ring-2 focus-visible:ring-iris">
                      <span aria-hidden className="font-display flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-iris text-sm font-semibold text-paper">
                        {member.avatarUrl
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={member.avatarUrl} alt="" className="h-full w-full object-cover" />
                          : initials}
                      </span>
                      <span className="flex flex-wrap items-center gap-2 text-white">
                        {member.name}
                        {member.isSelf && <Badge tone="iris">Você</Badge>}
                        {!member.active && <Badge tone="danger">Desativado</Badge>}
                      </span>
                    </button>
                  </th>
                  <td className="px-4 py-3 text-white/70">{member.email}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge>{roleLabel(member.teamRole)}</Badge>
                      {extras > 0 && <span className="text-xs text-white/55">+{extras} {extras === 1 ? "permissão" : "permissões"}</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-white/70">
                    {member.active
                      ? member.lastSeen ? `Último acesso ${member.lastSeen}` : "Ainda não entrou"
                      : `Desativado em ${member.deactivatedAt ?? "data não registrada"}`}
                  </td>
                  <td className="py-3 pl-4">
                    {member.editable && (
                      <div className="flex justify-end gap-1" onClick={(event) => event.stopPropagation()}>
                        <button type="button" className={ICON_BUTTON} title="Editar" aria-label={`Editar ${member.name}`} onClick={() => show("edit")}>
                          <Pencil size={16} aria-hidden />
                        </button>
                        {member.active ? (
                          <button type="button" className={ICON_BUTTON} title="Desativar" aria-label={`Desativar ${member.name}`} onClick={() => show("deactivate")}>
                            <UserX size={16} aria-hidden />
                          </button>
                        ) : (
                          <button type="button" className={ICON_BUTTON} title="Reativar" aria-label={`Reativar ${member.name}`} disabled={reactivate.saving}
                            onClick={() => reactivate.run(() => reactivateMemberAction(member.id))}>
                            <UserCheck size={16} aria-hidden />
                          </button>
                        )}
                        <button type="button" className={ICON_BUTTON} title="Excluir" aria-label={`Excluir ${member.name}`} onClick={() => show("delete")}>
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {selected && open && (
        <MemberModal
          key={selected.id}
          member={selected}
          view={open.view}
          onView={(view) => setOpen({ id: selected.id, view })}
          onClose={() => setOpen(null)}
          successors={members
            .filter((other) => other.id !== selected.id && other.active && other.canAttend)
            .map((other) => ({ value: other.id, label: other.isSelf ? `${other.name} (você)` : other.name }))}
          roleOptions={roleOptions}
          units={units}
          actor={actor}
        />
      )}
    </>
  );
}
