import type { CaptureResult } from "posthog-js";
import { describe, expect, it } from "vitest";
import { filterProductEvent, PRODUCT_TELEMETRY_CONFIG } from "@/lib/product-telemetry";

const actorId = "c123456789012345678901234";
const anonymousId = "6b520f86-645c-4e8d-a735-b782ef55005d";

function captured(event: string, properties: CaptureResult["properties"] = {}): CaptureResult {
  return { event, uuid: anonymousId, properties: { distinct_id: actorId, ...properties } };
}

describe("Telemetria de produto", () => {
  it("mantém desativadas a captura automática e a configuração remota do SDK", () => {
    expect(PRODUCT_TELEMETRY_CONFIG).toMatchObject({
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_exceptions: false,
      capture_performance: false,
      disable_session_recording: true,
      enable_heatmaps: false,
      advanced_disable_flags: true,
      before_send: filterProductEvent,
    });
  });

  it.each(["$pageview", "$pageleave", "$autocapture", "$snapshot", "$exception", "evento_sem_contrato"])(
    "descarta %s mesmo se passar pelas opções do SDK",
    (event) => expect(filterProductEvent(captured(event))).toBeNull(),
  );

  it("preserva somente métricas previstas e retira URLs e dados do contato", () => {
    const result = filterProductEvent({
      ...captured("conversation_summarized", {
        $current_url: "https://exemplo.test/conversas/contato?busca=Ana",
        $referrer: "https://exemplo.test/agenda?telefone=00000000000",
        $title: "Consulta de Ana",
        $device_id: anonymousId,
        $process_person_profile: true,
        message_count: 12,
        regenerated: true,
        name: "Ana",
        message: "Texto da consulta",
      }),
      $set: { email: "ana@example.test" },
      $set_once: { $initial_current_url: "https://exemplo.test/contatos/ana" },
    });
    expect(result?.properties).toEqual({
      distinct_id: actorId,
      $device_id: anonymousId,
      $process_person_profile: true,
      message_count: 12,
      regenerated: true,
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
      properties: { distinct_id: actorId, $anon_distinct_id: anonymousId },
      $set: { role: "OWNER" },
    });
    expect(result?.$set).toEqual({ role: "OWNER" });
    expect(result?.properties).not.toHaveProperty("$set");
  });

  it("descarta valores inesperados mesmo em propriedades permitidas", () => {
    expect(filterProductEvent(captured("conversation_summarized", {
      message_count: "00000000000",
      regenerated: { text: "conteúdo livre" },
      $session_id: "ana@example.test",
    }))?.properties).toEqual({ distinct_id: actorId });
    expect(filterProductEvent(captured("contact_creation_submitted", {
      distinct_id: "ana@example.test",
    }))).toBeNull();
  });
});
