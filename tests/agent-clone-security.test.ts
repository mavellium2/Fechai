import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyzeCloneDependencies,
  buildPresetSelection,
  evaluateDocumentCloneEligibility,
  type CloneBlueprint,
} from "@/modules/agent-intelligence/clone-policy";
import {
  sanitizeBirthdayConfigForClone,
  sanitizeBusinessText,
  sanitizeFollowUpConfigForClone,
  sanitizeHandoffConfigForClone,
  sanitizeNoShowConfigForClone,
  sanitizeScheduleConfigForClone,
} from "@/modules/agent-intelligence/clone-sanitizers";

const db = vi.hoisted(() => ({
  tenant: { findUnique: vi.fn() },
  agent: { findFirst: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  knowledgeGap: { findMany: vi.fn(), findFirst: vi.fn() },
  knowledgeDocument: { findFirst: vi.fn(), updateMany: vi.fn() },
  agentCloneRecord: { create: vi.fn() },
}));
const ingestDocument = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/knowledge-base/repository", () => ({ ingestDocument }));
vi.mock("@/lib/tenant-scope", () => ({
  systemScope: async <T>(_reason: string, fn: () => Promise<T>) => fn(),
}));

import { cloneAgentWithSelection } from "@/modules/agent-intelligence/clone-service";
import { setDocumentReusability } from "@/modules/agent-intelligence/document-governance";

function makeMinimalBlueprint(overrides?: Partial<CloneBlueprint>): CloneBlueprint {
  return {
    sourceAgent: {
      id: "ag-src",
      name: "Luna",
      tenantId: "t-src",
      tenantName: "Clínica Sorriso",
      enabled: true,
      isPrimary: true,
      businessName: "Clínica Sorriso",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    },
    categories: [
      {
        id: "tools",
        label: "Ferramentas",
        description: "Skills",
        items: [
          { id: "tools.schedule_meeting", categoryId: "tools", label: "Agendar", description: "", available: true, preview: "", consumesActionSlot: true },
          { id: "tools.follow_up", categoryId: "tools", label: "Follow-up", description: "", available: true, preview: "", consumesActionSlot: true },
          { id: "tools.handoff_human", categoryId: "tools", label: "Transbordo", description: "", available: true, preview: "", consumesActionSlot: true },
        ],
      },
      {
        id: "flows",
        label: "Fluxos",
        description: "Esteiras",
        items: [{ id: "flows.followUpNoReply", categoryId: "flows", label: "Sem resposta", description: "", available: true, preview: "" }],
      },
      {
        id: "integrations",
        label: "Integrações",
        description: "Preferências",
        items: [{ id: "integrations.schedulingPreferences", categoryId: "integrations", label: "Lembretes", description: "", available: true, preview: "" }],
      },
      {
        id: "voice",
        label: "Voz",
        description: "Voz",
        items: [
          { id: "voice.catalogVoice", categoryId: "voice", label: "Voz catálogo", description: "", available: false, preview: "" },
          { id: "voice.speakReplies", categoryId: "voice", label: "Responder em áudio", description: "", available: true, preview: "" },
        ],
      },
      {
        id: "prompts",
        label: "Prompts",
        description: "Prompt",
        items: [{ id: "prompts.systemPrompt", categoryId: "prompts", label: "Prompt", description: "", available: true, preview: "" }],
      },
    ],
    variables: [],
    rules: [],
    documents: [],
    blockedItems: [],
    promptMentionsBusiness: true,
    hasCatalogVoice: false,
    hasRecordedVoice: true,
    ...overrides,
  };
}

describe("política de elegibilidade e isolamento de documentos na clonagem", () => {
  it("bloqueia documentos não reutilizáveis, arquivos privados e aprendizados de clientes", () => {
    const gapIds = new Set(["doc-gap-link"]);

    expect(
      evaluateDocumentCloneEligibility({ id: "d1", title: "FAQ Geral", reusable: false, sourceKind: "manual", fileUrl: null }, gapIds),
    ).toMatchObject({ eligible: false });

    expect(
      evaluateDocumentCloneEligibility({ id: "d2", title: "FAQ", reusable: true, sourceKind: "knowledge_gap", fileUrl: null }, gapIds),
    ).toMatchObject({ eligible: false });

    expect(
      evaluateDocumentCloneEligibility({ id: "doc-gap-link", title: "FAQ", reusable: true, sourceKind: "manual", fileUrl: null }, gapIds),
    ).toMatchObject({ eligible: false });

    expect(
      evaluateDocumentCloneEligibility({ id: "d4", title: "Pergunta respondida: preço implante", reusable: true, sourceKind: "manual", fileUrl: null }, gapIds),
    ).toMatchObject({ eligible: false });

    expect(
      evaluateDocumentCloneEligibility({ id: "d5", title: "Tabela 2026", reusable: true, sourceKind: "manual", fileUrl: "https://storage.local/privado.pdf" }, gapIds),
    ).toMatchObject({ eligible: false });

    expect(
      evaluateDocumentCloneEligibility({ id: "d6", title: "Guia Genérico de Acolhimento", reusable: true, sourceKind: "manual", fileUrl: null }, gapIds),
    ).toEqual({ eligible: true });
  });
});

describe("sanitizadores de clonagem (zero vazamento de dados privados/credenciais)", () => {
  it("remove referências literais da empresa de origem no texto", () => {
    const clean = sanitizeBusinessText(
      "Olá! Sou da Clínica Sorriso (Unidade Centro) e a Clínica Sorriso agradece.",
      ["Clínica Sorriso", "Clínica Sorriso (Unidade Centro)"],
      "Clínica Nova",
    );
    expect(clean).toBe("Olá! Sou da Clínica Nova e a Clínica Nova agradece.");
  });

  it("remove grupo interno do WhatsApp no transbordo humano", () => {
    const clean = sanitizeHandoffConfigForClone(
      {
        notifyGroup: true,
        groupId: "120363999@g.us",
        groupName: "Recepção Sorriso VIP",
        groupReason: "Avisar equipe da Clínica Sorriso",
        whileWaiting: "Aguarde um instante.",
      },
      ["Clínica Sorriso"],
      true,
    );
    expect(clean.notifyGroup).toBe(false);
    expect(clean.groupId).toBeNull();
    expect(clean.groupName).toBeNull();
    expect(clean.groupReason).not.toContain("Clínica Sorriso");
  });

  it("remove endereço físico, feriados, IDs Clinicorp e templates Meta da agenda", () => {
    const clean = sanitizeScheduleConfigForClone(
      {
        durationMinutes: 45,
        location: "Rua das Flores, 123 - Sala 402",
        blockedDates: ["2026-12-25"],
        clinicorpQrEnabled: true,
        clinicorpReminderCategoryIds: [12, 34],
        clinicorpReminderRule: "Dr. Carlos - Implante",
        clinicorpQrRiskAcceptance: { acceptedAt: "2026-01-01", userId: "u1" },
        metaReminderTemplate: { name: "lembrete_clinica_a", language: "pt_BR" },
        reminderEnabled: true,
        reminders: [{ minutesBefore: 60, template: "Lembrete da Clínica Sorriso." }],
      },
      true,
      ["Clínica Sorriso"],
      true,
    );
    expect(clean.location).toBe("");
    expect(clean.blockedDates).toEqual([]);
    expect(clean.clinicorpQrEnabled).toBe(false);
    expect(clean.clinicorpReminderCategoryIds).toEqual([]);
    expect("clinicorpReminderRule" in clean).toBe(false);
    expect("clinicorpQrRiskAcceptance" in clean).toBe(false);
    expect("metaReminderTemplate" in clean).toBe(false);
    expect(clean.reminders[0].template).not.toContain("Clínica Sorriso");
  });

  it("copia seletivamente esteiras de follow-up e força automações comerciais desligadas", () => {
    const fu = sanitizeFollowUpConfigForClone(
      {
        noReply: { enabled: true, steps: [{ delayMinutes: 30, message: "Oi da Clínica Sorriso" }] },
        declined: { enabled: true, steps: [{ delayMinutes: 1440, message: "Volte quando puder" }] },
        window: { startHour: 8, endHour: 19 },
      },
      { noReply: true, declined: false, window: true },
      ["Clínica Sorriso"],
      true,
    );
    expect(fu.noReply.enabled).toBe(true);
    expect(fu.noReply.steps[0].message).not.toContain("Clínica Sorriso");
    expect(fu.declined.enabled).toBe(false);
    expect(fu.declined.steps).toEqual([]);
    expect(fu.window).toEqual({ startHour: 8, endHour: 19 });

    const bday = sanitizeBirthdayConfigForClone(
      {
        enabled: true,
        discount: "20% OFF",
        text: "Parabéns! Ganhe {{desconto}} na Clínica Sorriso",
        metaTemplate: { name: "aniversario_vip", language: "pt_BR" },
        metaConsentConfirmed: true,
      },
      ["Clínica Sorriso"],
      true,
    );
    expect(bday.enabled).toBe(false);
    expect(bday.discount).toBe("");
    expect(bday.metaTemplate).toBeNull();
    expect(bday.metaConsentConfirmed).toBe(false);
    expect(bday.text).not.toContain("Clínica Sorriso");

    const noShow = sanitizeNoShowConfigForClone(
      { enabled: true, hours: 2, ask: true, offer: true, text: "Sentimos sua falta na Clínica Sorriso" },
      ["Clínica Sorriso"],
      true,
    );
    expect(noShow.enabled).toBe(false);
    expect(noShow.channel.metaTemplate).toBeNull();
    expect(noShow.text).not.toContain("Clínica Sorriso");
  });
});

describe("detecção de dependências e presets de clonagem", () => {
  it("detecta dependências faltantes, menção à empresa e limite do plano", () => {
    const bp = makeMinimalBlueprint();
    const alerts = analyzeCloneDependencies(
      bp,
      {
        items: [
          "flows.followUpNoReply",
          "integrations.schedulingPreferences",
          "voice.speakReplies",
          "prompts.systemPrompt",
          "tools.handoff_human",
        ],
        documentIds: [],
        variableKeys: [],
        sanitizeBusinessReferences: false,
      },
      0,
    );

    const ids = alerts.map((a) => a.id);
    expect(ids).toContain("dep-follow-up");
    expect(ids).toContain("dep-scheduling");
    expect(ids).toContain("dep-voice");
    expect(ids).toContain("warn-business-ref");
    expect(ids).toContain("plan-action-limit");

    const safePreset = buildPresetSelection(bp, "full_safe");
    expect(safePreset.items).not.toContain("voice.speakReplies");
  });
});

describe("barreira de segurança no backend (cloneAgentWithSelection & governança)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.tenant.findUnique.mockResolvedValue({
      id: "t-dest",
      name: "Empresa Destino",
      planKey: "PRO",
      _count: { agents: 0 },
    });
    db.agent.findFirst.mockResolvedValue({
      id: "ag-src",
      tenantId: "t-src",
      name: "Rhyan",
      systemPrompt: "Você atende na Clínica Sorriso com empatia.",
      objective: "Agendar avaliações na Clínica Sorriso",
      personaDraft: { agentName: "Rhyan", businessName: "Clínica Sorriso", tone: "consultivo", avoid: "Nunca dê preço fechado" },
      variableDefinitions: [{ key: "convenio", description: "Convênio" }],
      birthdayReminderConfig: { enabled: true, discount: "15%", text: "Feliz aniversário Clínica Sorriso", metaTemplate: { name: "tpl", language: "pt_BR" } },
      noShowConfig: null,
      listenAudio: true,
      stopOnEmoji: true,
      speakReplies: true,
      voiceId: "recorded-voice-123",
      voiceSource: "recorded",
      voiceStyle: "neutra",
      voicePrompt: "Fale em nome da Clínica Sorriso",
      speechBlocklist: "",
      tenant: { name: "Clínica Sorriso" },
      actions: [
        { key: "handoff_human", enabled: true, config: { notifyGroup: true, groupId: "999@g.us", groupName: "Interno" } },
        { key: "schedule_meeting", enabled: true, config: { location: "Av Paulista, 1000", blockedDates: ["2026-12-25"] } },
      ],
      knowledgeDocs: [
        { id: "doc-reusable", title: "Roteiro Geral", content: "Conteúdo genérico.", reusable: true, sourceKind: "manual", fileUrl: null },
        { id: "doc-private", title: "Tabela Privada", content: "Preços confidenciais.", reusable: false, sourceKind: "manual", fileUrl: null },
        { id: "doc-gap", title: "Pergunta respondida: convênio X", content: "Resposta real.", reusable: true, sourceKind: "knowledge_gap", fileUrl: null },
        { id: "doc-file", title: "PDF Contrato", content: "Texto contrato.", reusable: true, sourceKind: "manual", fileUrl: "https://files/privado.pdf" },
      ],
    });
    db.knowledgeGap.findMany.mockResolvedValue([{ documentId: "doc-gap" }]);
    db.agent.create.mockResolvedValue({ id: "ag-new", name: "Rhyan" });
    db.agent.deleteMany.mockResolvedValue({ count: 1 });
    db.agentCloneRecord.create.mockResolvedValue({ id: "rec-1" });
    ingestDocument.mockResolvedValue({ id: "new-doc-1", status: "ready" });
  });

  it("rejeita documentos privados/gap/arquivo mesmo se enviados pelo cliente e sanitiza empresa de origem", async () => {
    const result = await cloneAgentWithSelection({
      sourceAgentId: "ag-src",
      destinationTenantId: "t-dest",
      selection: {
        items: [
          "identity.name",
          "prompts.systemPrompt",
          "prompts.objective",
          "voice.speakReplies",
          "voice.prompt",
          "tools.handoff_human",
          "tools.schedule_meeting",
          "knowledge.reusableDocs",
          "automations.birthday",
        ],
        // Tentativa maliciosa de clonar documentos privados, de gap e arquivos enviados
        documentIds: ["doc-reusable", "doc-private", "doc-gap", "doc-file"],
        variableKeys: [],
        sanitizeBusinessReferences: false, // cross-tenant força sanitização mesmo com false
      },
      actor: { id: "u-admin", email: "admin@fechai.com" },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Apenas doc-reusable foi ingerido no destino
    expect(ingestDocument).toHaveBeenCalledTimes(1);
    expect(ingestDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t-dest",
        agentId: "ag-new",
        title: "Roteiro Geral",
        sourceKind: "clone",
        reusable: true,
      }),
    );

    const createdData = db.agent.create.mock.calls[0][0].data;
    expect(createdData.enabled).toBe(false);
    expect(createdData.isPrimary).toBe(false);
    expect(createdData.clonedFromAgentId).toBe("ag-src");
    expect(createdData.speakReplies).toBe(false); // voz gravada bloqueada
    expect(createdData.voiceId).toBeNull();
    expect(createdData.systemPrompt).not.toContain("Clínica Sorriso");
    expect(createdData.systemPrompt).toContain("Empresa Destino");
    expect(createdData.voicePrompt).not.toContain("Clínica Sorriso");

    const handoff = createdData.actions.create.find((a: { key: string }) => a.key === "handoff_human");
    expect(handoff.config.groupId).toBeNull();
    expect(handoff.config.notifyGroup).toBe(false);

    const schedule = createdData.actions.create.find((a: { key: string }) => a.key === "schedule_meeting");
    expect(schedule.config.location).toBe("");
    expect(schedule.config.blockedDates).toEqual([]);

    expect(createdData.birthdayReminderConfig.enabled).toBe(false);
    expect(createdData.birthdayReminderConfig.metaTemplate).toBeNull();

    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining("3 documentos não foram copiados")]),
    );
    expect(db.agentCloneRecord.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "t-dest",
          sourceAgentId: "ag-src",
          targetAgentId: "ag-new",
        }),
      }),
    );
  });

  it("executa rollback do agente recém-criado se a ingestão do conhecimento falhar", async () => {
    ingestDocument.mockRejectedValueOnce(new Error("falha RAG"));

    const result = await cloneAgentWithSelection({
      sourceAgentId: "ag-src",
      destinationTenantId: "t-dest",
      selection: {
        items: ["knowledge.reusableDocs"],
        documentIds: ["doc-reusable"],
        variableKeys: [],
        sanitizeBusinessReferences: true,
      },
      actor: { id: "u-admin", email: "admin@fechai.com" },
    });

    expect(result.ok).toBe(false);
    expect(db.agent.deleteMany).toHaveBeenCalledWith({
      where: { id: "ag-new", tenantId: "t-dest" },
    });
  });

  it("impede promover documento derivado de KnowledgeGap ou arquivo privado para reutilizável", async () => {
    db.knowledgeDocument.findFirst.mockResolvedValueOnce({
      id: "doc-gap",
      tenantId: "t-src",
      title: "Resposta real",
      sourceKind: "manual",
      fileUrl: null,
      reusable: false,
    });
    db.knowledgeGap.findFirst.mockResolvedValueOnce({ id: "gap-1" });

    const blocked = await setDocumentReusability({
      agentId: "ag-src",
      documentId: "doc-gap",
      reusable: true,
    });
    expect(blocked.ok).toBe(false);
    expect(db.knowledgeDocument.updateMany).not.toHaveBeenCalled();

    db.knowledgeDocument.findFirst.mockResolvedValueOnce({
      id: "doc-clean",
      tenantId: "t-src",
      title: "Guia Padrão",
      sourceKind: "manual",
      fileUrl: null,
      reusable: false,
    });
    db.knowledgeGap.findFirst.mockResolvedValueOnce(null);

    const allowed = await setDocumentReusability({
      agentId: "ag-src",
      documentId: "doc-clean",
      reusable: true,
    });
    expect(allowed).toMatchObject({ ok: true, reusable: true });
    expect(db.knowledgeDocument.updateMany).toHaveBeenCalledWith({
      where: { id: "doc-clean", tenantId: "t-src", agentId: "ag-src" },
      data: { reusable: true },
    });
  });
});
