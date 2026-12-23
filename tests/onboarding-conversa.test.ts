import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Onboarding conversacional (docs/SDD/onboarding-conversacional.md, Fase 1):
 * o que a IA pede é validado antes de gravar, e uma clínica completa os
 * obrigatórios só pelo chat.
 */
const db = vi.hoisted(() => {
  const state = { profile: null as Record<string, unknown> | null, messages: [] as Record<string, unknown>[], changes: [] as unknown[] };
  const blank = () => ({
    agentName: null, tone: null, canQuotePrice: null, goal: null, address: null, businessHours: null, services: null,
    handoffRules: null, nicheFields: null, unconfirmed: [] as string[], manual: [] as string[], version: 0,
  });
  const prisma = {
    agentProfile: {
      findUnique: async () => state.profile,
      upsert: async () => (state.profile ??= blank()),
      update: async ({ data }: { data: Record<string, unknown> }) => (state.profile = { ...state.profile, ...data, version: (state.profile!.version as number) + 1 }),
    },
    agentProfileChange: { create: async ({ data }: { data: unknown }) => state.changes.push(data) },
    onboardingSession: { findFirst: async () => ({ userId: "u1" }), updateMany: async () => ({ count: 1 }) },
    onboardingMessage: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const message = { id: `m${state.messages.length}`, options: null, ...data };
        state.messages.push(message);
        return message;
      },
      findMany: async () => [...state.messages].reverse(),
    },
    knowledgeItem: { create: vi.fn(async () => ({})) },
    tenant: { findUnique: async () => ({ name: "Clínica Aurora", businessSegment: "odontologia" }) },
    user: { findFirst: async () => ({ name: "Ana" }) },
    $transaction: async (operations: Promise<unknown>[]) => Promise.all(operations),
  };
  return { state, prisma };
});
const llm = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/modules/onboarding-chat/llm", () => ({ completeOnboarding: llm }));

import { agentPlan } from "@/modules/agent-profile/agent-plan";
import { fillFromClinic } from "@/modules/onboarding-chat/clinicorp-import";
import { discoveryFields, discoveryProgress, fieldByKey, fieldsFor, formatHours, missingDiscoveryFields, missingFields, parseFieldValue, progressOf } from "@/modules/agent-profile/fields";
import { getProfile, setProfileField } from "@/modules/agent-profile/service";
import { onboardingTools, runOnboardingTool } from "@/modules/onboarding-chat/tools";
import { runOnboardingTurn, type TurnEvent } from "@/modules/onboarding-chat/turn";

const call = (name: string, args: Record<string, unknown>) => ({ id: `c-${name}`, name, arguments: args });
const calls = (...toolCalls: ReturnType<typeof call>[]) => ({ content: "", toolCalls });
const says = (content: string) => ({ content, toolCalls: [] });
const field = (key: string) => fieldByKey(key, "odontologia")!;

async function turn(text: string) {
  const events: TurnEvent[] = [];
  await runOnboardingTurn({ tenantId: "t1", sessionId: "s1", text }, (event) => events.push(event));
  return events;
}

beforeEach(() => {
  db.state.profile = null;
  db.state.messages = [];
  db.state.changes = [];
  llm.mockReset();
});

describe("validação dos campos", () => {
  it("aceita o rótulo da opção e recusa o que não está na lista", () => {
    expect(parseFieldValue(field("tone"), "Próximo e educado")).toEqual({ ok: true, value: "proximo" });
    expect(parseFieldValue(field("tone"), "bravo").ok).toBe(false);
  });

  it("dinheiro só em centavos inteiros", () => {
    expect(parseFieldValue(field("evaluationPriceCents"), 15000)).toEqual({ ok: true, value: 15000 });
    expect(parseFieldValue(field("evaluationPriceCents"), 150.5).ok).toBe(false);
    expect(parseFieldValue(field("evaluationPriceCents"), "150").ok).toBe(false);
  });

  it("horário precisa de formato e ordem certos, e agrupa dias iguais", () => {
    expect(parseFieldValue(field("businessHours"), { seg: { open: "18:00", close: "08:00" } }).ok).toBe(false);
    expect(parseFieldValue(field("businessHours"), { seg: { open: "8h", close: "18h" } }).ok).toBe(false);
    const day = { open: "08:00", close: "18:00" };
    expect(formatHours({ seg: day, ter: day, qua: day, sab: { open: "08:00", close: "12:00" } })).toBe("Seg a Qua 08:00–18:00 · Sáb 08:00–12:00");
  });

  it("convênios e valor da avaliação só são obrigatórios quando fazem sentido", () => {
    const keys = (values: object) => missingFields(values, [], "odontologia").map((f) => f.key);
    expect(keys({ attendance: "particular", evaluation: "gratuita" })).not.toContain("insurances");
    expect(keys({ attendance: "misto", evaluation: "paga" })).toEqual(expect.arrayContaining(["insurances", "evaluationPriceCents"]));
  });

  it("campo a confirmar não conta como pronto", () => {
    expect(progressOf({ tone: "formal" }, [], "odontologia")).toBeGreaterThan(0);
    expect(progressOf({ tone: "formal" }, ["tone"], "odontologia")).toBe(0);
  });
});

describe("quantos agentes", () => {
  it("várias tarefas continuam sendo um agente só", () => {
    const plan = agentPlan({ tasks: ["agendar", "confirmar_consulta", "recuperar_orcamento"], separations: ["nenhuma"] }, 1);
    expect(plan).toMatchObject({ overLimit: 0, agents: [{ name: "Agente principal" }] });
  });

  it("cada atendimento separado pede um agente, e avisa quando passa do plano", () => {
    const plan = agentPlan({ tasks: ["agendar"], separations: ["unidade", "campanha"] }, 1);
    expect(plan?.agents).toHaveLength(3);
    expect(plan?.overLimit).toBe(2);
  });

  it("não recomenda nada antes de saber as duas coisas", () => {
    expect(agentPlan({ tasks: ["agendar"] }, 1)).toBeNull();
  });

  it("a IA não grava 'um atendimento só' sem ter perguntado", async () => {
    const none = call("definir_campo", { campo: "separations", valor: ["nenhuma"], confirmed: true });
    expect((await runOnboardingTool("t1", none, "odontologia")).result.ok).toBe(false);
    expect((await runOnboardingTool("t1", none, "odontologia", new Set(["separations"]))).result.ok).toBe(true);
  });

  it("pergunta de campo usa os botões do sistema, não os da IA", async () => {
    const offer = await runOnboardingTool("t1", call("oferecer_opcoes", { pergunta: "O que mais?", campo: "tasks", opcoes: ["Orientar pós-operatório", "Estacionamento"] }), "odontologia");
    expect(offer.offer?.options).toMatchObject({ field: "tasks", multiple: true });
    expect(offer.offer?.options.items).toContain("Agendar consultas");
    expect(offer.offer?.options.items).not.toContain("Orientar pós-operatório");
  });

  it("'nenhuma' não convive com outra separação, e não aceita valor inventado", () => {
    expect(parseFieldValue(field("separations"), ["nenhuma", "unidade"])).toEqual({ ok: true, value: ["unidade"] });
    expect(parseFieldValue(field("separations"), ["filial"]).ok).toBe(false);
  });
});

describe("a ficha", () => {
  it("resposta fora das opções é gravada com as palavras do cliente, se a IA disser que é", async () => {
    const args = { campo: "attendance", valor: "Só convênio da empresa X", confirmed: true };
    const refused = await runOnboardingTool("t1", call("definir_campo", args), "odontologia");
    expect(refused.result).toMatchObject({ ok: false, erro: expect.stringContaining("fora_das_opcoes") });
    expect((await runOnboardingTool("t1", call("definir_campo", { ...args, fora_das_opcoes: true }), "odontologia")).result.ok).toBe(true);
    expect((await getProfile("t1")).values.attendance).toBe("Só convênio da empresa X");
    expect((await runOnboardingTool("t1", call("definir_campo", { ...args, valor: "Outro", fora_das_opcoes: true }), "odontologia")).result.ok).toBe(false);
  });

  it("atendimento separado escrito pelo cliente conta como mais um agente", () => {
    expect(agentPlan({ tasks: ["agendar"], separations: ["ortodontia infantil"] }, 1)).toMatchObject({ overLimit: 1 });
  });

  it("campo sensível só é gravado com confirmação", async () => {
    const refused = await setProfileField("t1", { field: "canQuotePrice", value: "sim", origin: "chat", confirmed: false });
    expect(refused.ok).toBe(false);
    expect((await getProfile("t1")).values.canQuotePrice).toBeUndefined();

    await setProfileField("t1", { field: "canQuotePrice", value: "sim", origin: "chat", confirmed: true });
    expect((await getProfile("t1")).values.canQuotePrice).toBe("sim");
  });

  it("o onboarding só grava campos de descoberta; a configuração do agente fica para depois", async () => {
    for (const campo of ["address", "agentName", "canQuotePrice", "handoffRules", "urgency"]) {
      const refused = await runOnboardingTool("t1", call("definir_campo", { campo, valor: "x", confirmed: true }), "odontologia");
      expect(refused.result).toMatchObject({ ok: false, erro: expect.stringContaining("configuração do agente") });
    }
    expect((await getProfile("t1")).values.address).toBeUndefined();
    for (const name of ["salvar_servicos", "definir_horario", "definir_regra_humano", "adicionar_conhecimento"]) {
      expect(onboardingTools("odontologia").some((tool) => tool.name === name)).toBe(false);
      expect((await runOnboardingTool("t1", call(name, {}), "odontologia")).result.ok).toBe(false);
    }
    const enumOf = (niche: "odontologia" | "imobiliaria" | "outro") =>
      (onboardingTools(niche).find((tool) => tool.name === "definir_campo")!.parameters as { properties: { campo: { enum: string[] } } }).properties.campo.enum;
    expect(enumOf("odontologia")).toEqual(["attendance", "treatments", "tasks", "separations"]);
    expect(enumOf("imobiliaria")).toEqual(["operation", "propertyTypes", "tasks", "separations"]);
    expect(enumOf("outro")).toEqual(["businessType", "tasks", "separations"]);
  });

  it("descoberta: só ela conta no progresso e nos obrigatórios, e o resto da ficha continua definido", async () => {
    for (const niche of ["odontologia", "imobiliaria", "outro"] as const) {
      expect(discoveryFields(niche).every((f) => f.phase === "discovery")).toBe(true);
      expect(fieldsFor(niche).filter((f) => f.phase === "discovery")).toEqual([...discoveryFields(niche)]);
      expect(fieldsFor(niche).length).toBeGreaterThan(discoveryFields(niche).length);
    }
    const values = { tasks: ["agendar"], separations: ["nenhuma"], attendance: "particular", treatments: ["implante"] };
    expect(missingDiscoveryFields(values, [], "odontologia")).toEqual([]);
    expect(discoveryProgress(values, [], "odontologia")).toBe(100);
    expect(discoveryProgress({ ...values, treatments: undefined }, [], "odontologia")).toBe(75);
    expect(discoveryProgress(values, ["tasks"], "odontologia")).toBe(75);
    expect(missingFields(values, [], "odontologia").length).toBeGreaterThan(0);
    expect(progressOf(values, [], "odontologia")).toBeLessThan(100);
  });

  it("o que o cliente editou à mão a IA não sobrescreve sem perguntar", async () => {
    await setProfileField("t1", { field: "attendance", value: "particular", origin: "form", confirmed: true });
    await setProfileField("t1", { field: "address", value: "Rua A", origin: "form", confirmed: true });
    const refused = await runOnboardingTool("t1", call("definir_campo", { campo: "attendance", valor: "misto", confirmed: false }), "odontologia");
    expect(refused.result).toMatchObject({ ok: false });
    expect((await getProfile("t1")).values.attendance).toBe("particular");
  });

  it("deixa a trilha de cada gravação com a origem", async () => {
    await setProfileField("t1", { field: "address", value: "Rua A, 10", origin: "form", confirmed: true });
    expect(db.state.changes).toMatchObject([{ field: "address", origin: "form", confirmed: true, after: "Rua A, 10" }]);
  });

  it("só apaga pela ficha, nunca pela IA", async () => {
    await setProfileField("t1", { field: "address", value: "Rua A, 10", origin: "chat", confirmed: true });
    expect((await setProfileField("t1", { field: "address", value: null, origin: "chat", confirmed: true })).ok).toBe(false);
    expect((await setProfileField("t1", { field: "address", value: null, origin: "form", confirmed: true })).ok).toBe(true);
  });

  it("função desconhecida ou argumento errado não grava nada", async () => {
    expect((await runOnboardingTool("t1", call("apagar_tudo", {}), "odontologia")).result.ok).toBe(false);
    expect((await runOnboardingTool("t1", call("definir_campo", { campo: "version", valor: 9, confirmed: true }), "odontologia")).result.ok).toBe(false);
    expect((await runOnboardingTool("t1", call("definir_horario", { dias: ["feriado"], abre: "08:00", fecha: "12:00" }), "odontologia")).result.ok).toBe(false);
  });
});

describe("a descoberta da necessidade", () => {
  const ask = (field: string, items: string[]) =>
    db.state.messages.push({ id: `q-${field}`, role: "assistant", content: "?", options: { field, multiple: true, items } });

  it("clique nos botões grava e recomenda sem chamar a IA", async () => {
    ask("tasks", []);
    let events = await turn("Agendar consultas, Confirmar consultas e reduzir faltas");
    expect(events.at(-1)).toMatchObject({ message: { options: { field: "separations" } } });

    events = await turn("Não, é um atendimento só");
    const last = events.at(-1) as Extract<TurnEvent, { type: "message" }>;
    expect(last.message.content).toContain("1 agente resolve");
    expect(last.message.content).toContain("Clinicorp, conecte aqui");
    expect(last.message.options).toMatchObject({ connect: "clinicorp" });

    events = await turn("Agora não");
    expect((events.at(-1) as Extract<TurnEvent, { type: "message" }>).message.content).toContain("atendem particular");
    expect(llm).not.toHaveBeenCalled();
  });

  it("entende o rótulo que tem vírgula", async () => {
    await setProfileField("t1", { field: "tasks", value: ["agendar"], origin: "chat", confirmed: true });
    ask("separations", []);
    await turn("Outro público, que não são pacientes");
    expect((await getProfile("t1")).values.separations).toEqual(["outro_publico"]);
  });

  it("'Resolver essa dor' vira a tarefa da dor do cadastro", async () => {
    vi.spyOn(db.prisma.tenant, "findUnique").mockResolvedValue({ name: "Clínica Aurora", signupAnswers: { pains: ["faltas"] } } as never);
    await turn("Resolver essa dor");
    expect((await getProfile("t1")).values.tasks).toEqual(["confirmar_consulta"]);
    vi.restoreAllMocks();
  });

  it("agente que não é para pacientes não vira roteiro de clínica", async () => {
    llm.mockResolvedValueOnce(calls(call("uso_fora_do_roteiro", { descricao: "vender curso online para dentistas" })));
    const events = await turn("quero vender meu curso");
    expect(events.at(-1)).toMatchObject({ message: { options: null, content: expect.stringContaining("não é atendimento de pacientes") } });
    expect(llm).toHaveBeenCalledTimes(1);
    expect((await runOnboardingTool("t1", call("definir_campo", { campo: "tasks", valor: ["outro"], confirmed: true }), "odontologia")).result.ok).toBe(false);
  });

  it("texto livre passa pela IA, e a pergunta seguinte é a do sistema", async () => {
    llm.mockResolvedValueOnce(calls(call("definir_campo", { campo: "tasks", valor: ["agendar"], confirmed: true }))).mockResolvedValueOnce(says("Legal! Qual o endereço?"));
    const events = await turn("quero que marque consulta");
    expect(events.at(-1)).toMatchObject({ message: { options: { field: "separations" } } });
  });
});

describe("o que veio do cadastro", () => {
  const prefill = async () => {
    for (const [field, value] of [["tasks", ["agendar"]], ["separations", ["unidade"]]] as const) {
      await setProfileField("t1", { field, value, origin: "chat", confirmed: true });
    }
    await setProfileField("t1", { field: "treatments", value: ["implante"], origin: "cadastro", confirmed: false });
    for (const [field, value] of [
      ["address", "Rua A, 10"], ["businessHours", { seg: { open: "08:00", close: "18:00" } }], ["services", ["Limpeza"]],
    ] as const) await setProfileField("t1", { field, value, origin: "chat", confirmed: true });
  };
  const text = (events: TurnEvent[]) => (events.at(-1) as Extract<TurnEvent, { type: "message" }>).message;

  it("em vez de perguntar do zero, o sistema confere o que está marcado", async () => {
    await prefill();
    llm.mockResolvedValueOnce(calls(call("definir_campo", { campo: "attendance", valor: "particular", confirmed: true }))).mockResolvedValueOnce(says("Quais são os tratamentos principais?"));
    const message = text(await turn("só particular"));
    expect(message.content).toContain("No cadastro você marcou em “Tratamentos principais”: Implante");
    expect(message.options).toMatchObject({ confirm: true, items: ["É só isso", "Tem outros"] });
  });

  it("'É só isso' confirma e 'Tem outros' reabre com o atual marcado, sem IA", async () => {
    await prefill();
    await setProfileField("t1", { field: "attendance", value: "particular", origin: "chat", confirmed: true });
    const ask = () => db.state.messages.push({ id: "q", role: "assistant", content: "?", options: { field: "treatments", confirm: true, multiple: false, items: [] } });

    ask();
    expect(text(await turn("Tem outros")).options).toMatchObject({ multiple: true, selected: ["Implante"] });
    await turn("Implante, Ortodontia");
    let profile = await getProfile("t1");
    expect(profile.values.treatments).toEqual(["implante", "ortodontia"]);
    expect(profile.unconfirmed).not.toContain("treatments");

    await setProfileField("t1", { field: "treatments", value: ["implante"], origin: "cadastro", confirmed: false });
    ask();
    await turn("É só isso");
    profile = await getProfile("t1");
    expect(profile.unconfirmed).not.toContain("treatments");
    expect(llm).not.toHaveBeenCalled();
  });
});

describe("o turno da conversa", () => {
  it("emite a ficha a cada campo gravado, antes da resposta", async () => {
    llm
      .mockResolvedValueOnce(calls(
        call("definir_campo", { campo: "attendance", valor: "particular", confirmed: true }),
        call("definir_campo", { campo: "treatments", valor: ["implante"], confirmed: true }),
      ))
      .mockResolvedValueOnce(says("Anotado! Quais são as tarefas do agente?"));

    const events = await turn("só particular, implante");
    expect(events.map((e) => e.type)).toEqual(["profile.updated", "profile.updated", "message"]);
    expect(events.at(-1)).toMatchObject({ message: { content: "Anotado! Quais são as tarefas do agente?" } });
  });

  it("pergunta com botões encerra o turno e nunca duplica o 'Outro'", async () => {
    llm.mockResolvedValueOnce(calls(call("oferecer_opcoes", { pergunta: "Qual o tom?", opcoes: ["Formal", "Descontraído", "Outro"], multipla: false })));
    const events = await turn("oi");
    expect(events).toMatchObject([{ type: "message", message: { content: "Qual o tom?", options: { items: ["Formal", "Descontraído"] } } }]);
    expect(llm).toHaveBeenCalledTimes(1);
  });

  it("pergunta que voltaria igual vira aviso de que a resposta não encaixou", async () => {
    const ask = calls(call("oferecer_opcoes", { campo: "attendance", pergunta: "Vocês atendem particular ou convênio?" }));
    llm.mockResolvedValue(ask);
    await turn("oi");
    const events = await turn("depende do dia");
    expect(events.at(-1)).toMatchObject({
      message: { content: "Não consegui encaixar “depende do dia” na ficha. Qual destas chega mais perto?", options: { field: "attendance" } },
    });
  });

  const attendanceAsked = () =>
    db.state.messages.push({ id: "q", role: "assistant", content: "Vocês atendem particular ou convênio?", options: { field: "attendance", multiple: false, items: [] } });

  it("clique em qualquer botão de campo grava e segue, sem IA", async () => {
    attendanceAsked();
    const events = await turn("Só particular");
    expect((await getProfile("t1")).values.attendance).toBe("particular");
    expect(events.at(-1)).toMatchObject({ message: { content: expect.stringContaining("Anotado.") } });
    expect(llm).not.toHaveBeenCalled();
  });

  it("IA que devolve a mesma pergunta é obrigada a gravar a resposta", async () => {
    attendanceAsked();
    llm
      .mockResolvedValueOnce(calls(call("oferecer_opcoes", { campo: "attendance", pergunta: "Qual descreve melhor?" })))
      .mockResolvedValueOnce(calls(call("definir_campo", { campo: "attendance", valor: "particular", confirmed: true })))
      .mockResolvedValueOnce(says("Anotei. Quais os tratamentos?"));
    const events = await turn("só pacientes particulares");
    expect((await getProfile("t1")).values.attendance).toBe("particular");
    expect(events.map((e) => e.type)).toEqual(["profile.updated", "message"]);
  });

  it("depois de gravar texto digitado, a próxima pergunta vem com os botões do sistema", async () => {
    for (const [field, value] of [["tasks", ["agendar"]], ["separations", ["nenhuma"]]] as const) {
      await setProfileField("t1", { field, value, origin: "chat", confirmed: true });
    }
    llm
      .mockResolvedValueOnce(calls(call("definir_campo", { campo: "attendance", valor: "particular", confirmed: true })))
      .mockResolvedValueOnce(says("Anotei o atendimento. E quais tratamentos vocês fazem?"));
    expect((await turn("só particular")).at(-1)).toMatchObject({
      message: { content: "Anotei o atendimento.\n\nQuais são os tratamentos principais?", options: { field: "treatments" } },
    });
  });

  it("'não fala preço' é o Não da lista; exceção continua com as palavras do cliente", () => {
    const price = fieldByKey("canQuotePrice", "odontologia")!;
    expect(parseFieldValue(price, "Não passa valores", true)).toEqual({ ok: true, value: "nao" });
    expect(parseFieldValue(price, "não, só na avaliação mesmo", true)).toEqual({ ok: true, value: "nao" });
    expect(parseFieldValue(price, "Não, só o da limpeza", true)).toEqual({ ok: true, value: "Não, só o da limpeza" });
  });

  it("botões escritos em texto viram botões de verdade", async () => {
    llm.mockResolvedValueOnce(says("Anotei.\n\nQuais são os tratamentos principais?\n(Botões mostrados: Implante | Ortodontia | Estética/lentes | Clínico geral | Harmonização)"));
    const events = await turn("só particular");
    expect(events.at(-1)).toMatchObject({
      message: { content: "Anotei.\n\nQuais são os tratamentos principais?", options: { field: "treatments", multiple: true } },
    });
  });

  it("três recusas seguidas do mesmo campo abrem o editor no chat", async () => {
    const wrong = calls(call("definir_campo", { campo: "attendance", valor: "bravo", confirmed: true }));
    llm.mockResolvedValueOnce(wrong).mockResolvedValueOnce(wrong).mockResolvedValueOnce(wrong).mockResolvedValueOnce(says("Preencha ali."));
    expect(await turn("bravo")).toContainEqual({ type: "form_field", field: "attendance" });
  });

  it("IA fora do ar vira aviso, e o que já foi gravado fica", async () => {
    llm.mockResolvedValueOnce(calls(call("definir_campo", { campo: "attendance", valor: "particular", confirmed: true }))).mockRejectedValueOnce(new Error("fora"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const events = await turn("só particular");
    expect(events.at(-1)?.type).toBe("error");
    expect((await getProfile("t1")).values.attendance).toBe("particular");
  });

  it("uma clínica completa a descoberta só pelo chat, sem a configuração do agente", async () => {
    const set = (campo: string, valor: unknown) => call("definir_campo", { campo, valor, confirmed: true });
    llm
      .mockResolvedValueOnce(calls(
        set("tasks", ["agendar", "confirmar_consulta"]), set("separations", ["nenhuma"]),
        set("attendance", "particular"), set("treatments", ["implante"]),
      ))
      .mockResolvedValueOnce(says("Já conheço o seu negócio!"));
    db.state.messages.push({ id: "q", role: "assistant", content: "Algo separado?", options: { multiple: false, items: [], field: "separations" } });

    await turn("tudo de uma vez");
    const profile = await getProfile("t1");
    expect(missingDiscoveryFields(profile.values, profile.unconfirmed, "odontologia")).toEqual([]);
    expect(profile.progress).toBe(100);
    expect(discoveryFields("odontologia").filter((f) => f.required).every((f) => profile.values[f.key] !== undefined)).toBe(true);
    expect(profile.values.address).toBeUndefined();
  });
});

describe("importação do Clinicorp", () => {
  it("preenche só o que está vazio e marca como a confirmar", async () => {
    await setProfileField("t1", { field: "address", value: "Rua digitada, 1", origin: "chat", confirmed: true });
    const filled = await fillFromClinic("t1", {
      address: "Rua do Clinicorp, 2",
      dentists: ["Dra. Ana"],
      specialties: ["Implantodontia"],
      hours: {},
    });
    expect(filled).toEqual(["services", "treatments", "dentists"]);
    const profile = await getProfile("t1");
    expect(profile.values.address).toBe("Rua digitada, 1");
    expect(profile.unconfirmed).toEqual(filled);
    expect(profile.imported).toEqual(filled);
  });
});
