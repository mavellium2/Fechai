import { ACTION_BY_KEY, type ActionKey } from "@/modules/agent-engine/actions";
import { RECESSES_KEY, recessBook } from "@/modules/agent-engine/recesses";
import { parseFollowUpConfig, describeFollowUp } from "@/modules/follow-up/config";
import { parseScheduleConfig, describeSchedule } from "@/modules/scheduling/config";
import { parseHandoffConfig } from "@/modules/crm/handoff-config";
import { parseBirthdayReminderConfig } from "@/modules/crm/birthday-config";
import { recoveryConfig } from "@/modules/crm/no-show-config";
import { parseVoiceStyle } from "@/modules/voice/style";
import { parsePersonaDraftSafe, splitPersonaRules } from "./clone-sanitizers";
import type { AgentRawSnapshot } from "./graph-snapshot";
import { auditNode, documentNode, gapNode, hierarchyEdge, proposalNode, taughtNode, times } from "./node-builders";
import type { NeuralCategoryId, NeuralEdge, NeuralNode } from "./types";

export type GraphAcc = {
  nodes: NeuralNode[];
  edges: NeuralEdge[];
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  categoryTotals: Record<NeuralCategoryId, { total: number; loaded: number; hasMore: boolean }>;
};

const CONNECTION_STATUS: Record<string, string> = { connected: "Conectado", pending_qr: "Aguardando o QR code", disconnected: "Desconectado" };

export function addNode(acc: GraphAcc, node: NeuralNode) {
  if (acc.nodeIds.has(node.id)) return;
  acc.nodeIds.add(node.id);
  acc.nodes.push(node);
}

export function addEdge(acc: GraphAcc, edge: NeuralEdge) {
  if (acc.edgeIds.has(edge.id) || edge.source === edge.target) return;
  acc.edgeIds.add(edge.id);
  acc.edges.push(edge);
}

export function addItemNode(acc: GraphAcc, node: NeuralNode) {
  addNode(acc, node);
  addEdge(acc, hierarchyEdge(node));
}

export function addCoreAndPersonalityNodes(acc: GraphAcc, s: AgentRawSnapshot) {
  const { agent } = s;
  const persona = parsePersonaDraftSafe(agent.personaDraft);
  const voiceStyle = parseVoiceStyle(agent.voiceStyle);
  const tenant = { tenantId: agent.tenantId, tenantName: agent.tenantName };
  const isoCreated = agent.createdAt.toISOString();
  const isoUpdated = agent.updatedAt.toISOString();

  addItemNode(acc, { id: "item:core:model", kind: "item", categoryId: "core", label: `Modelo ${s.activeAiModel}`, subtitle: "Modelo de IA em uso", privacyScope: "system_config", clonable: false, clonableReason: "É o mesmo para todos os agentes.", origin: "Plataforma", ...tenant, createdAt: isoCreated, updatedAt: isoUpdated});
  addItemNode(acc, { id: "item:core:status", kind: "item", categoryId: "core", label: agent.enabled ? "Agente ligado" : "Agente desligado", subtitle: agent.isPrimary ? "Agente principal da conta" : "Agente secundário", privacyScope: "system_config", clonable: false, clonableReason: "Toda cópia começa desligada e não é a principal.", origin: "Configuração da conta", ...tenant, createdAt: isoCreated, updatedAt: isoUpdated});

  if (persona.tone) addItemNode(acc, { id: "item:personality:tone", kind: "item", categoryId: "personality", label: "Tom de voz", subtitle: persona.tone.slice(0, 64), privacyScope: "reusable", clonable: true, origin: "Personalidade", ...tenant, updatedAt: isoUpdated, preview: persona.tone });
  if (persona.writingStyle) addItemNode(acc, { id: "item:personality:writing", kind: "item", categoryId: "personality", label: "Estilo de escrita", subtitle: persona.writingStyle.slice(0, 64), privacyScope: "reusable", clonable: true, origin: "Personalidade", ...tenant, updatedAt: isoUpdated, preview: persona.writingStyle });

  const recorded = Boolean(agent.voiceId && agent.voiceSource !== "catalog");
  addItemNode(acc, { id: "item:personality:voice", kind: "item", categoryId: "personality", label: agent.voiceLabel ? `Voz: ${agent.voiceLabel}` : `Fala ${voiceStyle.label}`, subtitle: agent.speakReplies ? (recorded ? "Voz pessoal gravada" : "Voz do catálogo") : "Resposta por texto", privacyScope: recorded ? "company_private" : "reusable", clonable: !recorded, clonableReason: recorded ? "Voz gravada de uma pessoa nunca é copiada." : "Voz do catálogo pode ir em cópias.", origin: recorded ? "Gravação do cliente" : "Catálogo de voz", ...tenant, updatedAt: isoUpdated});
  addItemNode(acc, { id: "item:personality:conduct", kind: "item", categoryId: "personality", label: "Áudios e pausa", subtitle: `${agent.listenAudio ? "Ouve áudios" : "Não ouve áudios"} e ${agent.stopOnEmoji ? "pausa com emoji da equipe" : "não pausa com emoji"}`, privacyScope: "reusable", clonable: true, origin: "Comportamento", ...tenant, updatedAt: isoUpdated});

  if (agent.objective || persona.objective) addItemNode(acc, { id: "item:objectives:goal", kind: "item", categoryId: "objectives", label: "Objetivo da conversa", subtitle: (agent.objective || persona.objective).slice(0, 64), privacyScope: "reusable", clonable: true, origin: "Personalidade", ...tenant, updatedAt: isoUpdated, preview: agent.objective || persona.objective });
  if (persona.offer) addItemNode(acc, { id: "item:objectives:offer", kind: "item", categoryId: "objectives", label: "Oferta e proposta", subtitle: persona.offer.slice(0, 64), privacyScope: "reusable", clonable: true, origin: "Personalidade", ...tenant, updatedAt: isoUpdated, preview: persona.offer });
  addItemNode(acc, { id: "item:objectives:prompt", kind: "item", categoryId: "objectives", label: "Instruções completas", subtitle: `${agent.systemPrompt.length.toLocaleString("pt-BR")} caracteres`, privacyScope: "reusable", clonable: true, clonableReason: "Pode ir em cópias. O nome e os dados da empresa são retirados.", origin: "Configuração do agente", ...tenant, updatedAt: isoUpdated, preview: agent.systemPrompt.slice(0, 200) });
}

export function addRulesAndToolsNodes(acc: GraphAcc, s: AgentRawSnapshot) {
  const { agent } = s;
  const tenant = { tenantId: agent.tenantId, tenantName: agent.tenantName };
  const rules = splitPersonaRules(parsePersonaDraftSafe(agent.personaDraft).avoid);
  const actionsByKey = new Map(s.actions.map((a) => [a.key, a]));

  rules.slice(0, 8).forEach((rule, idx) => {
    addItemNode(acc, { id: `item:rules:avoid:${idx}`, kind: "item", categoryId: "rules", label: rule.slice(0, 66), subtitle: "O que o agente evita", privacyScope: "reusable", clonable: true, origin: "Regras", ...tenant, updatedAt: agent.updatedAt.toISOString(), preview: rule });
  });
  agent.variableDefinitions.slice(0, 8).forEach((v) => {
    addItemNode(acc, { id: `item:rules:var:${v.key}`, kind: "item", categoryId: "rules", label: `Dado a coletar: ${v.key}`, subtitle: v.description.slice(0, 62), privacyScope: "reusable", clonable: true, clonableReason: "Só o nome e a descrição vão em cópias. As respostas dos contatos ficam nesta empresa.", origin: "Dados coletados na conversa", ...tenant, updatedAt: agent.updatedAt.toISOString()});
  });

  const recessRow = actionsByKey.get(RECESSES_KEY);
  const activeRecesses = recessRow ? (recessBook.safeParse(recessRow.config).data?.items.filter((i) => !i.canceled) ?? []) : [];
  if (activeRecesses.length > 0) addItemNode(acc, { id: "item:rules:recesses", kind: "item", categoryId: "rules", label: `Recessos (${activeRecesses.length})`, subtitle: activeRecesses[0]?.name || "Períodos de fechamento", privacyScope: "company_private", clonable: false, clonableReason: "Datas e avisos pertencem à empresa.", origin: "Recessos", ...tenant});
  if (s.companyContext.serviceArea) addItemNode(acc, { id: "item:rules:service-area", kind: "item", categoryId: "rules", label: `Área: ${s.companyContext.serviceArea.baseCity}`, subtitle: `Mais ${s.companyContext.serviceArea.cities.length} na área atendida`, privacyScope: "company_private", clonable: false, clonableReason: "A região atendida é desta empresa.", origin: "Área de atendimento", ...tenant, updatedAt: s.companyContext.serviceArea.updatedAt.toISOString()});

  for (const action of s.actions) {
    if (action.key === RECESSES_KEY) continue;
    const def = ACTION_BY_KEY[action.key as ActionKey];
    if (!def || def.status === "disabled") continue;
    addItemNode(acc, { id: `item:tools:${action.key}`, kind: "item", categoryId: "tools", label: def.label, subtitle: action.enabled ? (action.usageCount > 0 ? `Ligada, usada ${times(action.usageCount)}` : "Ligada, ainda não usada") : "Desligada", privacyScope: "reusable", clonable: true, clonableReason: "Pode ir em cópias. Dados da empresa são retirados.", origin: "Catálogo de habilidades", ...tenant, usageCount: action.usageCount, updatedAt: action.lastUsedAt?.toISOString() ?? null, status: action.enabled ? "enabled" : "disabled"});
  }
}

export function addFlowsAndIntegrationsNodes(acc: GraphAcc, s: AgentRawSnapshot) {
  const { agent } = s;
  const tenant = { tenantId: agent.tenantId, tenantName: agent.tenantName };
  const actionsByKey = new Map(s.actions.map((a) => [a.key, a]));

  const follow = actionsByKey.get("follow_up");
  if (follow) {
    addItemNode(acc, { id: "item:flows:followup", kind: "item", categoryId: "flows", label: "Mensagens de retorno", subtitle: describeFollowUp(parseFollowUpConfig(follow.config)).slice(0, 64), privacyScope: "reusable", clonable: true, origin: "Fluxo", ...tenant});
    addEdge(acc, { id: "sem:tool-followup", source: "item:tools:follow_up", target: "item:flows:followup", kind: "semantic", label: "aciona" });
  }
  const sched = actionsByKey.get("schedule_meeting");
  if (sched) {
    addItemNode(acc, { id: "item:flows:schedule-reminders", kind: "item", categoryId: "flows", label: "Agenda e lembretes", subtitle: describeSchedule(parseScheduleConfig(sched.config)).slice(0, 64), privacyScope: "reusable", clonable: true, origin: "Agenda", ...tenant});
    addEdge(acc, { id: "sem:tool-schedule", source: "item:tools:schedule_meeting", target: "item:flows:schedule-reminders", kind: "semantic", label: "controla" });
  }
  if (agent.birthdayReminderConfig) {
    const bCfg = parseBirthdayReminderConfig(agent.birthdayReminderConfig);
    addItemNode(acc, { id: "item:flows:birthday", kind: "item", categoryId: "flows", label: "Mensagem de aniversário", subtitle: bCfg.enabled ? `Ligada, sai às ${bCfg.sendTime}` : "Desligada", privacyScope: "reusable", clonable: true, origin: "Automação", ...tenant});
  }
  if (agent.noShowConfig) {
    const nsCfg = recoveryConfig(agent.noShowConfig);
    addItemNode(acc, { id: "item:flows:noshow", kind: "item", categoryId: "flows", label: "Mensagem para quem faltou", subtitle: nsCfg.enabled ? `Ligada, sai ${nsCfg.hours}h depois` : "Desligada", privacyScope: "reusable", clonable: true, origin: "Automação", ...tenant});
  }
  if (s.companyContext.handoffSla) {
    const sla = s.companyContext.handoffSla;
    addItemNode(acc, { id: "item:flows:handoff-sla", kind: "item", categoryId: "flows", label: "Prazo para uma pessoa responder", subtitle: `Avisa em ${sla.alertMinutes} min, cobra em ${sla.escalateMinutes} min`, privacyScope: "company_private", clonable: false, clonableReason: "Combinado interno desta empresa.", origin: "Empresa", ...tenant, updatedAt: sla.updatedAt.toISOString()});
    if (actionsByKey.has("handoff_human")) addEdge(acc, { id: "sem:handoff-sla", source: "item:tools:handoff_human", target: "item:flows:handoff-sla", kind: "semantic", label: "monitora" });
  }
  s.campaigns.slice(0, 5).forEach((camp) => {
    addItemNode(acc, { id: `item:flows:campaign:${camp.id}`, kind: "item", categoryId: "flows", label: `Campanha: ${camp.name}`, subtitle: camp.mergedDocIds.length ? `Trouxe ${camp.mergedDocIds.length} ${camp.mergedDocIds.length === 1 ? "documento" : "documentos"}` : "Campanha vinculada", privacyScope: "company_private", clonable: false, clonableReason: "Campanhas são exclusivas da empresa.", origin: "Campanhas", ...tenant, createdAt: camp.createdAt.toISOString(), entityType: "Campaign", entityId: camp.id});
  });

  addIntegrationItems(acc, s, actionsByKey);
}

function collectConnectors(i: AgentRawSnapshot["integrations"]) {
  const list: Array<{ key: string; label: string; sub: string; updatedAt: Date | null; on: boolean; calendar?: boolean }> = [];
  if (i.google) list.push({ key: "google", label: "Google Agenda", sub: i.google.syncEnabled ? "Sincronizando" : "Pausada", updatedAt: i.google.updatedAt, on: i.google.syncEnabled, calendar: true });
  if (i.clinicorp) list.push({ key: "clinicorp", label: "Clinicorp", sub: i.clinicorp.syncEnabled ? "Agenda integrada" : "Somente leitura", updatedAt: i.clinicorp.lastSyncAt, on: true, calendar: true });
  if (i.icloud) list.push({ key: "icloud", label: "Apple iCloud Agenda", sub: i.icloud.calendarName || "Conectada", updatedAt: i.icloud.lastSyncAt, on: i.icloud.syncEnabled, calendar: true });
  if (i.bitrix) list.push({ key: "bitrix", label: "Bitrix24 CRM", sub: i.bitrix.enabled ? "Sincronizando" : "Desligado", updatedAt: i.bitrix.lastSyncAt, on: i.bitrix.enabled });
  if (i.widgetEnabled) list.push({ key: "widget", label: "Chat do site", sub: "Publicado no site", updatedAt: null, on: true });
  if (i.activeMcpTokens > 0) list.push({ key: "mcp", label: "Assistentes externos (MCP)", sub: `${i.activeMcpTokens} ${i.activeMcpTokens === 1 ? "acesso ativo" : "acessos ativos"}`, updatedAt: null, on: true });
  return list;
}

function addIntegrationItems(acc: GraphAcc, s: AgentRawSnapshot, actionsByKey: Map<string, { enabled: boolean; config: unknown }>) {
  const tenant = { tenantId: s.agent.tenantId, tenantName: s.agent.tenantName };
  const handoff = actionsByKey.get("handoff_human");
  const handoffNotifiesGroup = handoff ? parseHandoffConfig(handoff.config).notifyGroup : false;

  for (const wa of s.integrations.whatsapp) {
    const id = `item:integrations:wa:${wa.id}`;
    addItemNode(acc, { id, kind: "item", categoryId: "integrations", label: wa.provider === "meta" ? "WhatsApp oficial (Meta)" : "WhatsApp por QR code", subtitle: [CONNECTION_STATUS[wa.status] ?? "Sem conexão", wa.unitName].filter(Boolean).join(", "), privacyScope: "company_private", clonable: false, clonableReason: "O número e a conexão são desta empresa.", origin: "WhatsApp", ...tenant, status: wa.status});
    if (handoffNotifiesGroup && wa.provider === "evolution") addEdge(acc, { id: `sem:handoff-wa:${wa.id}`, source: "item:tools:handoff_human", target: id, kind: "semantic", label: "avisa grupo" });
  }

  for (const item of collectConnectors(s.integrations)) {
    const id = `item:integrations:${item.key}`;
    addItemNode(acc, { id, kind: "item", categoryId: "integrations", label: item.label, subtitle: item.sub, privacyScope: "company_private", clonable: false, clonableReason: "A conexão é desta empresa.", origin: "Integração", ...tenant, status: item.on ? "connected" : "paused", updatedAt: item.updatedAt?.toISOString() ?? null});
    if (item.calendar && actionsByKey.has("schedule_meeting")) addEdge(acc, { id: `sem:sched-${item.key}`, source: "item:tools:schedule_meeting", target: id, kind: "semantic", label: "usa a agenda" });
  }
}

export function addKnowledgeAndSourcesNodes(acc: GraphAcc, s: AgentRawSnapshot) {
  const tenant = { tenantId: s.agent.tenantId, tenantName: s.agent.tenantName };
  const gapDocIds = new Set(s.knowledgeGaps.map((g) => g.documentId).filter((id): id is string => Boolean(id)));

  for (const doc of s.documents) {
    const node = documentNode(doc, gapDocIds, tenant);
    addItemNode(acc, node);
    if (doc.fileUrl || doc.fileName) {
      const srcId = `item:sources:file:${doc.id}`;
      addItemNode(acc, { id: srcId, kind: "item", categoryId: "sources", label: doc.fileName || `Arquivo: ${doc.title}`, subtitle: "Arquivo enviado para a base", privacyScope: "company_private", clonable: false, clonableReason: "Arquivo privado enviado pelo cliente.", origin: "Arquivo enviado", ...tenant, createdAt: doc.createdAt.toISOString(), entityType: "KnowledgeDocument", entityId: doc.id});
      addEdge(acc, { id: `sem:src-doc:${doc.id}`, source: srcId, target: node.id, kind: "semantic", label: "gerou" });
    }
  }
  for (const item of s.knowledgeItems) addItemNode(acc, taughtNode(item, tenant));
  for (const src of s.onboardingSources.slice(0, 8)) {
    addItemNode(acc, { id: `item:sources:onboarding:${src.id}`, kind: "item", categoryId: "sources", label: src.name.slice(0, 64), subtitle: "Material do cadastro", privacyScope: "company_private", clonable: false, clonableReason: "Material enviado no cadastro da empresa.", origin: "Cadastro da conta", ...tenant, createdAt: src.createdAt.toISOString(), entityType: "OnboardingSource", entityId: src.id});
  }
}

export function addMemoriesNodes(acc: GraphAcc, s: AgentRawSnapshot) {
  const tenant = { tenantId: s.agent.tenantId, tenantName: s.agent.tenantName };
  if (s.memories.summarizedConversations > 0 || s.memories.totalConversations > 0) {
    addItemNode(acc, { id: "item:memories:summaries", kind: "item", categoryId: "memories", label: "Resumos das conversas", subtitle: `${s.memories.summarizedConversations} de ${s.memories.totalConversations} conversas resumidas`, privacyScope: "company_private", clonable: false, clonableReason: "O que foi dito nas conversas nunca sai desta empresa.", origin: "Conversas reais", ...tenant, usageCount: s.memories.summarizedConversations});
  }
  for (const stat of s.memories.variableUsageByKey.slice(0, 6)) {
    const id = `item:memories:var:${stat.key}`;
    addItemNode(acc, { id, kind: "item", categoryId: "memories", label: `Respostas: ${stat.key}`, subtitle: `Preenchido em ${stat.filledCount} ${stat.filledCount === 1 ? "conversa" : "conversas"}`, privacyScope: "company_private", clonable: false, clonableReason: "As respostas dos contatos nunca são copiadas.", origin: "Conversas", ...tenant, usageCount: stat.filledCount});
    if (acc.nodeIds.has(`item:rules:var:${stat.key}`)) addEdge(acc, { id: `sem:var-mem:${stat.key}`, source: `item:rules:var:${stat.key}`, target: id, kind: "semantic", label: "preenche" });
  }
  if (s.memories.insightsCount > 0) {
    addItemNode(acc, { id: "item:memories:insights", kind: "item", categoryId: "memories", label: "Perfil e interesse dos contatos", subtitle: `${s.memories.insightsCount} ${s.memories.insightsCount === 1 ? "conversa analisada" : "conversas analisadas"}`, privacyScope: "company_private", clonable: false, clonableReason: "Análise feita com contatos desta empresa.", origin: "Análise das conversas", ...tenant, usageCount: s.memories.insightsCount});
  }
}

export function addLearningsNodes(acc: GraphAcc, s: AgentRawSnapshot) {
  const tenant = { tenantId: s.agent.tenantId, tenantName: s.agent.tenantName };
  for (const gap of s.knowledgeGaps) {
    const node = gapNode(gap, tenant);
    addItemNode(acc, node);
    if (gap.documentId && acc.nodeIds.has(`item:knowledge:doc:${gap.documentId}`)) addEdge(acc, { id: `learn:gap-doc:${gap.id}`, source: node.id, target: `item:knowledge:doc:${gap.documentId}`, kind: "learning", label: "respondida em" });
  }
  for (const prop of s.proposals) {
    const node = proposalNode(prop, tenant);
    addItemNode(acc, node);
    if (prop.status === "applied" && acc.nodeIds.has("item:objectives:prompt")) addEdge(acc, { id: `learn:prop-prompt:${prop.id}`, source: node.id, target: "item:objectives:prompt", kind: "learning", label: "ajustou" });
  }
  if (s.satisfaction.total > 0) {
    addItemNode(acc, { id: "item:learnings:satisfaction", kind: "item", categoryId: "learnings", label: `Satisfação: ${s.satisfaction.avgRating?.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) ?? "sem nota"} de 5`, subtitle: `${s.satisfaction.total} ${s.satisfaction.total === 1 ? "avaliação" : "avaliações"}`, privacyScope: "company_private", clonable: false, clonableReason: "Avaliações pertencem aos clientes da empresa.", origin: "Pesquisa pós-atendimento", ...tenant, usageCount: s.satisfaction.total});
  }
}

export function addCompanyEvolutionAndRelationshipNodes(acc: GraphAcc, s: AgentRawSnapshot) {
  const tenant = { tenantId: s.agent.tenantId, tenantName: s.agent.tenantName };
  addItemNode(acc, { id: `item:company:owner:${s.agent.tenantId}`, kind: "item", categoryId: "company_knowledge", label: s.agent.tenantName, subtitle: s.companyContext.profile?.niche || s.agent.tenantSegment || "Empresa vinculada", privacyScope: "company_private", clonable: false, clonableReason: "O perfil da empresa nunca é copiado.", origin: "Perfil da empresa", ...tenant, updatedAt: s.companyContext.profile?.updatedAt.toISOString() ?? null});
  if (s.companyContext.agentProfile) {
    const ap = s.companyContext.agentProfile;
    addItemNode(acc, { id: "item:company:agent-profile", kind: "item", categoryId: "company_knowledge", label: "Ficha da empresa", subtitle: ap.unconfirmedCount > 0 ? `${ap.unconfirmedCount} a confirmar` : "Tudo confirmado", privacyScope: "company_private", clonable: false, clonableReason: "Respostas do cadastro desta empresa.", origin: "Cadastro da conta", ...tenant, updatedAt: ap.updatedAt.toISOString()});
  }
  for (const event of s.auditEvents) addItemNode(acc, auditNode(event, tenant));
  if (s.relationships.clonedFrom) {
    const src = s.relationships.clonedFrom;
    addItemNode(acc, { id: `item:rel:origin:${src.id}`, kind: "item", categoryId: "relationships", label: `Origem: ${src.name}`, subtitle: `Copiado de ${src.tenantName}`, privacyScope: "system_config", clonable: false, clonableReason: "Mostra de onde este agente veio.", origin: "Cópia de agente", tenantId: src.tenantId, tenantName: src.tenantName, entityType: "Agent", entityId: src.id});
  }
  s.relationships.clonesOut.slice(0, 6).forEach((c) => {
    addItemNode(acc, { id: `item:rel:clone:${c.recordId}`, kind: "item", categoryId: "relationships", label: `Cópia: ${c.targetAgentName}`, subtitle: `Para ${c.destinationTenantName}`, privacyScope: "system_config", clonable: false, clonableReason: "Mostra para onde este agente foi copiado.", origin: "Cópia de agente", tenantId: c.destinationTenantId, tenantName: c.destinationTenantName, createdAt: c.createdAt.toISOString(), entityType: "AgentCloneRecord", entityId: c.recordId});
  });
  s.relationships.siblingAgents.slice(0, 5).forEach((sib) => {
    addItemNode(acc, { id: `item:rel:sibling:${sib.id}`, kind: "item", categoryId: "relationships", label: sib.name, subtitle: sib.isPrimary ? "Agente principal da empresa" : "Da mesma empresa", privacyScope: "system_config", clonable: false, clonableReason: "Outro agente da mesma conta.", origin: "Agentes da empresa", ...tenant, entityType: "Agent", entityId: sib.id});
  });
  s.relationships.units.slice(0, 4).forEach((u) => {
    addItemNode(acc, { id: `item:rel:unit:${u.id}`, kind: "item", categoryId: "relationships", label: `Unidade: ${u.name}`, subtitle: u.isPrimary ? "Unidade principal" : "Filial", privacyScope: "company_private", clonable: false, clonableReason: "Estrutura física da empresa.", origin: "Unidades", ...tenant, entityType: "Unit", entityId: u.id});
  });
}
