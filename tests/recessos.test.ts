import { describe, expect, it } from "vitest";
import { activeRecessSummary, changeRecess, closedForRecess, recessPolicy, recessStatus, type Recess } from "@/modules/agent-engine/recesses";
import { dayKeyInZone } from "@/modules/scheduling/time";

const period: Recess = {
  id: crypto.randomUUID(), name: "Férias", start: "2026-12-31", end: "2027-01-02",
  mode: "pause", message: "Voltamos dia 3.", instructions: "Anote os pedidos.", canceled: false,
};
const today = "2026-12-16";

describe("recessos do agente", () => {
  it("destaca só o recesso vigente e mostra o retorno após períodos consecutivos", () => {
    const next = { ...period, start: "2027-01-03", end: "2027-01-05" };
    expect(activeRecessSummary([period], today)).toBeNull();
    expect(activeRecessSummary([period], next.start)).toBeNull();
    expect(activeRecessSummary([{ ...period, canceled: true }], period.start)).toBeNull();
    expect(activeRecessSummary([period], period.start)?.returnDate).toBe("03/01/2027");
    expect(activeRecessSummary([period, next], period.end)?.returnDate).toBe("06/01/2027");
  });
  it("aceita um único dia e mantém cada período no histórico", () => {
    const result = changeRecess([period], null, { action: "save", fields: { ...period, start: today, end: today } }, today);
    if ("error" in result) throw Error(result.error);
    expect(result.items).toHaveLength(2);
    const [single, next] = result.items;
    expect(single.id).not.toBe(period.id);
    expect(recessStatus(single, today)).toBe("Em andamento");
    expect(recessStatus(single, period.start)).toBe("Encerrado");
    expect(next).toEqual(period);
    expect(changeRecess(result.items, single.id, { action: "cancel" }, period.start)).toHaveProperty("error");
  });

  it("recusa datas inexistentes, invertidas, período já encerrado e sobreposição inclusive nas pontas", () => {
    for (const [start, end] of [
      ["2027-02-29", "2027-03-05"], ["2026-12-29", "2026-12-28"], ["2026-10-01", "2026-10-02"],
      [today, period.start], [period.end, "2027-01-07"], ["2027-01-01", "2027-01-01"],
    ]) {
      expect(changeRecess([period], null, { action: "save", fields: { ...period, start, end } }, today)).toHaveProperty("error");
    }
  });

  it("edita sem duplicar e preserva o cancelado sem bloquear outra criação", () => {
    const fields = { ...period, message: "Aviso corrigido" };
    expect(changeRecess([period], period.id, { action: "save", fields }, today)).toEqual({ items: [fields] });
    const result = changeRecess([period], period.id, { action: "cancel" }, today);
    if ("error" in result) throw Error(result.error);
    expect(recessStatus(result.items[0], today)).toBe("Cancelado");
    expect(recessPolicy(result.items, period.start).prompt).toBe("");
    expect(changeRecess(result.items, null, { action: "save", fields }, today)).toHaveProperty("items");
  });

  it("ativa na virada local e retoma automaticamente após o último dia", () => {
    const at = (iso: string) => recessPolicy([period], dayKeyInZone(new Date(iso), "America/Manaus"));
    expect(at("2026-12-31T03:59:59Z").current).toBeUndefined();
    expect(at("2026-12-31T04:00:00Z").paused).toBe(true);
    expect(at("2027-01-03T03:59:59Z").current).toEqual(period);
    expect(at("2027-01-03T04:00:00Z").prompt).toBe("");
  });

  it("separa o bloqueio antecipado das datas da pausa do atendimento", () => {
    const future = recessPolicy([period], today);
    expect(future.prompt).not.toContain(period.instructions);
    expect(closedForRecess(future, period.start)).toBe(true);
    expect(closedForRecess(future, "2027-01-03")).toBe(false);
    for (const mode of ["normal", "pause", "outside"] as const) {
      const active = recessPolicy([{ ...period, mode }], period.start);
      expect(active.prompt).toContain(period.instructions);
      expect(closedForRecess(active, period.end)).toBe(mode !== "normal");
      expect(closedForRecess(active, "2027-01-03")).toBe(mode === "pause");
    }
  });
});
