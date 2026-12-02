/**
 * Completa um mock de `@/lib/session` com as porteiras de permissão (SEG-05).
 *
 * Os testes que simulam só `requireTenant` testam outra regra (conta da sessão,
 * conta suspensa, gravação); a permissão do papel tem os próprios testes em
 * `tests/permissoes.test.ts`. Aqui `requirePermission` e `requirePagePermission`
 * só repassam para o `requireTenant` simulado de cada arquivo.
 *
 * Uso: `vi.mock("@/lib/session", async () => (await import("./helpers/session-mock")).withPermissions({ requireTenant: ... }))`
 */
type Guards = Record<string, unknown> & { requireTenant?: (...args: unknown[]) => unknown };

type SessionLike = { user?: { id?: string; tenantId?: string; actorUserId?: string; impersonating?: boolean } } | undefined;

export function withPermissions<T extends Guards>(guards: T) {
  const tenant = () => (guards.requireTenant ? guards.requireTenant() : undefined);
  return {
    memberOf: (session: SessionLike) => ({
      userId: session?.user?.id ?? "usuario-logado",
      tenantId: session?.user?.tenantId ?? "",
      teamRole: "OWNER",
      actorUserId: session?.user?.actorUserId ?? session?.user?.id ?? "usuario-logado",
      impersonating: Boolean(session?.user?.impersonating),
    }),
    teamRoleOf: () => "OWNER",
    assertPermission: () => {},
    requirePermission: async () => tenant(),
    requirePagePermission: async () => tenant(),
    ...guards,
  };
}
