/**
 * Catálogo de eventos auditáveis.
 *
 * Fonte única: a chave é o que vai para o banco, e o rótulo é o que a tela
 * mostra. Sem isto, o mesmo evento apareceria escrito de três jeitos (o texto
 * do log, o texto do filtro, o texto do detalhe) e o filtro por evento seria
 * uma lista digitada à mão que envelhece sozinha.
 *
 * `revertible` é a fonte da verdade para o botão de desfazer — a tela consulta
 * daqui e `revertAuditLog` confirma de novo no servidor.
 */

/** Natureza do evento. Decide como reverter e como a tela o pinta. */
export type AuditKind = "create" | "update" | "delete" | "auth" | "access";

export type AuditEventDef = {
  /** Frase curta em pt-BR, no passado. Aparece na linha do log. */
  label: string;
  kind: AuditKind;
  /** Agrupador para o filtro da tela. */
  group: AuditGroup;
  /**
   * Aceita desfazer. Só `update` e `delete` podem ser true: um login não tem
   * o que regravar, e "create" se desfaz excluindo — o que seria destrutivo
   * disfarçado de undo.
   */
  revertible?: boolean;
};

export const AUDIT_GROUPS = {
  auth: "Acesso",
  conta: "Conta",
  agente: "Agente",
  conhecimento: "Base de conhecimento",
  contatos: "Contatos",
  campanhas: "Campanhas",
  crm: "CRM e transbordo",
  equipe: "Equipe",
  integracoes: "Integrações",
  admin: "Admin",
} as const;

export type AuditGroup = keyof typeof AUDIT_GROUPS;

/**
 * Os eventos. A chave é `dominio.acao` e nunca muda depois de gravada em
 * produção — renomear uma chave órfã as linhas antigas, que passariam a
 * aparecer como evento desconhecido.
 */
export const AUDIT_EVENTS = {
  "scheduling.qr_risk_accepted": { label: "Aceitou os riscos das confirmações pela Evolution", kind: "update", group: "integracoes" },
  "report.monthly_saved": { label: "Revisou as premissas do ROI mensal", kind: "update", group: "admin" },
  "report.lead_value_saved": { label: "Definiu ou corrigiu o valor do lead", kind: "update", group: "conta" },
  "report.monthly_finalized": { label: "Fechou o relatório mensal", kind: "update", group: "admin" },
  "report.monthly_reopened": { label: "Reabriu o relatório mensal", kind: "update", group: "admin" },
  "report.monthly_delivered": { label: "Registrou envio ou reunião do relatório", kind: "update", group: "admin" },
  "report.monthly_pendency_updated": { label: "Atualizou uma pendência do relatório mensal", kind: "update", group: "admin" },
  "report.monthly_pendencies_requested": { label: "Registrou a solicitação de pendências à clínica", kind: "update", group: "admin" },
  // ── acesso ────────────────────────────────────────────────────────────
  "auth.login": { label: "Entrou na conta", kind: "auth", group: "auth" },
  "auth.login_failed": { label: "Falha ao entrar", kind: "auth", group: "auth" },
  "auth.logout": { label: "Saiu da conta", kind: "auth", group: "auth" },
  "auth.password_changed": { label: "Trocou a senha", kind: "update", group: "auth" },
  "auth.password_reset": { label: "Redefiniu a senha por e-mail", kind: "update", group: "auth" },
  "auth.google_linked": { label: "Vinculou a conta Google", kind: "update", group: "auth" },
  "auth.sessions_revoked": { label: "Saiu de todos os dispositivos", kind: "auth", group: "auth" },
  "auth.totp_enabled": { label: "Ativou a verificação em duas etapas", kind: "auth", group: "auth" },
  "auth.totp_disabled": { label: "Desativou a verificação em duas etapas", kind: "auth", group: "auth" },
  "tenant.totp_policy_changed": { label: "Alterou a exigência de duas etapas para a equipe", kind: "update", group: "auth" },

  // ── equipe (SEG-06): convites, papéis e acesso de cada pessoa ─────────
  "team.invited": { label: "Convidou uma pessoa para a equipe", kind: "create", group: "equipe" },
  "team.invite_resent": { label: "Reenviou um convite da equipe", kind: "update", group: "equipe" },
  "team.invite_revoked": { label: "Cancelou um convite da equipe", kind: "update", group: "equipe" },
  "team.invite_accepted": { label: "Aceitou o convite e entrou na equipe", kind: "create", group: "equipe" },
  "team.member_added": { label: "Adicionou um usuário à equipe", kind: "create", group: "equipe" },
  "team.member_updated": { label: "Editou os dados de uma pessoa da equipe", kind: "update", group: "equipe" },
  "team.member_deleted": { label: "Excluiu um usuário da equipe", kind: "delete", group: "equipe" },
  "team.permissions_changed": { label: "Mudou as permissões extras de uma pessoa", kind: "update", group: "equipe" },
  "team.role_changed": { label: "Mudou o cargo de uma pessoa da equipe", kind: "update", group: "equipe" },
  "team.deactivated": { label: "Desativou o acesso de uma pessoa da equipe", kind: "update", group: "equipe" },
  "team.reactivated": { label: "Reativou o acesso de uma pessoa da equipe", kind: "update", group: "equipe" },
  "team.units_changed": { label: "Mudou as unidades de uma pessoa da equipe", kind: "update", group: "equipe" },

  // ── unidades (SEG-07): filiais da conta ───────────────────────────────
  "unit.created": { label: "Criou uma unidade", kind: "create", group: "equipe" },
  "unit.updated": { label: "Editou uma unidade", kind: "update", group: "equipe" },
  "unit.deactivated": { label: "Desativou uma unidade", kind: "update", group: "equipe" },
  "unit.reactivated": { label: "Reativou uma unidade", kind: "update", group: "equipe" },

  // ── conversa (SEG-08): o envio fica com autor, nunca com o texto ──────
  "conversation.message_sent": { label: "Enviou uma mensagem a um contato", kind: "create", group: "contatos" },
  "contacts.privacy_export_requested": { label: "Solicitou a exportação de dados de um contato", kind: "access", group: "contatos" },
  "privacy.contact_erasure_requested": { label: "Registrou pedido de eliminação de dados de um contato", kind: "create", group: "contatos" },
  "privacy.contact_erasure_reviewed": { label: "Registrou decisão sobre pedido de eliminação", kind: "update", group: "contatos" },
  "privacy.contact_erased": { label: "Eliminou os dados locais de um contato", kind: "delete", group: "contatos" },
  "privacy.erasure_delivery": { label: "Conferiu a remoção em serviços externos", kind: "update", group: "contatos" },
  "privacy.retention_policy_saved": { label: "Alterou prazos da simulação de retenção", kind: "update", group: "conta" },
  "privacy.retention_preview_completed": { label: "Executou a simulação diária de retenção", kind: "access", group: "conta" },
  "privacy.retention_purged": { label: "Aplicou a retenção de dados", kind: "delete", group: "conta" },
  "privacy.retention_audio_started": { label: "Iniciou a revisão de áudios vencidos", kind: "access", group: "conta" },
  "privacy.login_attempts_purged": { label: "Aplicou a retenção de tentativas de login", kind: "delete", group: "admin" },

  // ── conta (o cliente mexendo na própria conta) ────────────────────────
  "account.created": { label: "Conta criada", kind: "create", group: "conta" },
  "account.profile_updated": {
    label: "Atualizou os dados do perfil",
    kind: "update",
    group: "conta",
    revertible: true,
  },
  "account.avatar_updated": { label: "Mudou a foto do perfil", kind: "update", group: "conta" },
  "account.roles_updated": {
    label: "Mudou os papéis da conta",
    kind: "update",
    group: "conta",
    revertible: true,
  },
  "account.service_area_updated": {
    label: "Atualizou a área de atendimento",
    kind: "update",
    group: "conta",
  },
  "account.onboarding_completed": {
    label: "Concluiu o onboarding",
    kind: "update",
    group: "conta",
  },
  // WhatsApp pessoal de quem é da equipe (CRM-05). Sem o número no registro.
  "account.whatsapp_link_started": { label: "Pediu para ligar o próprio WhatsApp", kind: "update", group: "conta" },
  "account.whatsapp_verified": { label: "Confirmou o próprio WhatsApp", kind: "update", group: "conta" },
  "account.whatsapp_removed": { label: "Desligou o próprio WhatsApp", kind: "update", group: "conta" },

  // ── CRM e transbordo (CRM-11) ───────────────────────────────────────────
  // Gravados por `crm/trail.ts`, sempre com o lead como alvo. O meta leva via,
  // tempos e ids; nunca texto de mensagem nem telefone completo.
  "crm.stage_changed": { label: "Moveu um lead de etapa", kind: "update", group: "crm" },
  "crm.lost_reason_set": { label: "Marcou um lead como perdido, com o motivo", kind: "update", group: "crm" },
  "crm.tag_changed": { label: "Alterou as etiquetas de um lead", kind: "update", group: "crm" },
  "crm.task_changed": { label: "Criou ou concluiu uma tarefa de um lead", kind: "update", group: "crm" },
  "crm.contact_edited": { label: "Editou os dados de um contato", kind: "update", group: "crm" },
  "crm.opt_out_changed": { label: "Mudou o pedido de não receber disparos de um contato", kind: "update", group: "crm" },
  "handoff.requested": { label: "Conversa transferida para a equipe", kind: "update", group: "crm" },
  "handoff.assumed": { label: "Assumiu um atendimento", kind: "update", group: "crm" },
  "handoff.transferred": { label: "Transferiu um atendimento", kind: "update", group: "crm" },
  "handoff.released": { label: "Liberou um atendimento para a fila", kind: "update", group: "crm" },
  "handoff.returned_to_ai": { label: "Devolveu um atendimento para a IA", kind: "update", group: "crm" },
  "handoff.closed": { label: "Encerrou um atendimento", kind: "update", group: "crm" },
  "handoff.sla_alerted": { label: "Alerta de prazo do transbordo", kind: "update", group: "crm" },

  // ── agente ────────────────────────────────────────────────────────────
  "agent.created": { label: "Criou um agente", kind: "create", group: "agente" },
  "agent.updated": {
    label: "Alterou o agente",
    kind: "update",
    group: "agente",
    revertible: true,
  },
  "agent.persona_updated": {
    label: "Alterou a persona do agente",
    kind: "update",
    group: "agente",
    revertible: true,
  },
  "agent.rules_updated": {
    label: "Alterou as regras do agente",
    kind: "update",
    group: "agente",
    revertible: true,
  },
  // Propostas de mudança vindas do MCP. A aprovação grava o evento normal da
  // mudança (`agent.persona_updated`/`agent.rules_updated`, com `meta.via: "mcp"`);
  // estes dois são só os fatos "propôs" e "recusou", que não mudam o agente e por
  // isso não são revertíveis.
  "agent.change_proposed": { label: "Recebeu uma proposta de mudança do agente (MCP)", kind: "create", group: "agente" },
  "agent.change_rejected": { label: "Recusou uma proposta de mudança do agente", kind: "update", group: "agente" },
  // Assistente de configuração do agente (chat). Aplicar e desfazer gravam o estado
  // da função; nada se reverte pelo log porque o próprio assistente tem "Desfazer".
  "agent.assistant_applied": { label: "Aplicou uma mudança proposta pelo assistente do agente", kind: "update", group: "agente" },
  "agent.assistant_undone": { label: "Desfez uma mudança do assistente do agente", kind: "update", group: "agente" },
  "agent.behavior_updated": {
    label: "Mudou um comportamento do agente",
    kind: "update",
    group: "agente",
    revertible: true,
  },
  "agent.voice_style_updated": {
    label: "Mudou o jeito de falar do agente",
    kind: "update",
    group: "agente",
    revertible: true,
  },
  "agent.voice_prompt_updated": {
    label: "Mudou as instruções de fala do agente",
    kind: "update",
    group: "agente",
    revertible: true,
  },
  "agent.speech_blocklist_updated": {
    label: "Mudou o que o agente não fala em áudio",
    kind: "update",
    group: "agente",
    revertible: true,
  },
  "agent.action_toggled": {
    label: "Ligou/desligou uma ação do agente",
    kind: "update",
    group: "agente",
    revertible: true,
  },
  "agent.voice_updated": {
    label: "Mudou a voz do agente",
    kind: "update",
    group: "agente",
    // A voz gravada some da Fish Audio quando substituída: regravar o
    // `voiceId` antigo apontaria para um modelo que não existe mais.
  },
  "agent.deleted": {
    label: "Excluiu um agente",
    kind: "delete",
    group: "agente",
    revertible: true,
  },

  // ── base de conhecimento ──────────────────────────────────────────────
  "knowledge.added": { label: "Adicionou um documento", kind: "create", group: "conhecimento" },
  "knowledge.updated": {
    label: "Editou um documento",
    kind: "update",
    group: "conhecimento",
    revertible: true,
  },
  "knowledge.deleted": {
    label: "Removeu um documento",
    kind: "delete",
    group: "conhecimento",
    revertible: true,
  },
  // Fila de perguntas sem resposta (P-87). Aprovar grava um documento na base.
  "knowledge.gap_answered": { label: "Aprovou a resposta de uma pergunta sem resposta", kind: "update", group: "conhecimento" },
  "knowledge.gap_dismissed": { label: "Descartou uma pergunta sem resposta", kind: "update", group: "conhecimento" },
  "knowledge.gap_reopened": { label: "Devolveu uma pergunta à fila", kind: "update", group: "conhecimento" },
  "knowledge.gap_resumed": { label: "Retomou contatos com a resposta aprovada", kind: "update", group: "conhecimento" },
  "knowledge.gap_settings_updated": { label: "Alterou a regra e os avisos das perguntas sem resposta", kind: "update", group: "conhecimento" },

  // Pesquisa de satisfação pós-conversa.
  "survey.settings_updated": { label: "Alterou a pesquisa de satisfação", kind: "update", group: "conta" },
  "survey.test_sent": { label: "Enviou um teste da pesquisa de satisfação", kind: "create", group: "conta" },

  // Relatório semanal de campanhas (leads por anúncio) enviado a um grupo ou a um número.
  "campaign_report.settings_updated": { label: "Alterou o envio semanal do relatório de campanhas", kind: "update", group: "conta" },
  "campaign_report.sent_now": { label: "Enviou agora o relatório de campanhas", kind: "create", group: "conta" },
  "campaign_report.history_import_requested": { label: "Pediu a importação do histórico de anúncios", kind: "create", group: "conta" },

  // ── contatos / agenda ─────────────────────────────────────────────────
  "lead.created": { label: "Cadastrou um contato", kind: "create", group: "contatos" },
  "lead.note_removed": { label: "Apagou uma anotação de um contato", kind: "delete", group: "contatos" },
  "lead.updated": {
    label: "Alterou um contato",
    kind: "update",
    group: "contatos",
    revertible: true,
  },
  "lead.deleted": {
    label: "Excluiu um contato",
    kind: "delete",
    group: "contatos",
    revertible: true,
  },
  "appointment.cancelled": {
    label: "Cancelou um agendamento",
    kind: "update",
    group: "contatos",
  },

  // ── campanhas (ações de marketing da conta) ───────────────────────────
  "campaign.created": { label: "Criou uma campanha", kind: "create", group: "campanhas" },
  // Nenhum evento de campanha é revertível: o desfazer de pausar, retomar,
  // arquivar e desarquivar é o botão oposto, e editar se corrige editando.
  "campaign.updated": { label: "Alterou uma campanha", kind: "update", group: "campanhas" },
  "campaign.activated": { label: "Ativou uma campanha", kind: "update", group: "campanhas" },
  "campaign.finished": { label: "Encerrou uma campanha", kind: "update", group: "campanhas" },
  "campaign.agent_changed": { label: "Trocou o agente de uma campanha", kind: "update", group: "campanhas" },
  "campaign.agent_copied": { label: "Criou uma cópia de agente para uma campanha", kind: "create", group: "campanhas" },
  "campaign.learning_merged": { label: "Levou o aprendizado de uma campanha para o agente", kind: "update", group: "campanhas" },
  "campaign.rules_updated": { label: "Alterou as regras do agente de uma campanha", kind: "update", group: "campanhas" },
  "campaign.ad_linked": { label: "Vinculou um anúncio a uma campanha", kind: "create", group: "campanhas" },
  "campaign.ad_unlinked": { label: "Desvinculou um anúncio de uma campanha", kind: "delete", group: "campanhas" },
  "campaign.asset_added": { label: "Adicionou uma mídia a uma campanha", kind: "create", group: "campanhas" },
  "campaign.asset_updated": { label: "Alterou uma mídia de uma campanha", kind: "update", group: "campanhas" },
  "campaign.asset_removed": { label: "Removeu uma mídia de uma campanha", kind: "delete", group: "campanhas" },
  "campaign.broadcast_linked": { label: "Vinculou um disparo a uma campanha", kind: "update", group: "campanhas" },
  "campaign.broadcast_unlinked": { label: "Desvinculou um disparo de uma campanha", kind: "update", group: "campanhas" },
  "campaign.lead_added": { label: "Adicionou um lead a uma campanha", kind: "create", group: "campanhas" },
  "campaign.lead_removed": { label: "Tirou um lead de uma campanha", kind: "delete", group: "campanhas" },
  "campaign.paused": { label: "Pausou uma campanha", kind: "update", group: "campanhas" },
  "campaign.resumed": { label: "Retomou uma campanha", kind: "update", group: "campanhas" },
  "campaign.archived": { label: "Arquivou uma campanha", kind: "update", group: "campanhas" },
  "campaign.unarchived": { label: "Desarquivou uma campanha", kind: "update", group: "campanhas" },

  // Regra provisória da campanha de implantes (URG-01), já removida. Os eventos
  // ficam para o histórico continuar legível em /admin/configuracoes/historico.
  "campaign_override.created": { label: "Criou a regra provisória da campanha", kind: "create", group: "campanhas" },
  "campaign_override.updated": { label: "Alterou a regra provisória da campanha", kind: "update", group: "campanhas" },
  // Só a quantidade de contatos da lista de reagendamento: nada de nome ou telefone.
  "campaign_override.reschedule_list_generated": { label: "Gerou a lista de reagendamento da campanha", kind: "access", group: "campanhas" },
  // Só contagens (consultas e disparos pendentes dispensados): nada de nome ou telefone. Não revertível.
  "campaign_override.reminders_cleared": { label: "Desligou os lembretes das consultas da campanha", kind: "update", group: "campanhas" },

  // ── integrações ───────────────────────────────────────────────────────
  "whatsapp.connected": { label: "Conectou o WhatsApp", kind: "update", group: "integracoes" },
  "instagram.connected": { label: "Conectou o Instagram", kind: "update", group: "integracoes" },
  "instagram.disconnected": { label: "Desconectou o Instagram", kind: "update", group: "integracoes" },
  "whatsapp.history_recovery_started": { label: "Solicitou recuperação do histórico do WhatsApp", kind: "create", group: "integracoes" },
  "whatsapp.disconnected": {
    label: "Desconectou o WhatsApp",
    kind: "update",
    group: "integracoes",
  },
  "integration.saved": {
    label: "Salvou credenciais de integração",
    kind: "update",
    group: "integracoes",
    // Nunca revertível: o snapshot é redigido (ver redact.ts), então o
    // `before` não tem o segredo para regravar — e não deveria ter.
  },
  "integration.removed": {
    label: "Removeu uma integração",
    kind: "delete",
    group: "integracoes",
  },
  "integration.toggled": {
    label: "Ligou/desligou uma integração",
    kind: "update",
    group: "integracoes",
    revertible: true,
  },

  // ── admin (o superadmin agindo sobre contas) ──────────────────────────
  "admin.tenant_suspended": {
    label: "Suspendeu a conta",
    kind: "update",
    group: "admin",
    revertible: true,
  },
  "admin.tenant_reactivated": {
    label: "Reativou a conta",
    kind: "update",
    group: "admin",
    revertible: true,
  },
  "admin.plan_changed": {
    label: "Trocou o plano da conta",
    kind: "update",
    group: "admin",
    revertible: true,
  },
  "admin.usage_limit_changed": {
    label: "Alterou a cota de mensagens",
    kind: "update",
    group: "admin",
    revertible: true,
  },
  "admin.team_limits_changed": {
    label: "Alterou os limites de equipe, unidades ou números",
    kind: "update",
    group: "admin",
    revertible: true,
  },
  "admin.price_agreement_changed": {
    label: "Alterou o valor combinado com o cliente",
    kind: "update",
    group: "admin",
    revertible: false,
  },
  "admin.price_override_changed": {
    label: "Alterou o preço cobrado da conta",
    kind: "update",
    group: "admin",
    revertible: true,
  },
  "admin.trial_changed": {
    label: "Alterou o período de teste",
    kind: "update",
    group: "admin",
    revertible: true,
  },
  "admin.meta_whatsapp_access_changed": {
    label: "Alterou o acesso à API oficial da Meta",
    kind: "update",
    group: "admin",
  },
  "admin.evolution_whatsapp_access_changed": {
    label: "Alterou o acesso ao WhatsApp por QR (Evolution)",
    kind: "update",
    group: "admin",
  },
  "admin.crm_access_changed": { label: "Alterou o acesso ao CRM", kind: "update", group: "admin" },
  "admin.funnels_migrated": { label: "Migrou o CRM para os funis", kind: "update", group: "admin", revertible: false },
  "admin.funnels_migration_undone": { label: "Desfez a migração para os funis", kind: "update", group: "admin", revertible: false },
  "admin.funnel_board_enabled": { label: "Ligou o CRM com funis", kind: "update", group: "admin", revertible: false },
  "admin.funnel_board_disabled": { label: "Desligou o CRM com funis", kind: "update", group: "admin", revertible: false },
  "admin.client_profile_changed": { label: "Alterou o perfil de um cliente", kind: "update", group: "admin" },
  "admin.job_role_changed": { label: "Alterou uma função de pessoas", kind: "update", group: "admin" },
  "admin.superadmin_granted": { label: "Deu acesso de SuperAdmin", kind: "update", group: "admin", revertible: false },
  "admin.superadmin_revoked": { label: "Tirou o acesso de SuperAdmin", kind: "update", group: "admin", revertible: false },
  "admin.account_created": { label: "Criou uma conta pelo painel", kind: "create", group: "admin" },
  "admin.user_password_changed": {
    label: "Trocou a senha de um usuário pelo painel",
    kind: "update",
    group: "admin",
  },
  "admin.gap_responders_changed": { label: "Definiu quem responde a fila de perguntas", kind: "update", group: "admin" },
  "admin.tenant_export_requested": { label: "Solicitou download dos dados da conta", kind: "access", group: "admin" },
  "admin.tenant_deleted": {
    label: "Excluiu a conta definitivamente",
    kind: "delete",
    group: "admin",
    // Irreversível de propósito: cascade em dezenas de tabelas + recursos
    // soltos em três serviços externos. Ver README, seção "Reverter".
  },
  // Bloqueio de IP. Revertível pelo caminho normal da trilha seria estranho —
  // "desfazer" um bloqueio é desbloquear, e isso tem botão próprio na lista de
  // bloqueados, com o motivo à vista. Aqui ficam só os fatos.
  "admin.ip_blocked": { label: "Bloqueou um IP", kind: "create", group: "admin" },
  "admin.ip_unblocked": { label: "Desbloqueou um IP", kind: "delete", group: "admin" },

  // Tokens da rota MCP do agente. Nunca revertíveis: revogar não se desfaz
  // (emite-se outro token) e o token em claro não existe para ser regravado.
  "mcp.token_issued": { label: "Emitiu um token de acesso MCP", kind: "create", group: "admin" },
  "mcp.token_revoked": { label: "Revogou um token de acesso MCP", kind: "update", group: "admin" },

  "admin.impersonated": { label: "Entrou como o cliente", kind: "access", group: "admin" },
  "admin.impersonation_ended": { label: "Saiu do modo cliente", kind: "access", group: "admin" },
  "admin.support_access_started": { label: "Abriu o painel do cliente (suporte)", kind: "access", group: "admin" },
  "admin.support_access_ended": { label: "Saiu do painel do cliente (suporte)", kind: "access", group: "admin" },
  "admin.support_notice_failed": { label: "Aviso de acesso de suporte não enviado por e-mail", kind: "access", group: "admin" },
  "admin.support_conversations_requested": { label: "Pediu acesso de suporte às conversas", kind: "access", group: "admin" },
  "admin.support_conversations_approved": { label: "Aprovou acesso de suporte às conversas", kind: "access", group: "admin" },
  "admin.support_conversations_denied": { label: "Recusou acesso de suporte às conversas", kind: "access", group: "admin" },
  "admin.support_conversations_revoked": { label: "Revogou acesso de suporte às conversas", kind: "access", group: "admin" },
  "admin.support_conversations_policy_changed": { label: "Alterou a regra de aprovação do suporte", kind: "update", group: "admin" },
  "admin.support_conversation_list_viewed": { label: "Consultou a lista de conversas pelo suporte", kind: "access", group: "admin" },
  "admin.support_conversation_viewed": { label: "Consultou uma conversa pelo suporte", kind: "access", group: "admin" },
  "admin.support_audio_viewed": { label: "Abriu um áudio pelo suporte", kind: "access", group: "admin" },
  "admin.support_write_enabled": { label: "Liberou edição de suporte com justificativa", kind: "access", group: "admin" },
  "admin.support_clinic_name_updated": { label: "Atualizou o nome da clínica pelo suporte", kind: "update", group: "admin" },
  "admin.agent_replicated": { label: "Replicou um agente entre empresas", kind: "create", group: "admin" },
  "admin.agent_intelligence_viewed": { label: "Explorou o mapa de inteligência de um agente", kind: "access", group: "admin" },
  "admin.knowledge_reusability_changed": { label: "Alterou a classificação de reutilização de um documento", kind: "update", group: "admin" },
  "admin.ai_model_changed": { label: "Trocou o modelo de IA", kind: "update", group: "admin" },
  "admin.ai_credential_added": {
    label: "Adicionou uma credencial de IA",
    kind: "create",
    group: "admin",
  },
  "admin.ai_credential_removed": {
    label: "Removeu uma credencial de IA",
    kind: "delete",
    group: "admin",
  },
  "admin.feedback_status": { label: "Mudou a situação de um feedback", kind: "update", group: "admin" },
  "admin.revert": {
    label: "Desfez um evento",
    kind: "update",
    group: "admin",
    // Desfazer o desfazer é possível pela linha ORIGINAL, não por esta —
    // encadear reversões de reversões vira um histórico impossível de ler.
  },
} as const satisfies Record<string, AuditEventDef>;

export type AuditEvent = keyof typeof AUDIT_EVENTS;

export function eventDef(event: string): AuditEventDef | null {
  return Object.hasOwn(AUDIT_EVENTS, event) ? (AUDIT_EVENTS as Record<string, AuditEventDef>)[event] : null;
}

/** Rótulo em pt-BR. Evento fora do catálogo (linha antiga) cai na própria chave. */
export function eventLabel(event: string): string {
  return eventDef(event)?.label ?? event;
}

export function isRevertibleEvent(event: string): boolean {
  return eventDef(event)?.revertible === true;
}

/** Eventos agrupados, para montar o filtro da tela sem lista paralela. */
export function eventsByGroup(): { group: AuditGroup; label: string; events: string[] }[] {
  const groups = Object.keys(AUDIT_GROUPS) as AuditGroup[];
  return groups.map((group) => ({
    group,
    label: AUDIT_GROUPS[group],
    events: Object.entries(AUDIT_EVENTS)
      .filter(([, def]) => def.group === group)
      .map(([key]) => key),
  }));
}
