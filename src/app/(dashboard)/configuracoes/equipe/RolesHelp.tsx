"use client";

import { useState } from "react";
import { Check, Minus } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { hasPermission, PERMISSIONS, TEAM_ROLE_LABELS, type Permission, type TeamRoleKey } from "@/lib/permissions";

const SUMMARY: Record<TeamRoleKey, string> = {
  OWNER: "Responsável pela conta: pode tudo, inclusive plano e cobrança.",
  ADMIN: "Gerencia o dia a dia e a equipe. Não mexe em plano, cobrança nem em Donos.",
  AGENT: "Atende conversas, usa a agenda e trabalha o CRM.",
  VIEWER: "Só acompanha: conversas, CRM e relatórios.",
};

const ROLES = Object.keys(TEAM_ROLE_LABELS) as TeamRoleKey[];

/**
 * Consulta do que cada papel faz, num modal que só abre quando a pessoa pede.
 * A tabela é montada da mesma matriz que o servidor usa, para nunca divergir.
 */
export function RolesHelp({ label, className, children }: {
  /** Nome acessível do gatilho, quando o conteúdo não diz o que ele faz. */
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={label}
        onClick={() => setOpen(true)}
        className={cn("cursor-pointer rounded-control focus-visible:ring-2 focus-visible:ring-iris", className)}
      >
        {children}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="O que cada cargo pode fazer" size="full">
        <div className="space-y-5">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROLES.map((role) => (
              <div key={role}>
                <dt className="text-sm font-semibold text-white">{TEAM_ROLE_LABELS[role]}</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-white/60">{SUMMARY[role]}</dd>
              </div>
            ))}
          </dl>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead>
                <tr className="text-xs text-white/55">
                  <th scope="col" className="py-2 pr-4 text-left font-medium">Permissão</th>
                  {ROLES.map((role) => <th key={role} scope="col" className="w-24 px-2 py-2 font-medium">{TEAM_ROLE_LABELS[role]}</th>)}
                </tr>
              </thead>
              <tbody>
                {(Object.keys(PERMISSIONS) as Permission[]).map((permission) => (
                  <tr key={permission} className="border-t border-white/10">
                    <th scope="row" className="py-2 pr-4 text-left font-normal text-white/75">{PERMISSIONS[permission]}</th>
                    {ROLES.map((role) => {
                      const allowed = hasPermission(role, permission);
                      return (
                        <td key={role} className="px-2 py-2 text-center">
                          {allowed
                            ? <Check size={16} aria-hidden className="mx-auto text-iris panel:text-white" />
                            : <Minus size={14} aria-hidden className="mx-auto text-white/30" />}
                          <span className="sr-only">{allowed ? "Pode" : "Não pode"}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </>
  );
}
