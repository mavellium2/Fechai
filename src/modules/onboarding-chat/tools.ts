/**
 * Funções que a IA de onboarding pode chamar. Ela nunca escreve no banco: pede,
 * e aqui cada pedido é validado antes de gravar.
 */
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { LlmToolCall, LlmToolSchema } from "@/modules/ai";
import { WEEKDAYS, audienceOf, fieldByKey, fieldsFor, placeOf, type BusinessHours, type FieldKey, type Niche, type ProfileView } from "@/modules/agent-profile/fields";
import { getProfile, setProfileField } from "@/modules/agent-profile/service";

export type ChatOptions = {
  multiple: boolean;
  items: string[];
  /** Campo da ficha que a pergunta preenche, quando os botões são os dele. */
  field?: FieldKey;
  /** Parte da conferência do que veio do cadastro: o clique grava sem IA. */
  confirm?: boolean;
  /** Botões que já chegam marcados. */
  selected?: string[];
  /** A tela mostra o formulário seguro de conexão no lugar dos botões. */
  connect?: "clinicorp";
};

export const SKIP_CONNECT = "Agora não";
export const CONNECT_OPTIONS: ChatOptions = { connect: "clinicorp", multiple: false, items: [SKIP_CONNECT] };
export const CONNECT_QUESTION =
  "Se você usa o Clinicorp, conecte aqui: eu puxo endereço, horários, serviços e dentistas, e você só confere. Suas credenciais ficam criptografadas e não passam pela conversa.";

export type ToolOutcome = {
  /** O que volta para a IA. */
  result: { ok: true; faltam?: string[] } | { ok: false; erro: string };
  /** Presente quando a ficha mudou. */
  profile?: ProfileView;
  field?: FieldKey;
  /** Campo cujo valor a IA mandou e foi recusado. */
  rejected?: FieldKey;
  /** O agente pedido não é para atender pacientes: o roteiro não se aplica. */
  outOfScript?: string;
  /** A pergunta com botões encerra o turno. */
  offer?: { question: string; options: ChatOptions };
};

const DAY_VALUES = WEEKDAYS.map((d) => d.value);
/** Campos com função própria ficam fora de `definir_campo`. */
const OWN_TOOL: FieldKey[] = ["businessHours", "services", "handoffRules"];

/** As funções valem para o roteiro da conta: a IA só vê os campos dele. */
export function onboardingTools(niche: Niche): LlmToolSchema[] {
  const fields = fieldsFor(niche);
  const who = audienceOf(niche);
  const tools: LlmToolSchema[] = [
    {
      name: "oferecer_opcoes",
      description: "Faz uma pergunta mostrando botões. Encerra a sua vez. Se a pergunta for sobre um campo da ficha, informe `campo` e os botões serão os do sistema. Não inclua 'Outro': a tela já oferece.",
      parameters: {
        type: "object",
        properties: {
          pergunta: { type: "string", description: "A mensagem completa que o cliente vai ler, terminando na pergunta." },
          campo: { type: "string", enum: fields.filter((f) => f.options).map((f) => f.key), description: "Obrigatório quando a pergunta preenche um destes campos." },
          opcoes: { type: "array", items: { type: "string" }, description: "Só para perguntas que não são de um campo." },
          multipla: { type: "boolean" },
        },
        required: ["pergunta"],
      },
    },
    {
      name: "uso_fora_do_roteiro",
      description: `Use quando o agente que a pessoa quer NÃO é para atender os ${who} ${placeOf(niche)} (ex.: falar com fornecedores, uso interno da equipe).`,
      parameters: {
        type: "object",
        properties: { descricao: { type: "string", description: "O que o agente faria, em poucas palavras, com as informações da pessoa." } },
        required: ["descricao"],
      },
    },
    {
      name: "oferecer_clinicorp",
      description: "Mostra o formulário seguro para conectar o Clinicorp e puxar os dados da clínica. Use quando a pessoa disser que usa o Clinicorp. Encerra a sua vez. Nunca peça usuário ou token na conversa.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "definir_campo",
      description: "Grava um campo da ficha. Para escolha única, envie o value; para listas, um array; para dinheiro, um inteiro em centavos.",
      parameters: {
        type: "object",
        properties: {
          campo: { type: "string", enum: fields.map((f) => f.key).filter((key) => !OWN_TOOL.includes(key)) },
          valor: { description: "Texto, número inteiro (centavos) ou array de textos, conforme o campo." },
          confirmed: { type: "boolean", description: "true só se o próprio cliente disse ou confirmou este valor nesta conversa." },
          fora_das_opcoes: { type: "boolean", description: "true quando nenhuma opção do campo diz o mesmo que a pessoa: aí `valor` é a resposta dela, em uma frase curta." },
        },
        required: ["campo", "valor", "confirmed"],
      },
    },
    {
      name: "salvar_servicos",
      description: "Substitui a lista de serviços. Envie sempre a lista completa.",
      parameters: {
        type: "object",
        properties: {
          lista: {
            type: "array",
            items: {
              type: "object",
              properties: { nome: { type: "string" }, preco_centavos: { type: "integer" } },
              required: ["nome"],
            },
          },
        },
        required: ["lista"],
      },
    },
    {
      name: "definir_horario",
      description: "Grava o horário de atendimento dos dias informados. Chame uma vez para cada faixa diferente. Use fechado: true para um dia sem atendimento.",
      parameters: {
        type: "object",
        properties: {
          dias: { type: "array", items: { type: "string", enum: DAY_VALUES } },
          abre: { type: "string", description: "HH:MM" },
          fecha: { type: "string", description: "HH:MM" },
          fechado: { type: "boolean" },
        },
        required: ["dias"],
      },
    },
    {
      name: "definir_regra_humano",
      description: "Grava quando o agente chama alguém da equipe. Sensível: só com confirmed: true.",
      parameters: {
        type: "object",
        properties: {
          gatilhos: { type: "array", items: { type: "string" }, description: "reclamacao, urgencia, pedido_humano, negociacao ou um texto curto." },
          confirmed: { type: "boolean" },
        },
        required: ["gatilhos", "confirmed"],
      },
    },
    {
      name: "adicionar_conhecimento",
      description: `Guarda uma pergunta frequente dos ${who} com a resposta dada pelo cliente.`,
      parameters: {
        type: "object",
        properties: { pergunta: { type: "string" }, resposta: { type: "string" } },
        required: ["pergunta", "resposta"],
      },
    },
  ];
  // Clinicorp é sistema de clínica odontológica.
  return niche === "odontologia" ? tools : tools.filter((tool) => tool.name !== "oferecer_clinicorp");
}

const day = z.enum(DAY_VALUES as [string, ...string[]]);
const schemas = {
  oferecer_opcoes: z.object({
    pergunta: z.string().trim().min(1).max(600),
    campo: z.string().optional(),
    opcoes: z.array(z.string().trim().min(1).max(60)).max(8).default([]),
    multipla: z.boolean().default(false),
  }),
  uso_fora_do_roteiro: z.object({ descricao: z.string().trim().min(8).max(120) }),
  oferecer_clinicorp: z.object({}),
  definir_campo: z.object({ campo: z.string(), valor: z.unknown(), confirmed: z.boolean().default(false), fora_das_opcoes: z.boolean().default(false) }),
  salvar_servicos: z.object({
    lista: z.array(z.object({ nome: z.string(), preco_centavos: z.number().int().nullish() })).min(1).max(40),
  }),
  definir_horario: z.object({ dias: z.array(day).min(1), abre: z.string().optional(), fecha: z.string().optional(), fechado: z.boolean().optional() }),
  definir_regra_humano: z.object({ gatilhos: z.array(z.string()).min(1), confirmed: z.boolean().default(false) }),
  adicionar_conhecimento: z.object({ pergunta: z.string().trim().min(3).max(300), resposta: z.string().trim().min(1).max(1000) }),
};

const refuse = (erro: string, rejected?: FieldKey): ToolOutcome => ({ result: { ok: false, erro }, rejected });

async function save(tenantId: string, niche: Niche, field: FieldKey, value: unknown, confirmed: boolean, custom = false): Promise<ToolOutcome> {
  const saved = await setProfileField(tenantId, { field, value, origin: "chat", confirmed, custom });
  if (saved.ok) return { result: { ok: true }, profile: saved.profile, field };
  const hint = !custom && fieldByKey(field, niche)?.options ? " Se nenhuma opção disser o mesmo que a pessoa, envie a resposta dela com fora_das_opcoes: true." : "";
  return refuse(saved.error + hint, field);
}

/** `asked`: campos cuja pergunta já foi mostrada ao cliente nesta conversa. */
export async function runOnboardingTool(tenantId: string, call: LlmToolCall, niche: Niche, asked: ReadonlySet<string> = new Set()): Promise<ToolOutcome> {
  const name = call.name as keyof typeof schemas;
  if (!Object.hasOwn(schemas, name)) return refuse(`Função desconhecida: ${call.name}.`);
  if (name === "oferecer_clinicorp" && niche !== "odontologia") return refuse(`Função desconhecida: ${call.name}.`);
  const parsed = schemas[name].safeParse(call.arguments);
  if (!parsed.success) {
    return refuse(`Argumentos inválidos: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  }
  const args = parsed.data as never;

  switch (name) {
    case "oferecer_opcoes": {
      const { pergunta, campo, opcoes, multipla } = args as z.infer<(typeof schemas)["oferecer_opcoes"]>;
      // Pergunta de campo usa as opções da ficha: a IA não inventa botão.
      const field = campo ? fieldByKey(campo, niche) : null;
      const items = field?.options
        ? field.options.map((o) => o.label)
        : [...new Set(opcoes)].filter((item) => !/^outr[oa]s?$/i.test(item));
      if (items.length < 2) return refuse("Informe `campo` ou pelo menos duas opções.");
      const options: ChatOptions = field?.options
        ? { multiple: field.kind === "multi" && field.key !== "separations" ? true : multipla, items, field: field.key }
        : { multiple: multipla, items };
      return { result: { ok: true }, offer: { question: pergunta, options } };
    }
    case "uso_fora_do_roteiro": {
      const { descricao } = args as z.infer<(typeof schemas)["uso_fora_do_roteiro"]>;
      return { ...(await save(tenantId, niche, "tasks", [descricao], true)), outOfScript: descricao };
    }
    case "oferecer_clinicorp":
      return { result: { ok: true }, offer: { question: CONNECT_QUESTION, options: CONNECT_OPTIONS } };
    case "definir_campo": {
      const { campo, valor, confirmed, fora_das_opcoes } = args as z.infer<(typeof schemas)["definir_campo"]>;
      if (OWN_TOOL.includes(campo as FieldKey)) return refuse(`Use a função própria de "${campo}".`);
      if (campo === "tasks" && JSON.stringify(valor).match(/"(outr[oa]( coisa)?)"/i)) {
        return refuse(`'Outro' não diz nada. Descreva a tarefa, ou use uso_fora_do_roteiro se não for atender ${audienceOf(niche)}.`, "tasks");
      }
      // "Nenhuma" afirma que algo não existe: só vale como resposta à pergunta.
      if (campo === "separations" && JSON.stringify(valor).toLowerCase().includes("nenhuma") && !asked.has("separations")) {
        return refuse("Você ainda não perguntou. Use oferecer_opcoes com campo separations e espere a resposta.", "separations");
      }
      return save(tenantId, niche, campo as FieldKey, valor, confirmed, fora_das_opcoes);
    }
    case "salvar_servicos": {
      const { lista } = args as z.infer<(typeof schemas)["salvar_servicos"]>;
      return save(tenantId, niche, "services", lista.map((s) => ({ name: s.nome, priceCents: s.preco_centavos ?? undefined })), true);
    }
    case "definir_horario": {
      const { dias, abre, fecha, fechado } = args as z.infer<(typeof schemas)["definir_horario"]>;
      if (!fechado && (!abre || !fecha)) return refuse("Informe abre e fecha, ou fechado: true.", "businessHours");
      const hours: Record<string, unknown> = { ...((await getProfile(tenantId)).values.businessHours as BusinessHours | undefined) };
      for (const d of dias) {
        if (fechado) delete hours[d];
        else hours[d] = { open: abre, close: fecha };
      }
      return save(tenantId, niche, "businessHours", hours, true);
    }
    case "definir_regra_humano": {
      const { gatilhos, confirmed } = args as z.infer<(typeof schemas)["definir_regra_humano"]>;
      return save(tenantId, niche, "handoffRules", gatilhos, confirmed);
    }
    case "adicionar_conhecimento": {
      const { pergunta, resposta } = args as z.infer<(typeof schemas)["adicionar_conhecimento"]>;
      await prisma.knowledgeItem.create({ data: { tenantId, question: pergunta, answer: resposta, origin: "faq_onboarding" } });
      return { result: { ok: true } };
    }
  }
}
