import { z } from "zod";

/** Saída da IA construtora (docs/SDD/roteiro-de-entrada.md, "Instruções da IA construtora"). */
export const builderOutputSchema = z.object({
  quem_e: z.string().trim().min(10).max(3000),
  missao: z.string().trim().min(10).max(2000),
  conhecimento_do_ramo: z.string().trim().min(10).max(5000),
  como_conduzir: z.array(z.string().trim().min(1).max(600)).min(3).max(10),
  exemplos: z.array(z.object({ pessoa: z.string().trim().min(1).max(600), agente: z.string().trim().min(1).max(900) })).min(1).max(6),
  resumo_para_o_dono: z.string().trim().min(10).max(2000),
  faltando: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  alertas: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
});
export type BuilderOutput = z.infer<typeof builderOutputSchema>;

/** Saída da IA revisora. */
export const reviewerOutputSchema = z.object({
  aprovado: z.boolean(),
  problemas: z.array(z.object({
    camada: z.string().trim().max(200).default(""),
    motivo: z.string().trim().max(1000).default(""),
    correcao: z.string().trim().max(1000).default(""),
  })).max(30).default([]),
});
export type ReviewerOutput = z.infer<typeof reviewerOutputSchema>;
export type ReviewProblem = ReviewerOutput["problemas"][number];

/** As camadas do prompt salvo (1, 2, 3, 5, 6 da construtora; 7 e 8 do sistema). 4 e 9 são do motor, a cada turno. */
export type PromptLayers = {
  quemE: string;
  missao: string;
  conhecimento: string;
  conduzir: string[];
  exemplos: { pessoa: string; agente: string }[];
  limites: string;
  formato: string;
  /** Resumo em linguagem comum para "Como este agente pensa". */
  resumo: string;
};

export type PromptSource = "construtora" | "padrao";
