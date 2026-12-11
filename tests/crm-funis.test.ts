import { describe, expect, it } from "vitest";
import { crmBoardHref } from "@/modules/crm/board-filters";
import { parseBRLToCents } from "@/modules/opportunities/labels";
import { followColumn, keepsFinerColumn, leadKindFor } from "@/modules/opportunities/migration-map";

describe("quadro com funis", () => {
  it("o atendimento e a agenda só avançam a primeira avaliação", () => {
    expect(followColumn("new_interest", "ai")).toBe("with_ai");
    expect(followColumn("with_ai", "waiting_human")).toBe("waiting_team");
    expect(followColumn("waiting_team", "human")).toBe("with_team");
    expect(followColumn("with_team", "ai")).toBe("with_ai");
    expect(followColumn("quote_sent", "human")).toBeNull();
    expect(followColumn("no_show", "scheduled")).toBe("scheduled");
    expect(followColumn("starting_treatment", "scheduled")).toBeNull();
    expect(followColumn("scheduled", "no_show")).toBe("no_show");
    expect(followColumn("with_ai", "no_show")).toBeNull();
    expect(followColumn("scheduled", "booking_canceled")).toBe("with_ai");
    expect(followColumn("quote_sent", "attended")).toBeNull();
    expect(followColumn("attended", "lost")).toBeNull();
    expect(followColumn("with_team", "lost")).toBe("resume_later");
    expect(followColumn(null, "ai")).toBeNull();
  });

  it("leva a coluna para a etapa que os relatórios leem", () => {
    expect(leadKindFor("waiting_team")).toBe("waiting_human");
    expect(leadKindFor("with_ai")).toBe("ai");
    expect(leadKindFor("with_team")).toBe("human");
    expect(leadKindFor("quote_sent")).toBe("attended");
    expect(leadKindFor("starting_treatment")).toBe("won");
    expect(leadKindFor("resume_later")).toBe("lost");
    expect(leadKindFor("in_treatment")).toBeNull();
    expect(leadKindFor(null)).toBeNull();
  });

  it("realinhar não desfaz coluna que o CRM anterior não distingue", () => {
    expect(keepsFinerColumn("quote_sent", "attended")).toBe(true);
    expect(keepsFinerColumn("no_show", "scheduled")).toBe(true);
    expect(keepsFinerColumn("quote_sent", "starting_treatment")).toBe(false);
  });

  it("lê valores em reais", () => {
    expect(parseBRLToCents("1.500,50")).toBe(150_050);
    expect(parseBRLToCents("R$ 1.500")).toBe(150_000);
    expect(parseBRLToCents("1500.5")).toBe(150_050);
    expect(parseBRLToCents("0")).toBe(0);
    expect(parseBRLToCents("-5")).toBeNull();
    expect(parseBRLToCents("mil")).toBeNull();
    expect(parseBRLToCents("99.999.999,00")).toBeNull();
  });

  it("os links do quadro guardam o funil e o filtro de atendimento", () => {
    expect(crmBoardHref({ funil: "treatment", atendimento: "aguardando", outro: "x" }, { lead: "abc" }))
      .toBe("/crm?funil=treatment&atendimento=aguardando&lead=abc");
  });
});

describe("colunas de atendimento", () => {
  it("a coluna acompanha quem atende a conversa", async () => {
    const { attendanceColumn } = await import("@/modules/opportunities/attendance");
    expect(attendanceColumn(null)).toBeNull();
    expect(attendanceColumn({ needsHuman: false, agentPaused: false, assignedUserId: null })).toBe("with_ai");
    expect(attendanceColumn({ needsHuman: true, agentPaused: true, assignedUserId: null })).toBe("waiting_team");
    expect(attendanceColumn({ needsHuman: false, agentPaused: true, assignedUserId: null })).toBe("with_team");
    expect(attendanceColumn({ needsHuman: true, agentPaused: true, assignedUserId: "u1" })).toBe("with_team");
  });
});
