import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { BCRYPT_COST } from "../src/lib/password";
import { RECESSES_KEY } from "../src/modules/agent-engine/recesses";

const prisma = new PrismaClient();
const DEMO_EMAIL = "lumina@demo.fechai.local";
const BARRA_EMAIL = "barra@demo.fechai.local";
const VELOCE_EMAIL = "veloce@demo.fechai.local";

function daysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000);
}

async function cleanupIfRequested() {
  const existing = await prisma.user.findMany({
    where: { email: { in: [DEMO_EMAIL, BARRA_EMAIL, VELOCE_EMAIL] } },
    select: { tenantId: true },
  });
  const tenantIds = [...new Set(existing.map((u) => u.tenantId).filter((id): id is string => Boolean(id)))];
  if (tenantIds.length === 0) return false;
  if (!process.argv.includes("--reset")) return true;
  await prisma.auditLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  return false;
}

async function main() {
  const alreadySeeded = await cleanupIfRequested();
  if (alreadySeeded) {
    console.log("Agente demo completo já existe. Use --reset para recriar.");
    return;
  }

  const passwordHash = await bcrypt.hash("password123", BCRYPT_COST);

  // 1. Cliente principal: Clínica Lumina Odonto (Odontologia Estética)
  const lumina = await prisma.tenant.create({
    data: {
      name: "Clínica Lumina Odonto",
      planKey: "BUSINESS",
      businessSegment: "Odontologia Estética",
      widgetEnabled: true,
      onboardingCompleted: true,
      onboardingStep: 4,
      createdAt: daysAgo(125),
      users: { create: { email: DEMO_EMAIL, name: "Dra. Helena Vasconcelos", passwordHash, role: "OWNER" } },
    },
  });

  const sofia = await prisma.agent.create({
    data: {
      tenantId: lumina.id,
      name: "Sofia — Concierge IA",
      isPrimary: true,
      enabled: true,
      createdAt: daysAgo(120),
      objective: "Qualificar pacientes interessados em estética dental e implantes, esclarecer dúvidas e agendar avaliação presencial na unidade ideal.",
      systemPrompt:
        "Você é Sofia, concierge digital da Clínica Lumina Odonto.\n"
        + "Atue com acolhimento sofisticado, clareza clínica e foco em agendar a avaliação presencial.\n"
        + "Sempre entenda o procedimento desejado, a cidade do paciente e a urgência antes de propor horários.\n"
        + "Quando o paciente perguntar sobre valores exatos de implante ou lentes, explique a faixa orientativa e convide para a avaliação com escaneamento 3D.",
      personaDraft: {
        agentName: "Sofia",
        businessName: "Clínica Lumina Odonto",
        sector: "Odontologia Estética e Implantodontia",
        tone: "Acolhedor, sofisticado, consultivo e objetivo",
        writingStyle: "Frases curtas em parágrafos leves, no máximo 1 emoji discreto por mensagem",
        offer: "Avaliação estética com escaneamento intraoral 3D e planejamento digital do sorriso",
        objective: "Qualificar o interesse e agendar avaliação presencial nas unidades Jardins ou Moema",
        avoid: [
          "Nunca prometer resultado clínico garantido sem avaliação do especialista",
          "Nunca informar preço fechado de protocolo ou lente sem exame prévio",
          "Nunca solicitar CPF ou dados de cartão pelo WhatsApp",
          "Nunca diagnosticar dor aguda ou prescrever medicação",
          "Nunca comparar diretamente com outras clínicas concorrentes",
          "Nunca enviar áudios com mais de 25 segundos",
        ].join("\n"),
      },
      variableDefinitions: [
        { key: "procedimento", description: "Tratamento principal de interesse (lentes, implante, invisalign, clareamento)" },
        { key: "cidade", description: "Bairro ou cidade onde o paciente reside" },
        { key: "convenio", description: "Se possui plano odontológico ou atendimento particular" },
        { key: "urgencia", description: "Prazo desejado (evento próximo, dor, sem pressa)" },
        { key: "melhor_periodo", description: "Preferência de turno (manhã, tarde ou noite)" },
      ],
      listenAudio: true,
      stopOnEmoji: true,
      speakReplies: true,
      voiceId: "5661bf8cb97740fcb10d2f756abf7779",
      voiceLabel: "Isabela",
      voiceSource: "catalog",
      voiceStyle: "calorosa",
      voicePrompt: "Fale com calma, sorriso na voz e pausas naturais como recepcionista da Clínica Lumina Odonto.",
      speechBlocklist: "R$, CNPJ, www",
      birthdayReminderConfig: {
        enabled: true,
        dayOffset: 0,
        sendTime: "09:30",
        discount: "15% em profilaxia",
        text: "Parabéns pelo seu dia! A Clínica Lumina Odonto separou {{desconto}} especial para você.",
        metaTemplate: { name: "lumina_aniversario_vip", language: "pt_BR" },
        metaConsentConfirmed: true,
        metaParameters: ["nome"],
      },
      noShowConfig: {
        enabled: true,
        hours: 2,
        ask: true,
        offer: true,
        text: "Notamos que você não conseguiu comparecer hoje na Clínica Lumina Odonto. Quer remarcar seu horário?",
        channel: { enabled: false, dayOffset: 0, sendTime: "09:00", discount: "", text: "", metaTemplate: null, metaConsentConfirmed: false, metaParameters: [] },
      },
    },
  });

  const sofiaPosVenda = await prisma.agent.create({
    data: {
      tenantId: lumina.id,
      name: "Sofia — Pós-venda",
      isPrimary: false,
      enabled: true,
      createdAt: daysAgo(45),
      objective: "Acompanhar pacientes após procedimentos estéticos, tirar dúvidas de cuidados pós-operatórios e coletar avaliações.",
      systemPrompt: "Você é Sofia do pós-venda da Clínica Lumina Odonto. Acompanhe a recuperação com empatia e acione a equipe clínica se houver relato de dor forte.",
      personaDraft: { agentName: "Sofia Pós-venda", businessName: "Clínica Lumina Odonto", sector: "Odontologia Estética", tone: "Atencioso e tranquilizador" },
      actions: {
        create: [
          { tenantId: lumina.id, key: "handoff_human", enabled: true, usageCount: 7, lastUsedAt: daysAgo(1) },
          { tenantId: lumina.id, key: "follow_up", enabled: true, usageCount: 12, lastUsedAt: daysAgo(2) },
        ],
      },
    },
  });

  // Unidades e WhatsApp
  const unitJardins = await prisma.unit.create({
    data: { tenantId: lumina.id, name: "Unidade Jardins", isPrimary: true, active: true, agentId: sofia.id },
  });
  const unitMoema = await prisma.unit.create({
    data: { tenantId: lumina.id, name: "Unidade Moema", isPrimary: false, active: true, agentId: sofia.id },
  });

  await prisma.whatsappInstance.createMany({
    data: [
      { tenantId: lumina.id, unitId: unitJardins.id, provider: "meta", status: "connected", agentReplies: true },
      { tenantId: lumina.id, unitId: unitMoema.id, provider: "evolution", status: "connected", agentReplies: true },
    ],
  });

  // Ações (ferramentas + recessos)
  await prisma.tenantAction.createMany({
    data: [
      {
        tenantId: lumina.id, agentId: sofia.id, key: "schedule_meeting", enabled: true, usageCount: 47, lastUsedAt: daysAgo(0),
        config: {
          durationMinutes: 45, timezone: "America/Sao_Paulo", workdays: [1, 2, 3, 4, 5, 6],
          startTime: "08:30", endTime: "19:30", location: "Alameda Lorena, 1420 — Jardins, São Paulo",
          minNoticeHours: 2, allowCancellation: true, allowRescheduling: true, recognizeExisting: true,
          blockedDates: ["2026-12-25", "2027-01-01"],
          reminderEnabled: true, reminderAudience: "all",
          reminders: [{ minutesBefore: 1440, template: "Olá {{nome}}, lembrando sua avaliação amanhã na Clínica Lumina Odonto!" }, { minutesBefore: 120, template: "Nos vemos em 2 horas!" }],
        },
      },
      {
        tenantId: lumina.id, agentId: sofia.id, key: "follow_up", enabled: true, usageCount: 31, lastUsedAt: daysAgo(1),
        config: {
          noReply: {
            enabled: true,
            steps: [
              { delayMinutes: 45, message: "Oi! Conseguiu ver nossa última mensagem sobre a avaliação na Clínica Lumina Odonto?" },
              { delayMinutes: 1440, message: "Separei horários de amanhã para o escaneamento 3D. Prefere manhã ou tarde?" },
              { delayMinutes: 4320, message: "Se quiser retomar seu planejamento do sorriso em outro momento, fico por aqui!" },
            ],
          },
          declined: { enabled: true, steps: [{ delayMinutes: 10080, message: "Passando para lembrar que quando fizer sentido retomar o cuidado do seu sorriso, é só chamar." }] },
          window: { startHour: 8, endHour: 20 },
        },
      },
      {
        tenantId: lumina.id, agentId: sofia.id, key: "handoff_human", enabled: true, usageCount: 19, lastUsedAt: daysAgo(1),
        config: {
          notifyGroup: true, groupId: "120363998877@g.us", groupName: "Recepção Lumina Jardins",
          groupReason: "Paciente pediu negociação especial ou atendimento clínico urgente na Clínica Lumina Odonto.",
          whileWaiting: "Já acionei nossa coordenadora de atendimento para continuar com você agora mesmo.",
        },
      },
      { tenantId: lumina.id, agentId: sofia.id, key: "disqualify_lead", enabled: true, usageCount: 8, lastUsedAt: daysAgo(3) },
      {
        tenantId: lumina.id, agentId: sofia.id, key: RECESSES_KEY, enabled: true,
        config: { items: [{ id: "rec-demo-1", name: "Recesso de Fim de Ano", startsOn: "2026-12-24", endsOn: "2027-01-03", notice: "Retornamos dia 04/01.", canceled: false }] },
      },
    ],
  });

  // Contexto da empresa e integrações
  await prisma.tenantProfile.create({
    data: {
      tenantId: lumina.id, tradeName: "Clínica Lumina Odonto", niche: "Odontologia Estética",
      specialties: ["Lentes de Contato Dental", "Implantes Guiados", "Invisalign", "Clareamento a Laser"],
      serviceModel: "Presencial em 2 unidades com avaliação 3D", unitCount: 2,
    },
  });
  await prisma.tenantServiceArea.create({
    data: { tenantId: lumina.id, baseCity: "São Paulo", cities: ["São Paulo", "Barueri", "Santana de Parnaíba", "São Caetano do Sul", "Santo André"] },
  });
  await prisma.handoffSlaSettings.create({
    data: { tenantId: lumina.id, alertMinutes: 10, escalateMinutes: 30, autoReturnHours: 4, businessHoursOnly: true, escalateByEmail: true },
  });
  await prisma.satisfactionSurveySettings.create({
    data: { tenantId: lumina.id, enabled: true, delayMinutes: 120, windowStartHour: 8, windowEndHour: 20 },
  });
  await prisma.agentProfile.create({
    data: {
      tenantId: lumina.id, agentName: "Sofia", tone: "Acolhedor e consultivo", canQuotePrice: "Faixa orientativa apenas",
      goal: "Agendar avaliação presencial com escaneamento 3D", version: 4, unconfirmed: ["estacionamento"], manual: ["tone", "canQuotePrice"],
    },
  });
  await prisma.agentProfileChange.createMany({
    data: [
      { tenantId: lumina.id, field: "tone", origin: "chat", confirmed: true, createdAt: daysAgo(90) },
      { tenantId: lumina.id, field: "canQuotePrice", origin: "form", confirmed: true, createdAt: daysAgo(40) },
      { tenantId: lumina.id, field: "businessHours", origin: "fonte", confirmed: true, createdAt: daysAgo(15) },
    ],
  });

  // Fontes de onboarding
  const session = await prisma.onboardingSession.create({
    data: { tenantId: lumina.id, userId: "demo-user", niche: "Odontologia Estética", status: "ativo", progress: 100, completedAt: daysAgo(118) },
  });
  await prisma.onboardingSource.createMany({
    data: [
      { tenantId: lumina.id, sessionId: session.id, kind: "site", name: "https://clinicalumina.exemplo.com.br", status: "lido", createdAt: daysAgo(119) },
      { tenantId: lumina.id, sessionId: session.id, kind: "pdf", name: "manual-atendimento-lumina.pdf", status: "lido", createdAt: daysAgo(115) },
      { tenantId: lumina.id, sessionId: session.id, kind: "imagem", name: "horarios-unidades-jardins-moema.png", status: "lido", createdAt: daysAgo(80) },
    ],
  });

  // Base de conhecimento (3 reutilizáveis + 2 exclusivos/arquivo + 1 derivado de KnowledgeGap)
  const doc1 = await prisma.knowledgeDocument.create({
    data: {
      tenantId: lumina.id, agentId: sofia.id, title: "Roteiro genérico de acolhimento odontológico",
      content: "Saudação empática, descoberta do objetivo estético, explicação sobre avaliação diagnóstica sem promessa clínica e condução para agendamento.",
      status: "ready", reusable: true, sourceKind: "manual", retrievalCount: 44, lastRetrievedAt: daysAgo(0), createdAt: daysAgo(110),
      chunks: { create: [{ tenantId: lumina.id, agentId: sofia.id, content: "Saudação empática e descoberta do objetivo estético." }, { tenantId: lumina.id, agentId: sofia.id, content: "Condução consultiva para avaliação presencial." }] },
    },
  });
  await prisma.knowledgeDocument.create({
    data: {
      tenantId: lumina.id, agentId: sofia.id, title: "Guia reutilizável — Dúvidas frequentes sobre lentes e clareamento",
      content: "Diferença entre resina e porcelana, cuidados gerais pós-clareamento, duração média do planejamento digital e importância da avaliação inicial.",
      status: "ready", reusable: true, sourceKind: "manual", retrievalCount: 31, lastRetrievedAt: daysAgo(1), createdAt: daysAgo(95),
      chunks: { create: [{ tenantId: lumina.id, agentId: sofia.id, content: "Diferença técnica entre facetas em resina e lentes em porcelana." }, { tenantId: lumina.id, agentId: sofia.id, content: "Cuidados de manutenção após clareamento dental." }] },
    },
  });
  await prisma.knowledgeDocument.create({
    data: {
      tenantId: lumina.id, agentId: sofia.id, title: "Playbook genérico de contorno de objeção de preço",
      content: "Quando o paciente pedir preço antes da avaliação, valorize o diagnóstico personalizado, explique os fatores que variam e convide para avaliação.",
      status: "ready", reusable: true, sourceKind: "manual", retrievalCount: 22, lastRetrievedAt: daysAgo(1), createdAt: daysAgo(70),
      chunks: { create: [{ tenantId: lumina.id, agentId: sofia.id, content: "Contorno consultivo de objeção de valor antes da avaliação." }] },
    },
  });
  await prisma.knowledgeDocument.create({
    data: {
      tenantId: lumina.id, agentId: sofia.id, title: "Tabela confidencial e parcelamento Lumina 2026",
      content: "Valores internos das unidades Jardins e Moema, condições de parcelamento próprio e comissões internas. Documento estritamente privado.",
      status: "ready", reusable: false, sourceKind: "manual", fileUrl: "https://storage.local/privado/tabela-lumina-2026.pdf", fileName: "tabela-lumina-2026.pdf",
      retrievalCount: 15, lastRetrievedAt: daysAgo(2), createdAt: daysAgo(60),
      chunks: { create: [{ tenantId: lumina.id, agentId: sofia.id, content: "Condições comerciais exclusivas da Clínica Lumina." }] },
    },
  });
  await prisma.knowledgeDocument.create({
    data: {
      tenantId: lumina.id, agentId: sofia.id, title: "Protocolo interno da equipe clínica — Jardins e Moema",
      content: "Escala nominal dos especialistas da clínica, salas de tomografia e fluxo interno de liberação cirúrgica.",
      status: "ready", reusable: false, sourceKind: "manual", retrievalCount: 9, lastRetrievedAt: daysAgo(4), createdAt: daysAgo(50),
      chunks: { create: [{ tenantId: lumina.id, agentId: sofia.id, content: "Fluxo interno das salas clínicas da Lumina." }] },
    },
  });
  const docGap = await prisma.knowledgeDocument.create({
    data: {
      tenantId: lumina.id, agentId: sofia.id, title: "Pergunta respondida: convênio SulAmérica e reembolso",
      content: "Atendemos na modalidade particular com emissão completa de nota fiscal e laudo técnico para solicitação de reembolso junto ao convênio SulAmérica.",
      status: "ready", reusable: false, sourceKind: "knowledge_gap", retrievalCount: 18, lastRetrievedAt: daysAgo(1), createdAt: daysAgo(25),
      chunks: { create: [{ tenantId: lumina.id, agentId: sofia.id, content: "Política de reembolso assistido para pacientes SulAmérica." }] },
    },
  });

  await prisma.knowledgeItem.createMany({
    data: [
      { tenantId: lumina.id, question: "Tem estacionamento conveniado na Unidade Jardins?", answer: "Sim, valet gratuito na porta por 2 horas para pacientes em avaliação.", origin: "manual", active: true, createdAt: daysAgo(85) },
      { tenantId: lumina.id, question: "Quanto tempo dura a primeira avaliação?", answer: "Cerca de 45 minutos incluindo escaneamento digital 3D e conversa com o especialista.", origin: "manual", active: true, createdAt: daysAgo(65) },
    ],
  });

  // Lacunas de conhecimento (aprendizados consolidados + abertos)
  await prisma.knowledgeGap.createMany({
    data: [
      {
        tenantId: lumina.id, agentId: sofia.id, question: "Vocês aceitam convênio SulAmérica ou fazem reembolso?", normalized: "aceitam convenio sulamerica reembolso",
        status: "answered", askedCount: 9, answer: "Atendemos particular com documentação completa para reembolso assistido.",
        answeredByRole: "clinic", answeredByLabel: "Dra. Helena", documentId: docGap.id, firstAskedAt: daysAgo(30), answeredAt: daysAgo(25),
      },
      {
        tenantId: lumina.id, agentId: sofia.id, question: "É possível fazer clareamento antes de colocar lentes?", normalized: "fazer clareamento antes lentes",
        status: "answered", askedCount: 6, answer: "Sim, frequentemente o especialista indica clareamento prévio para harmonizar o tom base.",
        answeredByRole: "mavellium", answeredByLabel: "Curadoria IA", firstAskedAt: daysAgo(55), answeredAt: daysAgo(52),
      },
      {
        tenantId: lumina.id, agentId: sofia.id, question: "Atendem aos sábados de manhã em Moema?", normalized: "atendem sabados manha moema",
        status: "answered", askedCount: 5, answer: "Sim, sábados das 8h30 às 13h na Unidade Moema mediante agendamento.",
        answeredByRole: "clinic", answeredByLabel: "Recepção Moema", firstAskedAt: daysAgo(18), answeredAt: daysAgo(16),
      },
      {
        tenantId: lumina.id, agentId: sofia.id, question: "Fazem sedação consciente com óxido nitroso para implante?", normalized: "sedacao consciente oxido nitroso implante",
        status: "open", askedCount: 4, firstAskedAt: daysAgo(5),
      },
      {
        tenantId: lumina.id, agentId: sofia.id, question: "Parcelam Invisalign em até 18x no boleto?", normalized: "parcelam invisalign 18x boleto",
        status: "open", askedCount: 3, firstAskedAt: daysAgo(2),
      },
    ],
  });

  // Propostas MCP
  await prisma.agentChangeProposal.createMany({
    data: [
      {
        tenantId: lumina.id, agentId: sofia.id, tokenId: "tok-demo-1", status: "applied",
        reason: "Reduzir objeção inicial explicando o escaneamento 3D logo na segunda resposta.",
        before: { tone: "Formal" }, after: { tone: "Acolhedor, sofisticado, consultivo e objetivo" },
        baseHash: "hash-demo-1", createdAt: daysAgo(35), expiresAt: daysAgo(28),
        decidedByEmail: "superadmin@saas.local", decidedAt: daysAgo(34), appliedAt: daysAgo(34),
      },
      {
        tenantId: lumina.id, agentId: sofia.id, tokenId: "tok-demo-1", status: "pending",
        reason: "Sugerir unidade mais próxima assim que o paciente mencionar o bairro.",
        before: { objective: "Agendar avaliação" }, after: { objective: "Agendar na unidade mais próxima" },
        baseHash: "hash-demo-2", createdAt: daysAgo(3), expiresAt: daysAgo(-4),
      },
    ],
  });

  // Campanhas
  await prisma.campaign.createMany({
    data: [
      { tenantId: lumina.id, agentId: sofia.id, baseAgentId: sofia.id, name: "Semana do Sorriso 3D", objective: "Captação de avaliações para lentes em porcelana", mergedDocIds: [doc1.id], startsAt: daysAgo(40), endsAt: daysAgo(10), createdAt: daysAgo(42) },
      { tenantId: lumina.id, agentId: sofia.id, baseAgentId: sofia.id, name: "Campanha Implantes Guiados", objective: "Qualificação para reabilitação oral", mergedDocIds: [], startsAt: daysAgo(12), endsAt: daysAgo(-18), createdAt: daysAgo(14) },
    ],
  });

  // Conversas, Memórias, Insights e Satisfação (dados fictícios LGPD-safe)
  const samples = [
    { name: "Marina Costa", phone: "5511988010001", proc: "Lentes de Contato Dental", city: "São Paulo", conv: "Particular", q: "valor_lentes", loss: null, rating: 5, praise: ["Agilidade", "Clareza"], imp: [] },
    { name: "Rafael Nogueira", phone: "5511988010002", proc: "Implante Guiado", city: "São Paulo", conv: "SulAmérica (reembolso)", q: "convenio_reembolso", loss: null, rating: 5, praise: ["Acolhimento", "Agilidade"], imp: [] },
    { name: "Camila Ferreira", phone: "5511988010003", proc: "Invisalign", city: "Barueri", conv: "Particular", q: "tempo_tratamento", loss: null, rating: 5, praise: ["Clareza"], imp: [] },
    { name: "Thiago Mendes", phone: "5511988010004", proc: "Lentes de Contato Dental", city: "Santo André", conv: "Particular", q: "valor_lentes", loss: "distancia", rating: 4, praise: ["Educação"], imp: ["Horário noturno"] },
    { name: "Beatriz Alves", phone: "5511988010005", proc: "Clareamento a Laser", city: "São Paulo", conv: "Particular", q: "duracao_clareamento", loss: null, rating: 5, praise: ["Rapidez no agendamento"], imp: [] },
    { name: "Eduardo Lima", phone: "5511988010006", proc: "Implante Guiado", city: "São Caetano do Sul", conv: "Bradesco (reembolso)", q: "sedacao_implante", loss: "agenda_sabado", rating: 5, praise: ["Acolhimento"], imp: ["Mais vagas sábado"] },
  ];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const lead = await prisma.lead.create({
      data: { tenantId: lumina.id, name: s.name, phone: s.phone, createdAt: daysAgo(28 - i * 4) },
    });
    const conv = await prisma.conversation.create({
      data: {
        tenantId: lumina.id, agentId: sofia.id, leadId: lead.id, isTest: false,
        summary: `Paciente interessado em ${s.proc}, morador de ${s.city}, esclareceu dúvidas iniciais e avançou para proposta de avaliação 3D.`,
        variables: { procedimento: s.proc, cidade: s.city, convenio: s.conv, urgencia: i % 2 === 0 ? "Este mês" : "Sem pressa" },
        editedVariables: i === 0 ? ["procedimento"] : [],
        updatedAt: daysAgo(28 - i * 4),
      },
    });
    await prisma.conversationInsight.create({
      data: {
        tenantId: lumina.id, conversationId: conv.id, procedure: s.proc, city: s.city,
        cityKey: s.city.toLowerCase(), firstQuestionKey: s.q, firstQuestionText: s.q,
        lossReasonKey: s.loss, lossReasonText: s.loss, createdAt: daysAgo(28 - i * 4),
      },
    });
    await prisma.satisfactionSurvey.create({
      data: {
        tenantId: lumina.id, conversationId: conv.id, agentId: sofia.id, provider: "meta", isTest: false,
        status: "rated", rating: s.rating, ratedAt: daysAgo(26 - i * 4),
        praiseTopics: s.praise, topics: s.imp,
        comment: `Atendimento muito claro sobre ${s.proc}.`,
      },
    });
  }

  // Histórico de evolução (AuditLogs distribuídos nos últimos 4 meses)
  await prisma.auditLog.createMany({
    data: [
      { kind: "change", tenantId: lumina.id, tenantName: lumina.name, event: "agent.created", actorEmail: DEMO_EMAIL, actorRole: "OWNER", targetType: "Agent", targetId: sofia.id, targetLabel: sofia.name, createdAt: daysAgo(120) },
      { kind: "change", tenantId: lumina.id, tenantName: lumina.name, event: "knowledge.document_added", actorEmail: DEMO_EMAIL, actorRole: "OWNER", targetType: "Agent", targetId: sofia.id, targetLabel: "Roteiro genérico", createdAt: daysAgo(110) },
      { kind: "change", tenantId: lumina.id, tenantName: lumina.name, event: "agent.prompt_updated", actorEmail: DEMO_EMAIL, actorRole: "OWNER", targetType: "Agent", targetId: sofia.id, targetLabel: sofia.name, createdAt: daysAgo(88) },
      { kind: "change", tenantId: lumina.id, tenantName: lumina.name, event: "agent.action_toggled", actorEmail: DEMO_EMAIL, actorRole: "OWNER", targetType: "Agent", targetId: sofia.id, targetLabel: "follow_up", createdAt: daysAgo(62) },
      { kind: "change", tenantId: lumina.id, tenantName: lumina.name, event: "agent.prompt_updated", actorEmail: "superadmin@saas.local", actorRole: "SUPERADMIN", targetType: "Agent", targetId: sofia.id, targetLabel: "Proposta MCP aplicada", createdAt: daysAgo(34) },
      { kind: "change", tenantId: lumina.id, tenantName: lumina.name, event: "knowledge.document_added", actorEmail: DEMO_EMAIL, actorRole: "OWNER", targetType: "Agent", targetId: sofia.id, targetLabel: "Reembolso SulAmérica", createdAt: daysAgo(25) },
      { kind: "change", tenantId: lumina.id, tenantName: lumina.name, event: "agent.voice_configured", actorEmail: DEMO_EMAIL, actorRole: "OWNER", targetType: "Agent", targetId: sofia.id, targetLabel: "Voz Isabela (catálogo)", createdAt: daysAgo(12) },
      { kind: "change", tenantId: lumina.id, tenantName: lumina.name, event: "admin.agent_replicated", actorEmail: "superadmin@saas.local", actorRole: "SUPERADMIN", targetType: "Agent", targetId: sofia.id, targetLabel: "Clonado para Instituto Lumina Barra", createdAt: daysAgo(6) },
    ],
  });

  // 2. Cliente vinculado (destino de clonagem): Instituto Lumina Barra (mesmo segmento)
  const barra = await prisma.tenant.create({
    data: {
      name: "Instituto Lumina Barra",
      planKey: "PRO",
      businessSegment: "Odontologia Estética",
      onboardingCompleted: true,
      onboardingStep: 4,
      createdAt: daysAgo(20),
      users: { create: { email: BARRA_EMAIL, name: "Dr. Lucas Andrade", passwordHash, role: "OWNER" } },
    },
  });

  const sofiaBarra = await prisma.agent.create({
    data: {
      tenantId: barra.id,
      name: "Sofia Barra",
      isPrimary: true,
      enabled: true,
      clonedFromAgentId: sofia.id,
      createdAt: daysAgo(6),
      objective: "Qualificar pacientes da Barra da Tijuca e agendar avaliação estética presencial.",
      systemPrompt: "Você é Sofia, concierge digital do Instituto Lumina Barra. Atue com acolhimento sofisticado e foco no agendamento presencial.",
      personaDraft: { agentName: "Sofia Barra", businessName: "Instituto Lumina Barra", sector: "Odontologia Estética", tone: "Acolhedor, sofisticado, consultivo e objetivo" },
      actions: {
        create: [
          { tenantId: barra.id, key: "schedule_meeting", enabled: true, usageCount: 11, lastUsedAt: daysAgo(1) },
          { tenantId: barra.id, key: "follow_up", enabled: true, usageCount: 6, lastUsedAt: daysAgo(2) },
          { tenantId: barra.id, key: "handoff_human", enabled: true, usageCount: 3, lastUsedAt: daysAgo(2) },
        ],
      },
      knowledgeDocs: {
        create: [
          { tenantId: barra.id, title: "Roteiro genérico de acolhimento odontológico", content: "Saudação empática e condução consultiva.", status: "ready", reusable: true, sourceKind: "clone", retrievalCount: 8, createdAt: daysAgo(6) },
        ],
      },
    },
  });

  await prisma.agentCloneRecord.create({
    data: {
      tenantId: barra.id,
      sourceTenantId: lumina.id,
      sourceTenantName: lumina.name,
      sourceAgentId: sofia.id,
      sourceAgentName: sofia.name,
      targetAgentId: sofiaBarra.id,
      targetAgentName: sofiaBarra.name,
      selectedCategories: ["identity", "personality", "prompts", "rules", "voice", "flows", "tools", "knowledge"],
      selectedSummary: { documentsCloned: 1, variablesCloned: 5, sanitizedFields: ["Nome comercial da empresa de origem substituído", "Grupo interno do WhatsApp removido do transbordo"] },
      blockedSummary: { rejectedDocuments: 3, alwaysBlocked: ["conversations", "leads", "memories", "learnings", "credentials", "appointments"] },
      warnings: [],
      actorEmail: "superadmin@saas.local",
      createdAt: daysAgo(6),
    },
  });

  // 3. Cliente de outro segmento para validar filtro por segmento
  const veloce = await prisma.tenant.create({
    data: {
      name: "Veloce Imóveis Prime",
      planKey: "PRO",
      businessSegment: "Imobiliária de Alto Padrão",
      onboardingCompleted: true,
      onboardingStep: 4,
      createdAt: daysAgo(35),
      users: { create: { email: VELOCE_EMAIL, name: "Marcelo Rezende", passwordHash, role: "OWNER" } },
    },
  });

  await prisma.agent.create({
    data: {
      tenantId: veloce.id,
      name: "Lucas — Consultor Imobiliário",
      isPrimary: true,
      enabled: true,
      createdAt: daysAgo(32),
      objective: "Qualificar compradores de imóveis de alto padrão, mapear região/metragem e agendar visitas com corretores especialistas.",
      systemPrompt: "Você é Lucas, consultor digital da Veloce Imóveis Prime. Qualifique perfil de compra, bairro desejado e faixa de investimento com discrição.",
      personaDraft: { agentName: "Lucas", businessName: "Veloce Imóveis Prime", sector: "Imobiliária de Alto Padrão", tone: "Consultivo, executivo e discreto" },
      actions: {
        create: [
          { tenantId: veloce.id, key: "schedule_meeting", enabled: true, usageCount: 16, lastUsedAt: daysAgo(1) },
          { tenantId: veloce.id, key: "handoff_human", enabled: true, usageCount: 9, lastUsedAt: daysAgo(2) },
        ],
      },
      knowledgeDocs: {
        create: [
          { tenantId: veloce.id, title: "Roteiro de qualificação de imóveis alto padrão", content: "Perguntas-chave de perfil familiar, metragem e prazo de mudança.", status: "ready", reusable: true, sourceKind: "manual", retrievalCount: 14, createdAt: daysAgo(30) },
        ],
      },
    },
  });

  console.log("Seed demo concluído com sucesso:", {
    luminaTenantId: lumina.id,
    sofiaAgentId: sofia.id,
    sofiaPosVendaId: sofiaPosVenda.id,
    sofiaBarraId: sofiaBarra.id,
    veloceTenantId: veloce.id,
  });
}

main()
  .catch((err) => {
    console.error("Erro no seed demo:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
