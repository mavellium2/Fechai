import type { Metadata } from "next";
import { Search, Users } from "lucide-react";
import { requireSuperadmin } from "@/lib/session";
import { dateLabel, relativeTime } from "@/lib/format";
import { TEAM_ROLE_LABELS } from "@/lib/permissions";
import { listClientOptions, listPlatformUsers, PLATFORM_USERS_LIMIT } from "@/modules/admin/service";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { SuperadminAccess } from "./SuperadminAccess";
import { NewUser } from "./NewUser";
import { UserActions } from "./UserActions";

export const metadata: Metadata = { title: "Usuários" };

const COLUMNS = ["Nome", "E-mail", "Cliente", "Cargo", "Acesso"];

/** Todas as pessoas com login, de todos os clientes. */
export default async function UsuariosPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requireSuperadmin();
  const q = (await searchParams).q?.trim() ?? "";
  const [users, clients] = await Promise.all([listPlatformUsers(q), listClientOptions()]);
  const now = new Date();

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="admin"
        title="Usuários"
        actions={
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-mono text-micro uppercase tracking-[0.15em] text-white/60">
              {users.length}{users.length === PLATFORM_USERS_LIMIT ? "+" : ""} {users.length === 1 ? "usuário" : "usuários"}
            </span>
            <NewUser clients={clients} />
          </div>
        }
      />

      <form method="get" className="flex flex-wrap items-end gap-3">
        <Field label="Buscar usuário" htmlFor="busca-usuario" className="w-full max-w-sm">
          <Input {...fieldProps("busca-usuario")} type="search" name="q" defaultValue={q} placeholder="Nome, e-mail ou cliente" />
        </Field>
        <Button type="submit" variant="soft">
          <Search size={15} aria-hidden />
          Buscar
        </Button>
      </form>

      {users.length === 0 ? (
        <div className="rounded-surface border border-white/10 bg-white/5">
          <EmptyState
            icon={Users}
            title={q ? `Nenhum usuário com “${q}”` : "Nenhum usuário ainda"}
            description={q ? "Confira a grafia ou limpe a busca para ver todos." : "Os usuários aparecem aqui quando um cliente é criado."}
          />
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabela de usuários (rolagem horizontal)"
          className="overflow-x-auto rounded-surface border border-white/10 bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
        >
          <table className="w-full min-w-[56rem] text-left text-sm">
            <caption className="sr-only">Usuários de todos os clientes</caption>
            <thead className="font-mono text-micro uppercase tracking-[0.15em] text-white/55">
              <tr>
                {COLUMNS.map((label) => <th key={label} scope="col" className="px-4 py-3 font-medium">{label}</th>)}
                <th scope="col" className="px-4 py-3 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const superadmin = user.role === "SUPERADMIN";
                const suspended = user.tenant.status === "suspended";
                const name = user.name?.trim() || user.email;
                return (
                  <tr key={user.id} className="border-t border-white/10">
                    <th scope="row" className="px-4 py-3 font-medium text-white">
                      <span className="flex flex-wrap items-center gap-2">
                        {name}
                        {user.id === session.user.id && <Badge tone="iris">Você</Badge>}
                        {!user.active && <Badge tone="danger">Desativado</Badge>}
                      </span>
                    </th>
                    <td className="px-4 py-3 text-white/70">{user.email}</td>
                    <td className="px-4 py-3 text-white/70">
                      <span className="flex flex-wrap items-center gap-2">
                        {user.tenant.name}
                        {suspended && <Badge tone="danger">Suspenso</Badge>}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={superadmin ? "iris" : undefined}>{superadmin ? "Superadmin" : TEAM_ROLE_LABELS[user.teamRole]}</Badge>
                    </td>
                    <td className="px-4 py-3 text-white/70">
                      {!user.active
                        ? `Desativado em ${user.deactivatedAt ? dateLabel(user.deactivatedAt) : "data não registrada"}`
                        : user.lastSeenAt ? `Último acesso ${relativeTime(user.lastSeenAt, now)}` : "Ainda não entrou"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        {user.id !== session.user.id && (superadmin || user.active) && <SuperadminAccess userId={user.id} name={name} isSuperadmin={superadmin} />}
                        {!superadmin && (
                          <UserActions
                            user={{ id: user.id, email: user.email, role: user.role }}
                            name={name}
                            canImpersonate={user.active && user.tenant.status === "active" && user.tenant._count.users === 0}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
