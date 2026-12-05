/** Telas do painel que contam como uso. Importável por client component. */
export const AREA_LABELS = {
  inicio: "Início",
  conversas: "Conversas",
  agenda: "Agenda",
  perguntas: "Perguntas",
  contatos: "Contatos",
  agentes: "Agentes",
  crm: "CRM",
  disparos: "Disparos",
  campanhas: "Campanhas",
  relatorios: "Relatórios",
  integracoes: "Integrações",
  whatsapp: "WhatsApp",
  configuracoes: "Configurações",
} as const;
export type Area = keyof typeof AREA_LABELS;
export const isArea = (value: unknown): value is Area => typeof value === "string" && Object.hasOwn(AREA_LABELS, value);

export function areaOf(pathname: string): Area | null {
  const first = pathname.split("/")[1] ?? "";
  return isArea(first) ? first : null;
}
