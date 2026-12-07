import type { CaptureResult, PostHogConfig } from "posthog-js";
import { ACTION_CATALOG } from "@/modules/agent-engine/actions";
import { PLANS } from "@/modules/billing/plans";

const PRODUCT_EVENTS = {
  account_registered: ["role"],
  agent_action_toggled: ["action_key", "enabled"],
  agent_creation_submitted: [],
  appointment_creation_submitted: [],
  contact_creation_submitted: [],
  conversation_agent_pause_toggled: ["paused"],
  conversation_status_changed: ["status"],
  conversation_summarized: ["message_count", "regenerated"],
  knowledge_document_removed: [],
  knowledge_document_submitted: ["files"],
  manual_audio_message_submitted: [],
  manual_message_sent: ["channel"],
  manual_message_submitted: [],
  onboarding_completed: ["process_count"],
  plan_selected: ["plan_key", "checkout_required"],
  test_client_message_submitted: [],
  user_logged_in: ["role"],
  widget_enabled_toggled: ["enabled"],
} as const;

const isRole = (value: unknown): value is string => value === "OWNER" || value === "SUPERADMIN";
// O ator do produto usa CUID. O SDK gera UUID para navegador, sessão e visitante anônimo.
const isAnalyticsId = (value: unknown): value is string =>
  typeof value === "string" && /^(?:c[a-z0-9]{24}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(value);

const FIELD_CHECKS = {
  action_key: (value: unknown) => ACTION_CATALOG.some(({ key }) => key === value),
  channel: (value: unknown) => value === "whatsapp",
  checkout_required: (value: unknown) => typeof value === "boolean",
  enabled: (value: unknown) => typeof value === "boolean",
  files: (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
  message_count: (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
  paused: (value: unknown) => typeof value === "boolean",
  plan_key: (value: unknown) => PLANS.some(({ key }) => key === value),
  process_count: (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
  regenerated: (value: unknown) => typeof value === "boolean",
  role: isRole,
  status: (value: unknown) => value === "agent_resumed" || value === "resolved" || value === "reopened",
};

/** O SDK acrescenta URL, título e referrer até nos eventos explícitos. Reconstrua o payload antes do envio. */
export function filterProductEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event || !(event.event === "$identify" || Object.hasOwn(PRODUCT_EVENTS, event.event))) return null;

  const { event: name, uuid, timestamp, properties: original } = event;
  if (!isAnalyticsId(original.distinct_id)) return null;
  const properties: Record<string, unknown> = { distinct_id: original.distinct_id };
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
  capture_pageview: false,
  capture_pageleave: false,
  capture_exceptions: false,
  capture_performance: false,
  disable_session_recording: true,
  enable_heatmaps: false,
  advanced_disable_flags: true,
  disable_external_dependency_loading: true,
  debug: false,
  save_referrer: false,
  save_campaign_params: false,
  ip: false,
  on_request_error: () => console.warn("[posthog] envio indisponível."),
  before_send: filterProductEvent,
} satisfies Partial<PostHogConfig>;
