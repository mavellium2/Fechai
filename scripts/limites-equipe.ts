import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { planOf } from "../src/modules/billing/plans";

/**
 * SEG-22: antes do deploy, confere se alguma conta já passa dos limites de
 * pessoas, unidades ou números do plano. Só lê e não grava nada.
 *
 * Passar do limite não derruba ninguém (o limite só barra o próximo convite,
 * unidade ou número), mas a conta acima dele não consegue convidar nem conectar
 * e precisa de override do admin em /admin/clientes.
 *
 * Saída: só id da conta e contagens, sem nome, e-mail ou telefone.
 *
 *   npx tsx scripts/limites-equipe.ts
 */
const db = new PrismaClient();

async function main() {
  const now = new Date();
  const tenants = await db.tenant.findMany({
    select: { id: true, planKey: true, userLimitOverride: true, unitLimitOverride: true, whatsappNumberLimitOverride: true },
  });
  let over = 0;
  for (const tenant of tenants) {
    const plan = planOf(tenant.planKey);
    const [members, invites, units, numbers] = await Promise.all([
      db.user.count({ where: { tenantId: tenant.id, role: "OWNER", usesProduct: true, active: true } }),
      db.invitation.count({ where: { tenantId: tenant.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } }),
      db.unit.count({ where: { tenantId: tenant.id, active: true } }),
      db.whatsappInstance.count({ where: { tenantId: tenant.id, externalId: { not: null } } }),
    ]);
    const checks = [
      ["pessoas", members + invites, tenant.userLimitOverride ?? plan.maxUsers],
      ["unidades", Math.max(units, 1), tenant.unitLimitOverride ?? plan.maxUnits],
      ["números", numbers, tenant.whatsappNumberLimitOverride ?? plan.maxWhatsappNumbers],
    ] as const;
    const problems = checks.filter(([, used, limit]) => used > limit);
    if (!problems.length) continue;
    over++;
    console.log(`${tenant.id} (${tenant.planKey}): ${problems.map(([what, used, limit]) => `${what} ${used}/${limit}`).join(", ")}`);
  }
  console.log(over ? `\n${over} de ${tenants.length} contas acima de algum limite.` : `Nenhuma das ${tenants.length} contas passa dos limites.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Falha ao conferir os limites.");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
