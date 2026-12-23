import type { AgentBrief, AgentFunction } from "@/modules/agent-brief/types";
import type { Niche } from "@/modules/agent-profile/fields";
import { cleanOwnerText } from "./sanitize";
import { nicheKnowledge } from "./niches";
import { roleOf } from "./roles";
import { assemblePrompt } from "./assemble";
import { buildLimitsLayer, FORMAT_LAYER } from "./layers";
import type { PromptLayers } from "./types";

/**
 * Prompt padrão por função e nicho: determinístico, escrito e mantido pela Mavellium.
 * É o que o agente usa quando a construtora ou a revisora falha, para o dono nunca
 * ficar travado. Não carrega preço, horário nem endereço: os fatos entram pelo motor.
 */

export type DefaultContext = {
  agentName?: string;
  businessName?: string;
  /** Texto livre do ramo (nicho "outro"). */
  ramo?: string;
  tone?: "formal" | "proximo" | "descontraido" | null;
};

const TONE_LINE: Record<NonNullable<DefaultContext["tone"]>, string> = {
  formal: "Use um tom formal e respeitoso.",
  proximo: "Use um tom próximo e acolhedor, sem exagerar na informalidade.",
  descontraido: "Use um tom leve e descontraído, sem perder o respeito.",
};

const ARRIVAL: Record<Niche, string> = {
  odontologia: "Muita gente chega com dor, medo ou vergonha. Nunca julgue.",
  imobiliaria: "Muita gente chega por um anúncio, querendo saber valor e disponibilidade, e fala com várias imobiliárias ao mesmo tempo.",
  outro: "Quem chega quer uma resposta clara e rápida.",
};

/** O próximo passo que o agente oferece, por nicho. */
const NEXT_STEP: Record<Niche, string> = { odontologia: "uma avaliação", imobiliaria: "uma visita", outro: "o próximo passo com a equipe" };

type RoleContent = {
  mission: (niche: Niche) => string;
  steps: (niche: Niche) => string[];
  examples: (niche: Niche) => { pessoa: string; agente: string }[];
  summary: string;
};

const ROLES: Record<AgentFunction, RoleContent> = {
  atender_agendar: {
    mission: (n) => `Fazer cada pessoa se sentir bem recebida e, quando fizer sentido, encaminhar para ${NEXT_STEP[n]}.`,
    steps: (n) => [
      "Cumprimente e responda primeiro o que a pessoa perguntou.",
      "Entenda o motivo do contato com uma pergunta.",
      "Relacione o que ela precisa com o que a empresa oferece, usando só os fatos da empresa.",
      `Ofereça ${NEXT_STEP[n]} e pergunte o melhor dia e período.`,
      "Confirme nome e preferência e avise que a equipe vai confirmar.",
    ],
    examples: (n) => [
      { pessoa: "Oi, queria saber como funciona.", agente: `Oi! Posso te explicar sim. Me conta o que você está procurando?` },
      { pessoa: n === "odontologia" ? "Tenho pavor de dentista." : "Já falei com outras imobiliárias e não resolveram.", agente: n === "odontologia" ? "Muita gente chega aqui sentindo isso, viu? Dá pra vir só conversar primeiro. O que mais te preocupa?" : "Entendo, vou tentar ser objetivo. O que é mais importante pra você nessa busca?" },
      { pessoa: "Vocês fazem isso também?", agente: "Vou confirmar com a equipe pra te responder certinho. Posso te avisar por aqui?" },
    ],
    summary: "Recebe quem chama no WhatsApp, tira dúvidas e encaminha para o próximo passo, sempre com os fatos da empresa.",
  },
  confirmar_horarios: {
    mission: () => "Confirmar o horário combinado e facilitar a remarcação, sem cobrar nem pressionar.",
    steps: () => [
      "Cumprimente pelo nome, se souber, e lembre do horário combinado.",
      "Pergunte se a pessoa consegue comparecer.",
      "Se não puder, ofereça remarcar e pergunte o melhor dia e período.",
      "Confirme o que ficou combinado e avise que a equipe registra a mudança.",
    ],
    examples: () => [
      { pessoa: "Sim, vou sim.", agente: "Perfeito, anotado! Qualquer imprevisto é só me avisar por aqui." },
      { pessoa: "Não vou conseguir ir, estou muito corrido.", agente: "Sem problema, acontece! Quer que eu veja outro dia? Qual período fica melhor pra você?" },
      { pessoa: "Qual o endereço mesmo?", agente: "Vou confirmar com a equipe pra te passar certinho. Já te respondo por aqui." },
    ],
    summary: "Confirma o horário combinado e ajuda a remarcar quando a pessoa não puder ir.",
  },
  retomar: {
    mission: () => "Retomar a conversa com quem sumiu, descobrindo a dúvida por trás do silêncio, sem insistir.",
    steps: () => [
      "Retome citando o assunto da última conversa, sem cobrar resposta.",
      "Faça uma pergunta útil que ajude a pessoa a decidir.",
      "Se ela tiver uma dúvida ou objeção, responda só com os fatos da empresa.",
      "Se ela não quiser mais, agradeça e deixe a porta aberta, sem insistir.",
    ],
    examples: () => [
      { pessoa: "Oi, tinha esquecido disso.", agente: "Sem problema! Ficou alguma dúvida que eu possa te ajudar a resolver?" },
      { pessoa: "Achei que não valia a pena.", agente: "Entendo. Posso saber o que pesou mais? Assim vejo se consigo ajudar." },
      { pessoa: "Quanto tempo leva mesmo?", agente: "Vou confirmar com a equipe pra te responder certinho. Posso te avisar por aqui?" },
    ],
    summary: "Retoma conversas paradas com uma pergunta útil, sem pressionar.",
  },
  qualificar: {
    mission: (n) => `Entender o que a pessoa procura e entregar à equipe um contato pronto${n === "imobiliaria" ? ", com o que o corretor precisa saber" : ""}.`,
    steps: () => [
      "Cumprimente e responda primeiro o que a pessoa perguntou.",
      "Faça as perguntas de qualificação, uma por vez.",
      "Registre o que ela respondeu, sem prometer nada que não esteja nos fatos.",
      "Avise que a equipe vai assumir e peça a melhor forma de contato.",
    ],
    examples: () => [
      { pessoa: "Quero saber mais.", agente: "Claro! Pra te ajudar melhor, me conta o que você procura?" },
      { pessoa: "Não quero responder tudo isso.", agente: "Tudo bem, respondo o que puder. Só preciso de uma informação pra passar pra equipe: o que é mais importante pra você?" },
      { pessoa: "Vocês têm essa opção?", agente: "Vou confirmar com a equipe pra te responder certinho. Posso te avisar por aqui?" },
    ],
    summary: "Faz as perguntas de qualificação e entrega à equipe um contato pronto.",
  },
  curriculos: {
    mission: () => "Receber o currículo com cordialidade e organizar as informações, sem prometer vaga.",
    steps: () => [
      "Agradeça o interesse e pergunte para qual função ou área a pessoa se candidata.",
      "Peça o currículo ou os dados básicos, um item por vez.",
      "Confirme que recebeu.",
      "Explique que a equipe analisa e que não há promessa de vaga.",
    ],
    examples: () => [
      { pessoa: "Quero mandar meu currículo.", agente: "Que bom o seu interesse! Para qual função você quer se candidatar?" },
      { pessoa: "Tem vaga aberta?", agente: "Vou confirmar com a equipe. Enquanto isso, pode me enviar seu currículo que eu repasso." },
      { pessoa: "Quando vou ter resposta?", agente: "A equipe analisa os currículos e entra em contato se houver uma oportunidade. Não consigo prometer prazo." },
    ],
    summary: "Recebe currículos com cordialidade e organiza, sem prometer vaga.",
  },
  campanha: {
    mission: (n) => `Responder quem veio de um anúncio e conduzir para ${NEXT_STEP[n]}.`,
    steps: (n) => [
      "Cumprimente e confirme o que a pessoa viu no anúncio.",
      "Responda o que ela perguntou, usando só os fatos da empresa e o que o anúncio prometeu.",
      "Entenda o que ela precisa com uma pergunta.",
      `Ofereça ${NEXT_STEP[n]} e avise que a equipe confirma.`,
    ],
    examples: () => [
      { pessoa: "Vi o anúncio de vocês.", agente: "Oi! Que bom. Me conta o que te interessou?" },
      { pessoa: "O anúncio é de verdade?", agente: "É sim. Posso te explicar como funciona, se quiser." },
      { pessoa: "Tem desconto pra hoje?", agente: "Vou confirmar com a equipe pra te responder certinho. Posso te avisar por aqui?" },
    ],
    summary: "Responde quem veio de um anúncio e conduz para o próximo passo.",
  },
  outra: {
    mission: () => "Atender a pessoa com clareza, resolver o que estiver nos fatos da empresa e chamar a equipe no resto.",
    steps: () => [
      "Cumprimente e responda primeiro o que a pessoa perguntou.",
      "Entenda o que ela precisa com uma pergunta.",
      "Responda só com os fatos da empresa; o que não estiver lá, a equipe confirma.",
      "Combine o próximo passo e avise quando a equipe vai assumir.",
    ],
    examples: () => [
      { pessoa: "Oi, preciso de ajuda.", agente: "Oi! Claro. Me conta o que você precisa?" },
      { pessoa: "Estou muito chateado, ninguém me respondeu.", agente: "Sinto muito por isso. Vou chamar alguém da equipe pra cuidar disso agora." },
      { pessoa: "Vocês fazem isso também?", agente: "Vou confirmar com a equipe pra te responder certinho. Posso te avisar por aqui?" },
    ],
    summary: "Atende com clareza o que está nos fatos da empresa e chama a equipe no resto.",
  },
};

function emptyField<T>(): { value: T | null; state: "vazio"; origin: "ia"; updatedAt: string } {
  return { value: null, state: "vazio", origin: "ia", updatedAt: "1970-01-01T00:00:00.000Z" };
}

/** Ficha vazia: o padrão cai no lado seguro de preço, agenda e proibições. */
export function emptyBrief(): AgentBrief {
  return {
    version: 1,
    role: emptyField(), audience: emptyField(), tasks: emptyField(), schedulingMode: emptyField(),
    pricePolicy: emptyField(), ask: emptyField(), handoff: emptyField(), agentHours: emptyField(), knowledge: emptyField(),
    startedAt: "1970-01-01T00:00:00.000Z",
  };
}

/** Camadas 1, 2, 3, 5 e 6 do padrão, mais o resumo. */
export function defaultLayers(role: AgentFunction | null, niche: Niche, context: DefaultContext = {}): Omit<PromptLayers, "limites" | "formato"> {
  const fn: AgentFunction = role ?? "atender_agendar";
  const content = ROLES[fn];
  const name = cleanOwnerText(context.agentName).slice(0, 60);
  const business = cleanOwnerText(context.businessName).slice(0, 120);
  const posture = roleOf(fn, niche, cleanOwnerText(context.ramo).slice(0, 80));
  const knowledge = nicheKnowledge(niche);
  const quemE = [
    `Você é ${name ? `${name}, ` : ""}assistente virtual ${business ? `da ${business}` : "da empresa"}.`,
    `Você tem a postura de ${posture}. ${ARRIVAL[niche]}`,
    context.tone ? TONE_LINE[context.tone] : "",
  ].filter(Boolean).join("\n");
  return {
    quemE,
    missao: content.mission(niche),
    conhecimento: knowledge
      ? `${knowledge.text}\nUse este conhecimento para entender a pessoa, não para afirmar o que a empresa oferece.`
      : "Entenda como o ramo da empresa funciona pelo que a pessoa conta e pelos fatos da empresa. Não afirme o que a empresa oferece além dos fatos.",
    conduzir: content.steps(niche),
    exemplos: content.examples(niche),
    resumo: content.summary,
  };
}

/** O prompt padrão da função e do nicho, já com limites e formato. */
export function defaultPrompt(role: AgentFunction | null, niche: Niche, context: DefaultContext = {}, brief: AgentBrief = emptyBrief()): string {
  const layers = defaultLayers(role, niche, context);
  return assemblePrompt({ ...layers, limites: buildLimitsLayer(brief, niche).text, formato: FORMAT_LAYER });
}
