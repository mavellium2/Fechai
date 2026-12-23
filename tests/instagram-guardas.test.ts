import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NOT_INSTAGRAM_PHONE, canSendWhatsApp, instagramHandleLabel } from "@/lib/contact-channel";
import { isSyntheticPhone, phoneLabel, waLink } from "@/lib/format";
import { normalizeBroadcastPhone } from "@/modules/whatsapp/phone";
import { parsePastedContacts } from "@/modules/broadcasts/contacts";
import { formatHandoffNotice } from "@/modules/crm/handoff";
import { maskPhone } from "@/modules/knowledge-gaps/mask";
import { evaluateSurvey, type SurveyCandidate } from "@/modules/satisfaction/eligibility";
import { DEFAULT_SURVEY_SETTINGS } from "@/modules/satisfaction/settings";

/**
 * O contato do Instagram é `Lead.phone = "ig:<IGSID>"`. Nada que trate o
 * telefone como número de WhatsApp pode tocar nele: exibição, envio, seleção.
 */
const IG = "ig:17841400000000001";

describe("exibição", () => {
  it("nunca mostra ig:… nem telefone formatado", () => {
    expect(phoneLabel(IG)).toBe("Instagram");
    expect(phoneLabel(IG, "Ana Souza")).toBe("Instagram");
    expect(phoneLabel(IG, "ana.souza")).toBe("@ana.souza");
    expect(phoneLabel(IG, "@ana_souza")).toBe("@ana_souza");
    expect(phoneLabel(IG)).not.toMatch(/\d/);
  });
  it("telefone de verdade segue igual", () => {
    expect(phoneLabel("5511987654321", "ana.souza")).toBe("(11) 98765-4321");
    expect(phoneLabel("sandbox:a1")).toBe("teste no sandbox");
  });
  it("sem link de WhatsApp e tratado como sintético", () => {
    expect(waLink(IG)).toBeNull();
    expect(isSyntheticPhone(IG)).toBe(true);
    expect(isSyntheticPhone("5511987654321")).toBe(false);
  });
  it("rótulo do usuário", () => {
    expect(instagramHandleLabel("João da Silva")).toBe("Instagram");
    expect(instagramHandleLabel(null)).toBe("Instagram");
    expect(instagramHandleLabel("joao_silva.1")).toBe("@joao_silva.1");
  });
  it("máscaras e avisos não vazam o IGSID", () => {
    expect(maskPhone(IG)).toBe("contato do Instagram");
    const notice = formatHandoffNotice({ name: "Ana", phone: IG, summary: "Quer preço" });
    expect(notice).toContain("Instagram");
    expect(notice).not.toContain("17841400000000001");
  });
});

describe("envio por WhatsApp", () => {
  it("canSendWhatsApp barra ig:, web: e sandbox:", () => {
    expect(canSendWhatsApp(IG)).toBe(false);
    expect(canSendWhatsApp("web:abc")).toBe(false);
    expect(canSendWhatsApp("sandbox:x")).toBe(false);
    expect(canSendWhatsApp(null)).toBe(false);
    expect(canSendWhatsApp("5511987654321")).toBe(true);
  });
  it("filtro Prisma exclui o prefixo", () => {
    expect(NOT_INSTAGRAM_PHONE).toEqual({ not: { startsWith: "ig:" } });
  });
  it("Disparos: ig: não normaliza e não entra por colagem nem planilha", () => {
    expect(normalizeBroadcastPhone(IG)).toBeNull();
    expect(normalizeBroadcastPhone("17841400000000001")).toBeNull();
    expect(parsePastedContacts(`Ana ${IG}`).filter((r) => r.ok)).toHaveLength(0);
  });
});

describe("satisfação", () => {
  const settings = DEFAULT_SURVEY_SETTINGS;
  it("contato do Instagram fica sem canal", () => {
    const c = {
      isTest: false, leadIsTest: false, whatsappProvider: "evolution", viaInstagram: true, agentEnabled: true,
      needsHuman: false, agentPaused: false, handoffInEpisode: false, followUpReason: null, blocked: false,
      lastInboundAt: new Date(), lastMessage: null, lastMessageAutomated: false, contactMessages: 5, agentReplies: 5,
      followUpActive: false, inReactivation: false, hasOpenSurvey: false, surveyCreatedAfterLastInbound: false, lastReceivedAt: null,
    } satisfies SurveyCandidate;
    expect(evaluateSurvey({ ...c }, { ...settings, enabled: true }, new Date())).toEqual({ action: "skip", reason: "no_channel" });
  });
});

describe("toda seleção para envio exclui ig:", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const guarded: [string, RegExp][] = [
    ["workers/follow-up-worker/scan.ts", /phone: NOT_INSTAGRAM_PHONE/],
    ["workers/follow-up-worker/reminder-scan-data.ts", /isTest: false, phone: NOT_INSTAGRAM_PHONE/],
    ["workers/follow-up-worker/reminder-recheck.ts", /isTest: false, phone: NOT_INSTAGRAM_PHONE/],
    ["workers/follow-up-worker/satisfaction.ts", /phone: NOT_INSTAGRAM_PHONE/],
    ["src/modules/satisfaction/send.ts", /isInstagramPhone\(conv\.lead\.phone\)/],
    ["src/modules/broadcasts/contact-search.ts", /phone: NOT_INSTAGRAM_PHONE/],
    ["src/modules/knowledge-gaps/resume.ts", /isInstagramPhone\(c\.lead\.phone\)/],
    ["src/modules/agent-engine/recover-pending.ts", /isInstagramPhone\(phone\)/],
    ["src/modules/whatsapp/instances.ts", /startsWith: "ig:"/],
    ["src/modules/whatsapp/embedded-signup.ts", /startsWith: "ig:"/],
    ["src/modules/bitrix/worker.ts", /phone: NOT_INSTAGRAM_PHONE/],
  ];
  it.each(guarded)("%s", (path, pattern) => {
    expect(read(path)).toMatch(pattern);
  });
});
