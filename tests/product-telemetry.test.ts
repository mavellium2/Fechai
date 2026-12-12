import type { CaptureResult } from "posthog-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { filterProductEvent, PRODUCT_TELEMETRY_CONFIG } from "@/lib/product-telemetry";

const actorId = "c123456789012345678901234";
const anonymousId = "6b520f86-645c-4e8d-a735-b782ef55005d";

function captured(event: string, properties: CaptureResult["properties"] = {}): CaptureResult {
  return { event, uuid: anonymousId, properties: { distinct_id: actorId, ...properties } };
}

describe("Telemetria de produto", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("mantém desativadas a captura automática e a configuração remota do SDK", () => {
    expect(PRODUCT_TELEMETRY_CONFIG).toMatchObject({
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
      before_send: filterProductEvent,
    });
  });

  it.each(["$pageview", "$pageleave", "$autocapture", "$snapshot", "$exception", "evento_sem_contrato"])(
    "descarta %s mesmo se passar pelas opções do SDK",
    (event) => expect(filterProductEvent(captured(event))).toBeNull(),
  );

  it("descarta até identificação e eventos explícitos nas rotas clínicas após navegar", () => {
    const location = { pathname: "/planos" };
    vi.stubGlobal("window", { location });
    const capture = PRODUCT_TELEMETRY_CONFIG.before_send;
    expect(capture(captured("plan_selected"))?.event).toBe("plan_selected");

    for (const pathname of [
      "/conversas/contato", "/contatos/novo", "/agenda", "/crm/contato", "/inicio", "/admin/suporte",
      "/conve%72sas", "/%2Fconversas", "/%zz", "/configuracoes/historico", "/integracoes/recuperacao",
      "/agentes/5511999999999", "/tela-nova",
    ]) {
      location.pathname = pathname;
      expect(capture(captured("plan_selected"))).toBeNull();
      expect(capture(captured("$identify"))).toBeNull();
    }

    location.pathname = "/integracoes";
    expect(capture(captured("widget_enabled_toggled"))?.event).toBe("widget_enabled_toggled");
    location.pathname = `/agentes/${actorId}`;
    expect(capture(captured("knowledge_document_submitted"))?.event).toBe("knowledge_document_submitted");
  });

  it("conserva apenas o token público configurado e limita a URL automática à origem", () => {
    const token = "phc_projeto_sintetico";
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", token);
    vi.stubGlobal("window", { location: { pathname: "/planos", origin: "https://app.example.test" } });
    const capture = PRODUCT_TELEMETRY_CONFIG.before_send;
    expect(capture(captured("plan_selected", { token, $current_url: "/conversas?nome=Paciente" }))?.properties)
      .toEqual({ distinct_id: actorId, $geoip_disable: true, token });
    expect(capture(captured("plan_selected", { token: "ana@example.test" }))).toBeNull();
    expect(PRODUCT_TELEMETRY_CONFIG.get_current_url()).toBe("https://app.example.test");
  });

  it("recusa metadados livres em eventos de produto", () => {
    const event = captured("plan_selected");
    expect(filterProductEvent({ ...event, uuid: "https://app.example.test/conversas/ana" })).toBeNull();
    expect(filterProductEvent({ ...event, timestamp: new Date(Number.NaN) })).toBeNull();
    expect(filterProductEvent({ ...event, timestamp: new Date(0) })).toMatchObject({ timestamp: new Date(0) });
  });

  it.each([
    "appointment_creation_submitted", "contact_creation_submitted", "conversation_agent_pause_toggled",
    "conversation_status_changed", "conversation_summarized", "manual_audio_message_submitted",
    "manual_message_sent", "manual_message_submitted", "test_client_message_submitted",
  ])("descarta o evento clínico %s mesmo após sair da tela", (event) => {
    vi.stubGlobal("window", { location: { pathname: "/integracoes" } });
    expect(filterProductEvent(captured(event))).toBeNull();
  });

  it("preserva somente métricas previstas e retira URLs e dados do contato", () => {
    const result = filterProductEvent({
      ...captured("onboarding_completed", {
        $current_url: "https://exemplo.test/conversas/contato?busca=Ana",
        $referrer: "https://exemplo.test/agenda?telefone=00000000000",
        $title: "Consulta de Ana",
      $geoip_disable: false,
      $ip: "192.0.2.1",
        $device_id: anonymousId,
        $process_person_profile: true,
        process_count: 12,
        name: "Ana",
        message: "Texto da consulta",
      }),
      $set: { email: "ana@example.test" },
      $set_once: { $initial_current_url: "https://exemplo.test/contatos/ana" },
    });
    expect(result?.properties).toEqual({
      distinct_id: actorId,
      $geoip_disable: true,
      $device_id: anonymousId,
      $process_person_profile: true,
      process_count: 12,
    });
    expect(result).not.toHaveProperty("$set");
    expect(result).not.toHaveProperty("$set_once");
  });

  it("preserva a ligação com a sessão anônima, sem e-mail nem campos automáticos", () => {
    const result = filterProductEvent({
      ...captured("$identify", { $anon_distinct_id: anonymousId, $set: { name: "Ana" } }),
      $set: { role: "OWNER", email: "ana@example.test" },
    });
    expect(result).toMatchObject({
      properties: { distinct_id: actorId, $anon_distinct_id: anonymousId, $geoip_disable: true },
      $set: { role: "OWNER" },
    });
    expect(result?.$set).toEqual({ role: "OWNER" });
    expect(result?.properties).not.toHaveProperty("$set");
  });

  it("descarta valores inesperados mesmo em propriedades permitidas", () => {
    expect(filterProductEvent(captured("onboarding_completed", {
      process_count: { text: "conteúdo livre" },
      $session_id: "ana@example.test",
    }))?.properties).toEqual({ distinct_id: actorId, $geoip_disable: true });
    expect(filterProductEvent(captured("onboarding_completed", {
      distinct_id: "ana@example.test",
    }))).toBeNull();
  });
});
