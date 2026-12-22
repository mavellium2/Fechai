import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrivacyExportForm } from "@/app/(dashboard)/contatos/[id]/PrivacyExportForm";
import { PrivacyImpactPanel } from "@/app/(dashboard)/contatos/[id]/PrivacyImpactPanel";

describe("confirmação da exportação na ficha de Contatos", () => {
  it("exige uma escolha manual do tipo de verificação antes do POST", () => {
    const html = renderToStaticMarkup(createElement(PrivacyExportForm, { contactId: "contato-teste" }));
    const options = html.match(/<input[^>]*>/g) ?? [];

    expect(html).toContain('method="post"');
    expect(html).toContain('action="/api/contatos/contato-teste/privacidade/exportar"');
    expect(options).toHaveLength(2);
    expect(options[0]).toContain('value="titular"');
    expect(options[1]).toContain('value="representante"');
    for (const option of options) {
      expect(option).toContain('name="identityVerification"');
      expect(option).toContain('required=""');
      expect(option).not.toContain("checked");
    }
    expect(html).toContain("antes da entrega");
    expect(html).toContain("canal seguro");
  });

  it("mostra um erro de exportação recuperável na seção", () => {
    const html = renderToStaticMarkup(createElement(PrivacyExportForm, { contactId: "contato-teste", error: "indisponivel" }));

    expect(html).toContain('role="alert"');
    expect(html).toContain("A exportação está indisponível.");
  });
});

describe("prévia de eliminação na ficha de Contatos", () => {
  const base = "/contatos/contato-teste";

  it("abre a prévia como consulta, sem formulário de eliminação", () => {
    const html = renderToStaticMarkup(createElement(PrivacyImpactPanel, { base }));

    expect(html).toContain('href="/contatos/contato-teste?secao=privacidade&amp;impacto=1#previa-de-eliminacao"');
    expect(html).toContain("Ver prévia");
    expect(html).not.toContain("<form");
  });

  it("mostra contagens e somente as integrações detectadas", () => {
    const html = renderToStaticMarkup(createElement(PrivacyImpactPanel, { base, impact: {
      counts: {
        conversations: 1, messages: 1234, voiceReferences: 2, appointments: 3, appointmentsWithUnconfirmedName: 1,
        appointmentReschedules: 0, notes: 0,
        opportunities: 0, links: 1, tasks: 0, tags: 0, stageTransitions: 1, insights: 0, adOrigins: 0,
        conversationAssignments: 1, handoffNotices: 1,
        knowledgeGapOccurrences: 0, reportEvents: 0, broadcastRecipients: 0, reminderDispatches: 1,
        campaignLinks: 0, satisfactionSurveys: 1, satisfactionResponses: 0, patients: 1, clinicorpRecords: 2,
      },
      external: { whatsapp: true, googleCalendar: false, icloud: false, clinicorp: true, bitrix: false },
    } }));

    expect(html).toContain("1.234");
    expect(html).toContain("Agendamentos vinculados");
    expect(html).toContain("Agendamentos com nome ausente ou divergente");
    expect(html).toContain("Registros de origem por anúncio");
    expect(html).toContain("Registros de transbordo");
    expect(html).toContain("<li>WhatsApp</li>");
    expect(html).toContain("<li>Clinicorp</li>");
    expect(html).not.toContain("Bitrix24");
    expect(html).not.toContain("<form");
  });

  it("sinaliza falha em vez de apresentar uma contagem vazia", () => {
    const html = renderToStaticMarkup(createElement(PrivacyImpactPanel, { base, impact: null }));

    expect(html).toContain('role="alert"');
    expect(html).toContain("Não foi possível consultar a prévia.");
    expect(html).not.toContain("<dl");
  });
});
