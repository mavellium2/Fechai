import type { Niche } from "@/modules/agent-profile/fields";

/** Base de conhecimento de um nicho. Cada base tem versão, data e responsável. */
export type NicheKnowledge = {
  niche: Exclude<Niche, "outro">;
  version: string;
  date: string;
  owner: string;
  /** Precisa da revisão de um profissional da área antes de ir ao ar. */
  needsReview: boolean;
  /** Texto corrido, útil ao agente. Explica como o ramo funciona e nunca afirma o que a empresa oferece. */
  text: string;
};
