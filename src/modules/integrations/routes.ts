/**
 * Mapa de rotas do menu Integrações. Quem linka para uma integração usa estas
 * constantes, não a string: a sub-rota muda num lugar só.
 */
export const INTEGRATION_ROUTES = {
  catalog: "/integracoes",
  /** Grupo "Agenda" do catálogo (âncora, para os links antigos de calendários). */
  catalogAgenda: "/integracoes#agenda",
  whatsapp: "/integracoes/whatsapp",
  /** API oficial da Meta: página própria, separada do QR code. */
  whatsappOficial: "/integracoes/whatsapp-oficial",
  widget: "/integracoes/widget",
  instagram: "/integracoes/instagram",
  googleAgenda: "/integracoes/google-agenda",
  apple: "/integracoes/apple",
  clinicorp: "/integracoes/clinicorp",
  bitrix24: "/integracoes/bitrix24",
} as const;

/** WhatsApp de uma unidade específica (a principal é o padrão e dispensa o parâmetro). */
export function whatsappUnitHref(unitId: string): string {
  return `${INTEGRATION_ROUTES.whatsapp}?unidade=${encodeURIComponent(unitId)}`;
}

/**
 * Destino dos links antigos (`?aba=` e `?unidade=` em `/integracoes`).
 * `null` = fica no catálogo.
 */
export function legacyRedirect(params: { aba?: string; unidade?: string }): string | null {
  if (params.aba === "calendarios") return INTEGRATION_ROUTES.catalogAgenda;
  if (params.aba === "crm") return INTEGRATION_ROUTES.bitrix24;
  if (params.aba === "canais" || params.unidade) {
    return params.unidade ? whatsappUnitHref(params.unidade) : INTEGRATION_ROUTES.whatsapp;
  }
  return null;
}

/** Página de cada integração (usado em "Relacionadas"). */
export const GUIDE_HREF = {
  whatsapp: INTEGRATION_ROUTES.whatsapp,
  "whatsapp-oficial": INTEGRATION_ROUTES.whatsappOficial,
  widget: INTEGRATION_ROUTES.widget,
  instagram: INTEGRATION_ROUTES.instagram,
  google: INTEGRATION_ROUTES.googleAgenda,
  icloud: INTEGRATION_ROUTES.apple,
  clinicorp: INTEGRATION_ROUTES.clinicorp,
  bitrix24: INTEGRATION_ROUTES.bitrix24,
} as const;
