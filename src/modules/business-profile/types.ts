import type { BusinessHours, Service } from "@/modules/agent-profile/fields";

/**
 * Contrato do Perfil do negócio (docs/SDD/roteiro-de-entrada.md, fase 2).
 * O Perfil pertence à conta e os agentes leem dele, sem copiar. Fica sobre a
 * tabela `AgentProfile` (uma linha por conta), que já guarda a ficha.
 *
 * Três peças trabalham contra este arquivo:
 * - `service.ts`/`migrate.ts` (dados): ler, gravar, listar agentes que usam, migrar contas;
 * - o prompt do motor (camada 4, "Fatos da empresa"), montado pelo sistema a cada turno;
 * - as funções `business_info` e `schedule` do assistente, que passam a gravar aqui.
 */

/** Fatos do negócio que valem para qualquer agente da conta. Dinheiro em centavos. */
export type BusinessFacts = {
  address: string | null;
  services: Service[];
  payment: string[];
  insurances: string[];
  businessHours: BusinessHours;
};

/** Campos que um agente-assistente pode gravar no Perfil (todos opcionais: ausente = não mexe). */
export type BusinessFactsPatch = Partial<BusinessFacts>;

export type FactsOrigin = "dono" | "assistente" | "material" | "migracao";

export type BusinessProfileService = {
  /** Lê os fatos da conta. Sempre filtra por tenantId. Sem linha, devolve fatos vazios. */
  getBusinessFacts(tenantId: string): Promise<BusinessFacts>;
  /**
   * Grava só os campos do patch, pela mesma porta da ficha (`setProfileField`:
   * validação, trilha em AgentProfileChange e proteção do que foi editado à mão).
   */
  saveBusinessFacts(tenantId: string, patch: BusinessFactsPatch, origin: FactsOrigin): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Agentes ativos (não arquivados) da conta que leem o Perfil: a tela avisa quais mudam. */
  agentsReadingProfile(tenantId: string): Promise<{ id: string; name: string }[]>;
};
