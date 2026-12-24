import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { contextEventMessageId, PURPOSE_KINDS } from "@/modules/report-events/message-purpose";

describe("holiday_greeting nos relatórios", () => {
  it("não é finalidade de mensagem", () => {
    expect((PURPOSE_KINDS as readonly string[]).includes("holiday_greeting")).toBe(false);
  });
  it("não devolve id de mensagem, nem com chave no formato de contexto", () => {
    expect(contextEventMessageId("holiday_greeting", "holiday:t1:ano-novo:2027:l1")).toBeUndefined();
    expect(contextEventMessageId("holiday_greeting", "contact-context:t1:c1:holiday_greeting:m1")).toBeUndefined();
  });
});
