"use client";

import { extrasFor, GRANTABLE_PERMISSIONS, hasPermission, PERMISSIONS, type Grantee, type Permission, type TeamRoleKey } from "@/lib/permissions";

/**
 * Permissões de uma pessoa: as do cargo vêm marcadas e travadas; as demais
 * podem ser liberadas. Grava junto com a ficha; as travas valem no servidor.
 */
export function MemberPermissions({ teamRole, chosen, onChange, actor, disabled }: {
  teamRole: TeamRoleKey;
  chosen: string[];
  onChange: (next: string[]) => void;
  actor: Grantee;
  disabled: boolean;
}) {
  const next = extrasFor(teamRole, chosen);

  function toggle(permission: Permission, on: boolean) {
    onChange(on ? [...next, permission] : next.filter((key) => key !== permission));
  }

  return (
    <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
      {GRANTABLE_PERMISSIONS.map((permission) => {
        const fromRole = hasPermission(teamRole, permission);
        const checked = fromRole || next.includes(permission);
        const locked = disabled || fromRole || (!checked && !hasPermission(actor, permission));
        return (
          <li key={permission}>
            <label className="flex items-start gap-2 text-sm text-white/80">
              <input type="checkbox" className="mt-1 accent-iris" checked={checked} disabled={locked}
                onChange={(event) => toggle(permission, event.target.checked)} />
              <span>
                {PERMISSIONS[permission]}
                {fromRole && <span className="text-xs text-white/50"> · do cargo</span>}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
