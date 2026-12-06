import type { ContactLinkKind, LeadOriginChannel } from "@prisma/client";

/** Importável por client component. */
export const DECLARED_ORIGINS: LeadOriginChannel[] = ["manual", "referral", "instagram", "site", "other"];

/** O que a outra pessoa é em relação ao contato aberto. `outgoing`: a ligação parte dele. */
export const LINK_CHOICES = [
  { value: "dependent", label: "Pessoa por quem este contato é responsável", shown: "Responsável por", kind: "responsible_for", outgoing: true },
  { value: "guardian", label: "Responsável por este contato", shown: "Quem é responsável", kind: "responsible_for", outgoing: false },
  { value: "relative", label: "Parente", shown: "Parente", kind: "relative_of", outgoing: true },
  { value: "referred", label: "Quem este contato indicou", shown: "Indicou", kind: "referred", outgoing: true },
  { value: "referrer", label: "Quem indicou este contato", shown: "Indicado por", kind: "referred", outgoing: false },
] as const satisfies readonly { value: string; label: string; shown: string; kind: ContactLinkKind; outgoing: boolean }[];

export const linkChoice = (value: string) => LINK_CHOICES.find((item) => item.value === value);

/** Como a ligação aparece na ficha de quem está de um dos lados. */
export function shownLink(kind: ContactLinkKind, outgoing: boolean) {
  const found = LINK_CHOICES.find((item) => item.kind === kind && (kind === "relative_of" || item.outgoing === outgoing));
  return found?.shown ?? "Ligação";
}
