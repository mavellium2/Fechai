import type { z } from "zod";
import type { Permission } from "@/lib/permissions";

/**
 * Contrato do assistente de configuração do agente (docs/SDD/assistente-de-agente.md).
 * Três peças trabalham contra este arquivo:
 * - `capabilities/` + `catalog.ts`: o que o assistente sabe mexer;
 * - `service.ts`: propor, aplicar, desfazer e recusar (Prisma `AssistantChange`);
 * - `chat/` e a tela: conversa com o modelo e o cartão de antes/depois.
 *
 * Princípio: cada função do catálogo tem um ESTADO (Json) — o pedaço da
 * configuração que ela controla. Propor calcula o estado novo sem gravar;
 * aplicar grava o estado novo; desfazer grava o estado anterior de volta.
 */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export type CapabilityKey =
  | "persona"
  | "follow_up"
  | "handoff_human"
  | "audio"
  | "agent_enabled"
  | "schedule"
  | "business_info"
  | "reminder";

/** `conversationId`: conversa do chat "Ajustar conversando"; ausente no fluxo de criar agente (histórico único). */
export type Actor = { tenantId: string; userId: string; agentId: string; conversationId?: string };

export type Capability<P = unknown> = {
  key: CapabilityKey;
  /** Nome na linguagem do cliente. */
  label: string;
  /** O que a função faz, para o modelo e para a tela. */
  description: string;
  /** O que ela NÃO faz — o modelo usa para recusar com honestidade. */
  limits: string[];
  /** Caminho da tela manual onde o cliente edita a mesma coisa. */
  screen: (agentId: string) => string;
  /** Parâmetros que o modelo pode propor (campos ausentes = não mexe). */
  schema: z.ZodType<P>;
  permission: Permission;
  /** Motivo de a função estar indisponível para este agente, ou null. */
  requires?: (tenantId: string, agentId: string) => Promise<string | null>;
  /** Estado atual, lido pela mesma função da tela. Sempre filtra por tenantId. */
  read: (tenantId: string, agentId: string) => Promise<Json>;
  /** Estado que resultaria dos parâmetros. Puro: não grava nada. */
  preview: (current: Json, params: P) => Json;
  /** Grava o estado completo, pela mesma função que a tela usa (inclui auditoria). */
  write: (actor: Actor, state: Json) => Promise<void>;
  /** Frase curta do que muda, para o cartão (ex.: "Follow-up das 8h às 18h"). */
  summarize: (before: Json, after: Json) => string;
  /** Ligar envio automático ao contato exige confirmação explícita. */
  sendsToContacts?: (before: Json, after: Json) => boolean;
  /** Texto de aviso quando aplicar apagaria um ajuste feito à mão (exige confirmação); `null` quando não apaga. */
  overwritesHandEdit?: (before: Json, after: Json) => string | null;
  /** Onde a mudança vale: "account" = Perfil da conta (todos os agentes leem); omitido = "agent". */
  scope?: "account" | "agent";
  /** Agentes da conta afetados por esta mudança (só com `scope: "account"`). Vazio = não afeta ninguém além do próprio. */
  impact?: (tenantId: string, before: Json, after: Json) => Promise<{ id: string; name: string }[]>;
};

export type ChangeStatus = "pending" | "applied" | "rejected" | "expired" | "stale" | "undone";

export type ChangeView = {
  id: string;
  agentId: string;
  capabilityKey: CapabilityKey;
  status: ChangeStatus;
  summary: string;
  before: Json;
  after: Json;
  screen: string;
  /** Aplicar liga envio automático ao contato: a tela pede confirmação explícita. */
  needsConfirmation: boolean;
  /** Texto da caixa de confirmação quando não é o envio automático (ex.: prompt editado à mão). */
  confirmationText?: string;
  /** Prompt atual, editado à mão, que a mudança vai refazer (para o cartão mostrar). */
  handEditedPrompt?: string;
  /** "account": a mudança vale para a conta toda. Ausente = "agent". */
  scope?: "account" | "agent";
  /** Nomes dos agentes da conta que mudam junto (só com scope "account"). A tela avisa se houver mais de um. */
  affectedAgents?: string[];
  createdAt: Date;
  appliedAt: Date | null;
  expiresAt: Date;
};

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Assinaturas de `service.ts`. O chamador já autorizou com `requirePermission`;
 * o serviço confere de novo a permissão da função do catálogo.
 */
export type AssistantService = {
  proposeChange(actor: Actor, key: CapabilityKey, params: unknown): Promise<ServiceResult<ChangeView>>;
  applyChange(actor: Actor, changeId: string, opts?: { confirmed?: boolean }): Promise<ServiceResult<ChangeView>>;
  undoChange(actor: Actor, changeId: string): Promise<ServiceResult<ChangeView>>;
  rejectChange(actor: Actor, changeId: string): Promise<ServiceResult<ChangeView>>;
  getChange(actor: Actor, changeId: string): Promise<ChangeView | null>;
  /** Propostas e alterações recentes do agente, mais novas primeiro. */
  listChanges(actor: Actor, limit?: number): Promise<ChangeView[]>;
  /** Pedido que o catálogo não atende; nunca promete prazo. */
  recordUnmetRequest(actor: Actor, text: string): Promise<void>;
};
