# Gestão de contas — Ações

- `createAccount`, `suspendTenant`, `deleteTenantAccount`, `changePlan`, `setTenantUsageLimit`, `setTenantPriceOverride` e `setTenantTrial` ficam em `(admin)/actions.ts`. Liberações de WhatsApp e CRM ficam em `tenant-access-actions.ts`, IA em `ai-actions.ts` e suporte, trilha e bloqueio de IP em `security-actions.ts`.
- `setTenantMetaWhatsappEnabled` e `setTenantEvolutionWhatsappEnabled` ajustam a disponibilidade das conexões de WhatsApp. `impersonateUser` e `stopImpersonation` abrem e encerram o painel do cliente para o suporte. `requestConversationApproval` pede ao Dono a liberação das conversas. [Acesso de suporte](suporte.md)
- `setTenantCrmEnabled` exige a sessão real do superadmin. A liberação provisiona e classifica os leads antes de ligar a flag e a mudança efetiva fica no evento `admin.crm_access_changed`. Consulte os [resultados e a concorrência da ativação](../../painel/crm/actions.md).
