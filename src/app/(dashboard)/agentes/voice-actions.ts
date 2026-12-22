"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge } from "@/lib/rate-limit";
import { VOICE_SAMPLE_MAX_BYTES, VOICE_SAMPLE_MIN_BYTES, cloneVoice, deleteVoice, isFishAudioConfigured, synthesize } from "@/modules/voice/fish";
import { SAMPLE_TEXT, findCatalogVoice } from "@/modules/voice/catalog";
import { parseSpeechBlocklist } from "@/modules/voice/speech-text";
import { VOICE_STYLES } from "@/modules/voice/style";
import { recordChange } from "@/modules/audit/log";
import { type Result, requireAgent, revalidateAgent } from "./agent-guard";

/**
 * Como a voz do agente se comporta (`Agent.voiceStyle`).
 *
 * A chave é validada contra o catálogo (`modules/voice/style.ts`) em vez de
 * aceita como texto: a action é chamável direto por POST, e uma chave
 * desconhecida no banco só apareceria como "voz neutra" na leitura — o dono
 * escolheria "animada", a tela mostraria neutra e ninguém saberia por quê.
 */
export async function setAgentVoiceStyle(agentId: string, style: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  if (!VOICE_STYLES.some((s) => s.key === style)) {
    return { ok: false, error: "Estilo de voz inválido" };
  }

  await prisma.agent.update({ where: { id: agent.id, tenantId }, data: { voiceStyle: style } });

  await recordChange({
    event: "agent.voice_style_updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { voiceStyle: agent.voiceStyle },
    after: { voiceStyle: style },
  });

  revalidateAgent(agent.id);
  return { ok: true, info: "Jeito de falar salvo." };
}

export async function saveVoicePrompt(agentId: string, raw: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  const parsed = z.string().trim().max(1200, "Use até 1.200 caracteres.").safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Instrução inválida." };

  await prisma.agent.update({ where: { id: agent.id, tenantId }, data: { voicePrompt: parsed.data } });
  await recordChange({
    event: "agent.voice_prompt_updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { voicePrompt: agent.voicePrompt },
    after: { voicePrompt: parsed.data },
  });
  revalidateAgent(agent.id);
  return { ok: true, info: "Instruções de fala salvas." };
}

/**
 * Termos que o agente não pronuncia, um por linha (ver
 * `modules/voice/speech-text.ts`).
 *
 * Action própria, como `saveRules`: o campo vive no passo Comportamento, longe
 * do formulário da persona, e reaproveitar `personaSchema` apagaria o resto da
 * persona no `.default("")`.
 *
 * O teto não é o da lista (isso é `parseSpeechBlocklist`, que ignora o excesso
 * em silêncio na LEITURA — linha antiga, editada à mão ou colada de planilha
 * não pode derrubar o áudio). Aqui, na escrita, o excesso é recusado com
 * explicação: tem alguém na tela para corrigir.
 */
const speechBlocklistSchema = z.object({
  terms: z
    .string()
    .trim()
    .max(2000, "Lista longa demais — use termos curtos, não frases")
    .default(""),
});

export async function saveSpeechBlocklist(
  _prev: Result | null,
  formData: FormData,
): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const agentId = String(formData.get("agentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const parsed = speechBlocklistSchema.safeParse({ terms: formData.get("terms") });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  // Normaliza na gravação para o banco guardar o mesmo formato que a leitura
  // espera (um termo por linha, sem vazias) — a tela manda o que a pessoa
  // digitou, e ela pode ter colado uma lista com linha em branco no meio.
  const terms = parseSpeechBlocklist(parsed.data.terms);
  const speechBlocklist = terms.join("\n");

  await prisma.agent.update({ where: { id: agent.id, tenantId }, data: { speechBlocklist } });

  await recordChange({
    event: "agent.speech_blocklist_updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { speechBlocklist: agent.speechBlocklist },
    after: { speechBlocklist },
  });

  revalidateAgent(agent.id);
  return {
    ok: true,
    info: terms.length === 0 ? "Lista vazia — o agente volta a falar tudo." : "Lista salva.",
  };
}

// ------------------------------------------------------------------ voz

/**
 * Formatos que os navegadores produzem ao gravar (`MediaRecorder` entrega webm
 * no Chrome/Firefox e mp4 no Safari) mais os que a pessoa pode enviar de um
 * arquivo. A lista existe para não mandar um PDF renomeado para a Fish Audio.
 */
const VOICE_MIMES = [
  "audio/webm",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
];

/**
 * Clona a voz do dono da conta na Fish Audio e guarda o id no agente.
 *
 * A amostra NÃO é armazenada por nós: ela vai para a Fish Audio, vira um modelo
 * e o buffer morre com a request. Guardar a gravação significaria assumir a
 * custódia da voz de uma pessoa (dado biométrico) para nunca mais usá-la — o
 * modelo é a única coisa que o produto precisa de volta.
 *
 * Regravar SUBSTITUI: o modelo anterior é apagado lá antes de gravarmos o novo
 * id, senão cada regravação deixaria um modelo órfão na conta da plataforma,
 * cobrando e guardando a voz de um cliente para sempre.
 */
export async function saveAgentVoice(
  _prev: Result | null,
  formData: FormData,
): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const agentId = String(formData.get("agentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  if (!isFishAudioConfigured()) {
    return { ok: false, error: "A resposta em áudio não está disponível nesta instalação." };
  }

  const file = formData.get("sample");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Grave ou envie uma amostra da sua voz." };
  }
  if (file.size > VOICE_SAMPLE_MAX_BYTES) {
    return { ok: false, error: "A gravação é grande demais. Grave algo em torno de 30 segundos." };
  }
  if (file.size < VOICE_SAMPLE_MIN_BYTES) {
    return { ok: false, error: "A gravação ficou curta demais. Fale por uns 20 a 30 segundos." };
  }

  const mime = (file.type || "audio/webm").split(";")[0].trim();
  if (!VOICE_MIMES.includes(mime)) {
    return { ok: false, error: "Formato de áudio não suportado. Grave pelo painel ou envie um MP3." };
  }

  const label = String(formData.get("label") ?? "").trim().slice(0, 60) || "Minha voz";

  const cloned = await cloneVoice({
    audio: Buffer.from(await file.arrayBuffer()),
    mime,
    // Identifica o dono do modelo dentro da conta da plataforma na Fish Audio,
    // onde convivem as vozes de todos os tenants.
    title: `fechai · ${agent.id} · ${label}`,
  });
  if (!cloned.ok) return { ok: false, error: cloned.error };

  const previous = await prisma.agent.findUnique({
    where: { id: agent.id, tenantId },
    select: { voiceId: true, voiceSource: true },
  });

  await prisma.agent.update({
    where: { id: agent.id, tenantId },
    data: {
      voiceId: cloned.referenceId,
      voiceLabel: label,
      voiceSource: "recorded",
      voiceCreatedAt: new Date(),
    },
  });

  // Só depois de a nova voz estar salva: se apagássemos antes e o update
  // falhasse, a conta ficaria sem voz nenhuma. E só se a anterior era nossa —
  // voz do catálogo é compartilhada (ver deleteAgentVoice).
  if (previous?.voiceId && previous.voiceSource !== "catalog") {
    await deleteVoice(previous.voiceId);
  }

  revalidateAgent(agent.id);
  return { ok: true, info: "Voz gravada. Ligue “Responder com áudio” para o agente usá-la." };
}

/**
 * Gera a amostra de uma voz pronta para a pessoa ouvir ANTES de escolher.
 *
 * Devolve data URL em vez de guardar arquivo: a amostra é descartável, vive só
 * enquanto a tela está aberta, e subir isso para a CDN encheria o storage de
 * áudio que ninguém vai reouvir.
 *
 * Custa uma síntese (~R$0,007) por clique no play — por isso a tela pede o
 * áudio só quando a pessoa clica, e não ao abrir a lista.
 */
export async function previewCatalogVoice(
  voiceKey: string,
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  // Só exige sessão de tenant: a amostra não toca em nenhum agente.
  await requirePermission("agentes:configurar");

  if (!isFishAudioConfigured()) {
    return { ok: false, error: "A resposta em áudio não está disponível nesta instalação." };
  }

  const voice = findCatalogVoice(voiceKey);
  if (!voice) return { ok: false, error: "Voz não encontrada." };

  const audio = await synthesize({ text: SAMPLE_TEXT, referenceId: voice.referenceId });
  if (!audio) return { ok: false, error: "Não foi possível gerar a amostra agora." };

  return {
    ok: true,
    dataUrl: `data:${audio.mime};base64,${audio.audio.toString("base64")}`,
  };
}

/**
 * Escolhe uma das vozes prontas (ver `modules/voice/catalog.ts`).
 *
 * Substitui a voz atual, qualquer que fosse. Se a anterior era GRAVADA, o
 * modelo dela é apagado na Fish Audio: trocar por uma voz pronta é abandonar a
 * gravação, e deixá-la lá guardaria a voz de um cliente sem ninguém usando.
 */
export async function setAgentCatalogVoice(agentId: string, voiceKey: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  if (!isFishAudioConfigured()) {
    return { ok: false, error: "A resposta em áudio não está disponível nesta instalação." };
  }

  // A tela manda a CHAVE, não o `reference_id`: assim um id arbitrário nunca
  // entra no banco pela action, só os que nós curamos.
  const voice = findCatalogVoice(voiceKey);
  if (!voice) return { ok: false, error: "Voz não encontrada." };

  const previous = await prisma.agent.findUnique({
    where: { id: agent.id, tenantId },
    select: { voiceId: true, voiceSource: true },
  });

  await prisma.agent.update({
    where: { id: agent.id, tenantId },
    data: {
      voiceId: voice.referenceId,
      voiceLabel: voice.name,
      voiceSource: "catalog",
      voiceCreatedAt: new Date(),
    },
  });

  // Só a voz GRAVADA é nossa para apagar (ver `voiceSource` no schema).
  if (previous?.voiceSource === "recorded" && previous.voiceId) {
    await deleteVoice(previous.voiceId);
  }

  revalidateAgent(agent.id);
  return { ok: true, info: `Voz ${voice.name} selecionada.` };
}

/**
 * Apaga a voz do agente. Desliga a resposta em áudio junto: sem voz ela não
 * aconteceria de todo jeito, e um toggle ligado que não faz nada é pior que um
 * desligado.
 *
 * O modelo na Fish Audio só é apagado quando a voz era GRAVADA. Voz do catálogo
 * é compartilhada entre todas as contas — apagá-la derrubaria a voz de quem
 * mais tivesse escolhido a mesma.
 */
export async function deleteAgentVoice(agentId: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const current = await prisma.agent.findUnique({
    where: { id: agent.id, tenantId },
    select: { voiceId: true, voiceSource: true },
  });

  await prisma.agent.update({
    where: { id: agent.id, tenantId },
    data: {
      voiceId: null,
      voiceLabel: null,
      voiceSource: null,
      voiceCreatedAt: null,
      speakReplies: false,
    },
  });
  // `voiceSource` null = conta anterior a este campo, quando só existia voz
  // gravada — apagar continua certo nesse caso.
  if (current?.voiceId && current.voiceSource !== "catalog") {
    await deleteVoice(current.voiceId);
  }

  revalidateAgent(agent.id);
  return { ok: true, info: "Voz removida. O agente volta a responder só em texto." };
}
