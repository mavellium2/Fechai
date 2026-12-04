import { describe, expect, it } from "vitest";
import { CRM_UNDO_LIMIT, EMPTY_CRM_HISTORY, crmReplayRoute, recordCrmMove, settleCrmReplay, type CrmMoveHistory } from "@/modules/crm/move-history";
import { crmKeyLabel, matchCrmShortcut } from "@/modules/crm/shortcuts";

describe("atalhos do teclado no CRM", () => {
  it("separa desfazer de refazer no Windows e no Mac", () => {
    expect(matchCrmShortcut({ key: "z", ctrlKey: true })).toBe("undo");
    expect(matchCrmShortcut({ key: "z", metaKey: true })).toBe("undo");
    expect(matchCrmShortcut({ key: "Z", ctrlKey: true, shiftKey: true })).toBe("redo");
    expect(matchCrmShortcut({ key: "y", ctrlKey: true })).toBe("redo");
    expect(matchCrmShortcut({ key: "y", metaKey: true })).toBeNull();
  });

  it("não toma atalhos do navegador", () => {
    for (const key of ["f", "n", "m"]) {
      expect(matchCrmShortcut({ key, ctrlKey: true })).toBeNull();
      expect(matchCrmShortcut({ key, altKey: true })).toBeNull();
    }
    expect(matchCrmShortcut({ key: "ArrowLeft", altKey: true })).toBeNull();
    expect(matchCrmShortcut({ key: "Delete", shiftKey: true })).toBeNull();
    expect(matchCrmShortcut({ key: "Enter" })).toBeNull();
  });

  it("reconhece teclas soltas, inclusive com AltGr", () => {
    expect(matchCrmShortcut({ key: "N" })).toBe("create");
    expect(matchCrmShortcut({ key: "?", shiftKey: true })).toBe("help");
    expect(matchCrmShortcut({ key: "/", ctrlKey: true, altKey: true, altGraph: true })).toBe("search");
    expect(matchCrmShortcut({ key: "ArrowDown" })).toBe("down");
  });

  it("escreve a tecla do sistema", () => {
    expect(crmKeyLabel("Mod+Shift+Z", false)).toBe("Ctrl+Shift+Z");
    expect(crmKeyLabel("Mod+Shift+Z", true)).toBe("⌘⇧Z");
  });
});

describe("desfazer e refazer movimentações", () => {
  const empty: CrmMoveHistory<string> = EMPTY_CRM_HISTORY;
  const step = { card: "lead-1", from: "novo", to: "agendado" };

  it("vai e volta entre as pilhas", () => {
    const moved = recordCrmMove(empty, step);
    expect(crmReplayRoute(step, "undo")).toEqual({ from: "agendado", to: "novo" });
    expect(crmReplayRoute(step, "redo")).toEqual({ from: "novo", to: "agendado" });
    const undone = settleCrmReplay(moved, step, "undo", true);
    expect(undone).toEqual({ done: [], undone: [step], reverted: true });
    expect(settleCrmReplay(undone, step, "redo", true)).toEqual({ done: [step], undone: [], reverted: false });
  });

  it("descarta o passo que o servidor não moveu", () => {
    expect(settleCrmReplay(recordCrmMove(empty, step), step, "undo", false)).toEqual(empty);
  });

  it("movimento novo apaga o refazer e a lista tem teto", () => {
    expect(recordCrmMove({ done: [], undone: [step], reverted: true }, step)).toMatchObject({ undone: [], reverted: false });
    let history = empty;
    for (let i = 0; i <= CRM_UNDO_LIMIT; i++) history = recordCrmMove(history, { ...step, card: `lead-${i}` });
    expect(history.done).toHaveLength(CRM_UNDO_LIMIT);
    expect(history.done[0].card).toBe("lead-1");
  });
});
