import { expect, it, vi } from "vitest";
import { changeRecess, previewNotice } from "@/modules/agent-engine/recesses";
import { sendAgentReply } from "@/modules/whatsapp/send-agent-reply";
import type { WhatsAppProvider } from "@/modules/whatsapp/provider";

vi.mock("@/modules/voice/reply", () => ({ speakReply: async () => ({ spoken: false }) }));
vi.mock("@/modules/voice/storage", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const template = { id: "1", name: "ferias", language: "pt_BR", header: "Aviso", footer: "",
  body: "Voltamos em {{1}}.", parameterCount: 1, values: ["janeiro"] };
const message = previewNotice(template);
const fields = { name: "", mode: "pause" as const, start: "2026-12-20", end: "2026-12-31", instructions: "", message, template };

it("valida a prévia e os valores do modelo", () => {
  expect(message).toBe("Aviso\n\nVoltamos em janeiro.");
  const save = (data: typeof fields) => changeRecess([], null, { action: "save", fields: data }, fields.start);
  expect(save(fields)).toHaveProperty("items");
  expect(save({ ...fields, message: "Outro" })).toHaveProperty("error");
  expect(save({ ...fields, template: { ...template, values: [] } })).toHaveProperty("error");
});

it.each(["meta", "evolution", "alterado"])("entrega pelo número da conversa (%s)", async channel => {
  const sendMessage = vi.fn();
  const sendBroadcastTemplate = vi.fn();
  const provider = { name: channel === "evolution" ? channel : "meta", sendMessage, sendBroadcastTemplate,
    listBroadcastTemplates: async () => channel === "alterado" ? [{ ...template, body: "Outro" }] : [template] };
  await sendAgentReply({ tenantId: "t", conversationId: "c", phone: "123", externalId: "numero",
    provider: provider as unknown as WhatsAppProvider, reply: message + "\n\nResposta", recessTemplate: template,
    agent: null, incomingWasAudio: false });
  expect(sendBroadcastTemplate).toHaveBeenCalledTimes(channel === "meta" ? 1 : 0);
  if (channel === "meta") expect(sendBroadcastTemplate).toHaveBeenCalledWith("123", template, ["janeiro"]);
  expect(sendMessage).toHaveBeenCalledTimes(channel === "evolution" ? 2 : 1);
  if (channel === "evolution") expect(sendMessage).toHaveBeenNthCalledWith(1, "numero", "123", message);
  expect(sendMessage).toHaveBeenLastCalledWith("numero", "123", "Resposta");
});
