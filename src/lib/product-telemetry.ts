import type { CaptureResult, PostHogConfig } from "posthog-js";
import { ACTION_CATALOG } from "@/modules/agent-engine/actions";
import { PLANS } from "@/modules/billing/plans";

const PRODUCT_EVENTS = {
  account_registered: ["role"],
  agent_action_toggled: ["action_key", "enabled"],
  agent_creation_submitted: [],
  knowledge_document_removed: [],
  knowledge_document_submitted: ["files"],
  onboarding_completed: ["process_count"],
  plan_selected: ["plan_key", "checkout_required"],
  user_logged_in: ["role"],
  widget_enabled_toggled: ["enabled"],
} as const;

// Toda nova tela começa sem telemetria até entrar no contrato de produto.
const PRODUCT_PATH = /^\/(?:login|cadastro|onboarding|planos|integracoes|afiliado|configuracoes|agentes(?:\/c[a-z0-9]{24})?)\/?$/;

function canCaptureOnCurrentPage(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return PRODUCT_PATH.test(decodeURIComponent(window.location.pathname));
  } catch {
    return false;
  }
}

const isRole = (value: unknown): value is string => value === "OWNER" || value === "SUPERADMIN";
// O ator do produto usa CUID. O SDK gera UUID para navegador, sessão e visitante anônimo.
const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const isAnalyticsId = (value: unknown): value is string =>
  isUuid(value) || typeof value === "string" && /^c[a-z0-9]{24}$/i.test(value);

const FIELD_CHECKS = {
  action_key: (value: unknown) => ACTION_CATALOG.some(({ key }) => key === value),
  checkout_required: (value: unknown) => typeof value === "boolean",
  enabled: (value: unknown) => typeof value === "boolean",
  files: (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
  plan_key: (value: unknown) => PLANS.some(({ key }) => key === value),
  process_count: (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
  role: isRole,
};

/** O SDK acrescenta URL, título e referrer até nos eventos explícitos. Reconstrua o payload antes do envio. */
export function filterProductEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event || !canCaptureOnCurrentPage() || !(event.event === "$identify" || Object.hasOwn(PRODUCT_EVENTS, event.event))) return null;

  const { event: name, uuid, timestamp, properties: original } = event;
  if (!isUuid(uuid) || !isAnalyticsId(original?.distinct_id)) return null;
  if (timestamp !== undefined && (!(timestamp instanceof Date) || !Number.isFinite(timestamp.getTime()))) return null;
  const properties: Record<string, unknown> = { distinct_id: original.distinct_id, $geoip_disable: true };
  // O SDK descarta o evento se o filtro retirar o token público de ingestão.
  // Aceite apenas o projeto configurado no build, nunca um token vindo do evento.
  if (original.token !== undefined) {
    const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
    if (!projectToken || original.token !== projectToken) return null;
    properties.token = projectToken;
  }
  for (const key of ["$session_id", "$device_id"] as const) {
    if (isAnalyticsId(original[key])) properties[key] = original[key];
  }
  if (typeof original.$process_person_profile === "boolean") {
    properties.$process_person_profile = original.$process_person_profile;
  }

  if (name === "$identify") {
    if (isAnalyticsId(original.$anon_distinct_id)) properties.$anon_distinct_id = original.$anon_distinct_id;
    const role: unknown = event.$set?.role;
    return { event: name, uuid, timestamp, properties, ...(isRole(role) && { $set: { role } }) };
  }

  for (const key of PRODUCT_EVENTS[name as keyof typeof PRODUCT_EVENTS]) {
    if (FIELD_CHECKS[key](original[key])) properties[key] = original[key];
  }
  return { event: name, uuid, timestamp, properties };
}

export const PRODUCT_TELEMETRY_CONFIG = {
  autocapture: false,
  mask_all_text: true,
  mask_all_element_attributes: true,
  capture_pageview: false,
  capture_pageleave: false,
  capture_exceptions: false,
  capture_performance: false,
  disable_session_recording: true,
  enable_recording_console_log: false,
  session_recording: {
    blockSelector: "#conteudo",
    maskAllElementAttributes: true,
    maskAllInputs: true,
    maskTextSelector: "*",
  },
  enable_heatmaps: false,
  advanced_disable_flags: true,
  disable_external_dependency_loading: true,
  debug: false,
  save_referrer: false,
  save_campaign_params: false,
  get_current_url: () => typeof window === "undefined" ? "" : window.location.origin,
  on_request_error: () => console.warn("[posthog] envio indisponível."),
  before_send: filterProductEvent,
} satisfies Partial<PostHogConfig>;
