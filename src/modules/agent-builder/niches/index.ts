import type { Niche } from "@/modules/agent-profile/fields";
import { IMOBILIARIA_KNOWLEDGE } from "./imobiliaria";
import { ODONTOLOGIA_KNOWLEDGE } from "./odontologia";
import type { NicheKnowledge } from "./types";

export type { NicheKnowledge } from "./types";
export { draftOtherNicheKnowledge, type OtherNicheDraft, type OtherNicheInput } from "./other";

/** Base do nicho. "outro" não tem base pronta: `null` (o dono confere um rascunho em cartão). */
export function nicheKnowledge(niche: Niche): NicheKnowledge | null {
  if (niche === "odontologia") return ODONTOLOGIA_KNOWLEDGE;
  if (niche === "imobiliaria") return IMOBILIARIA_KNOWLEDGE;
  return null;
}
