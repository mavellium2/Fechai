import { vi } from "vitest";

/**
 * Unidades (SEG-07) para testes de unidade que mockam o Prisma: a conta tem só a
 * principal, como toda conta de antes das unidades. Os testes de unidade de
 * verdade estão em `equipe-unidades.integration.test.ts`, no PostgreSQL.
 *
 *   vi.mock("@/modules/units/units", async () => (await import("./helpers/units-mock")).unitsMock());
 */
export const PRIMARY_UNIT_ID = "unit-1";

export const PRIMARY_UNIT = {
  id: PRIMARY_UNIT_ID,
  name: "Unidade principal",
  isPrimary: true,
  active: true,
  agentId: null,
  clinicorpBusinessId: null,
};

/** Dados de uma conta com a unidade principal e sem números legados a adotar. */
export function primaryUnitPrisma() {
  return {
    unit: {
      findFirst: async () => PRIMARY_UNIT,
      findMany: async () => [PRIMARY_UNIT],
    },
    whatsappInstance: { count: async () => 0 },
  };
}

export function unitsMock() {
  return {
    PRIMARY_UNIT_NAME: "Unidade principal",
    UNIT_PROBLEM_MESSAGES: {},
    ensurePrimaryUnit: vi.fn(async () => PRIMARY_UNIT),
    resolveUnitId: vi.fn(async () => PRIMARY_UNIT_ID),
    listUnits: vi.fn(async () => [PRIMARY_UNIT]),
    unitAgentId: vi.fn(async () => null),
    unitsOfMember: vi.fn(async () => null),
    memberUnitScope: vi.fn(async () => null),
    conversationUnitWhere: vi.fn(async () => ({})),
    appointmentUnitWhere: vi.fn(async () => ({})),
    resolveUnitScope: vi.fn(async () => ({ units: [PRIMARY_UNIT], selected: null, ids: null, primaryId: PRIMARY_UNIT_ID, restricted: false })),
    conversationWhereForUnits: vi.fn(() => ({})),
    appointmentWhereForUnits: vi.fn(() => ({})),
    leadWhereForUnits: vi.fn(() => ({})),
    clinicorpBusinessesFor: vi.fn(() => [null]),
    agendaUnit: vi.fn(async () => undefined),
    tenantClinicorpBusinesses: vi.fn(async () => [null]),
    setMemberUnits: vi.fn(async () => undefined),
    createUnit: vi.fn(),
    updateUnit: vi.fn(),
    setUnitActive: vi.fn(),
  };
}
