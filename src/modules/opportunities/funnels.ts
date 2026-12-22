import type { CrmStageKind, FunnelKind, Prisma, StageOutcome } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Funis de oportunidades. Convivem com o quadro atual do CRM (pipeline
 * `default`), que segue como está: etapas daqui não têm `kind` e os leads não
 * apontam para elas. Colunas aprovadas em
 * docs/SDD/contatos-oportunidades-plano.md, seção 4.1.
 */

type StageSeed = { systemKey: string; name: string; color: string; outcome: StageOutcome };
type FunnelSeed = { key: string; kind: FunnelKind; name: string; stages: StageSeed[] };

const GRAY = "#6B7280";
const IRIS = "#4B3CF0";
const BLUE = "#2563EB";
const CYAN = "#0891B2";
const AMBER = "#F59E0B";
const GREEN = "#059669";
const MINT = "#1FC8A3";

const open = (systemKey: string, name: string, color: string): StageSeed => ({ systemKey, name, color, outcome: "open" });
const won = (systemKey: string, name: string): StageSeed => ({ systemKey, name, color: MINT, outcome: "won" });
/** Parada, não descartada: exige motivo e data do próximo contato. */
const paused = (systemKey: string, name: string): StageSeed => ({ systemKey, name, color: GRAY, outcome: "lost" });

export const DENTAL_FUNNELS: FunnelSeed[] = [
  {
    key: "first_visit", kind: "first_visit", name: "Primeira avaliação",
    stages: [
      open("new_interest", "Novo interesse", GRAY),
      open("with_ai", "Atendimento com a IA", IRIS),
      open("waiting_team", "Aguardando a equipe", AMBER),
      open("with_team", "Atendimento com a equipe", BLUE),
      open("scheduled", "Avaliação agendada", CYAN),
      open("no_show", "Faltou", AMBER),
      open("attended", "Compareceu", GREEN),
      open("quote_sent", "Orçamento enviado", BLUE),
      won("starting_treatment", "Vai iniciar tratamento"),
      paused("resume_later", "Retomar depois"),
    ],
  },
  {
    key: "treatment", kind: "treatment", name: "Tratamento",
    stages: [
      open("in_treatment", "Em tratamento", BLUE),
      won("completed", "Tratamento concluído"),
      paused("paused", "Tratamento pausado"),
    ],
  },
  {
    key: "follow_up", kind: "follow_up", name: "Retorno",
    stages: [
      open("to_contact", "A contatar", GRAY),
      open("contacted", "Contatado", IRIS),
      open("scheduled", "Agendado", CYAN),
      won("returned", "Retornou"),
      paused("resume_later", "Retomar depois"),
    ],
  },
  {
    key: "reactivation", kind: "reactivation", name: "Reativação",
    stages: [
      open("to_contact", "A contatar", GRAY),
      open("replied", "Respondeu", IRIS),
      open("scheduled", "Agendado", CYAN),
      won("returned", "Voltou"),
      paused("resume_later", "Retomar depois"),
    ],
  },
];

/** Os funis padrão são de clínica odontológica. Conta sem nicho informado é uma. */
export function funnelsForNiche(niche: string | null | undefined): FunnelSeed[] {
  return !niche || niche === "odontologia" ? DENTAL_FUNNELS : [];
}

export function provisionDefaultFunnels(tenantId: string) {
  return prisma.$transaction((db) => ensureDefaultFunnels(db, tenantId), { isolationLevel: "ReadCommitted" });
}

/**
 * Cria os funis que faltam e devolve as chaves criadas. As etapas só nascem
 * junto com o funil, então nomes, ordem e arquivamentos da conta são mantidos.
 * Uma segunda chamada simultânea espera a primeira no índice (conta, chave).
 */
export async function ensureDefaultFunnels(db: Prisma.TransactionClient, tenantId: string): Promise<string[]> {
  const profile = await db.tenantProfile.findUnique({ where: { tenantId }, select: { niche: true } });
  const created: string[] = [];
  for (const [index, funnel] of funnelsForNiche(profile?.niche).entries()) {
    const { count } = await db.pipeline.createMany({
      data: { tenantId, key: funnel.key, kind: funnel.kind, name: funnel.name, niche: "odontologia", position: index + 1 },
      skipDuplicates: true,
    });
    if (!count) continue;
    const pipeline = await db.pipeline.findUniqueOrThrow({ where: { tenantId_key: { tenantId, key: funnel.key } }, select: { id: true } });
    await db.pipelineStage.createMany({
      data: funnel.stages.map((stage, position) => ({ ...stage, kind: null as CrmStageKind | null, tenantId, pipelineId: pipeline.id, position })),
    });
    created.push(funnel.key);
  }
  return created;
}
