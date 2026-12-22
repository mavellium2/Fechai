# ADR-006: organização, membros, isolamento e unidades

**Data:** 2026-11-30 · **Status:** proposto, aguardando aprovação do CTO

## Contexto

Hoje cada conta do fechai (`Tenant`) tem um login só. `User.tenantId` é
obrigatório, o e-mail é único no sistema inteiro e `User.role` só separa o
cliente (`OWNER`) do admin da plataforma (`SUPERADMIN`). Não existe papel dentro
da conta, situação ativo/inativo, convite nem segundo login: só
`createTenantWithOwner` cria usuário, e o admin cria contas novas.

Ao mesmo tempo, a clínica já trabalha em equipe. O CRM (CRM-05 a CRM-11) trouxe
responsável pela conversa, histórico de atribuição, WhatsApp pessoal de cada
pessoa e autoria da resposta pelo celular. Cerca de dez consultas já montam "a
equipe" com `role: "OWNER", usesProduct: true`.

Os cards SEG-02 a SEG-22 mexem no schema de usuário, na sessão, nos guards de
todas as actions e na regra de canais do WhatsApp. Este ADR fixa o desenho antes,
para o schema mudar uma vez só. A ordem de execução está no
[plano multi-tenant](../plans/2026-11-30-multitenant.md).

Restrições que moldaram as decisões:

- O schema é aplicado com `prisma db push`, sem migrations versionadas, nos dois
  processos (web e worker). Índice único novo exige `--accept-data-loss` no
  `deploy.sh` e ensaio antes.
- Worker, webhooks e admin leem várias contas por natureza.
- Nenhuma conta existente pode precisar de configuração nova depois de uma
  entrega.

## Decisão

**A organização é o `Tenant`.** Nenhuma entidade nova. Plano, cota, integrações,
CRM e relatórios continuam pendurados nele.

**1 login = 1 clínica, e o membro é o próprio `User`** (decidido em 30/11/2026).
O e-mail continua único no fechai inteiro, e `User.tenantId` continua sendo a
conta da pessoa. Convite para um e-mail que já tem login é recusado com mensagem
clara. Campos novos no `User`:

| Campo | Para quê |
| --- | --- |
| `teamRole` (enum `TeamRole`: `OWNER`, `ADMIN`, `AGENT`, `VIEWER`), padrão `OWNER` | Papel dentro da clínica: Dono, Admin, Atendente, Visualizador. |
| `active` (padrão `true`), `deactivatedAt`, `deactivatedById`, `deactivationReason` | Desativar sem apagar. Mensagens, trilha e atribuições continuam apontando para a pessoa. |
| `sessionVersion` (padrão `0`) | Derrubar as sessões abertas (SEG-04). |
| `lastSeenAt` | "Último acesso" na tela Equipe, gravado no máximo uma vez por hora. |

`User.role` continua sendo o papel **de plataforma** (`OWNER` = cliente,
`SUPERADMIN`). O enum não é renomeado: com `db push`, trocar um valor de enum em
uso vira perda de dados. O padrão `OWNER` em `teamRole` faz toda conta atual
virar Dono sem script. Em troca, toda criação de usuário informa o papel
explicitamente (cadastro, Stripe, admin e convite), e um teste estático cobre
esses pontos.

`Tenant.ownerNames` (o decisor do relatório mensal) continua separado de
`teamRole = OWNER`: o login de Dono costuma ser o da recepção.

**A sessão é conferida a cada renovação.** O JWT leva `sessionVersion`. O
callback `jwt` confere `active`, `sessionVersion`, `teamRole`, `role` e
`tenantId` no banco, com cache de 60 s no Redis; se algo divergir, a sessão cai.
Subir a versão apaga o cache, então o efeito vale já na próxima requisição. A
sessão dura no máximo 7 dias e expira com 12 h de inatividade. A versão sobe ao
trocar ou redefinir a senha, desativar, mudar o papel, ligar ou desligar 2FA e
em "Sair de todos os dispositivos".

**A personificação guarda o autor real.** O painel continua aparecendo como o
cliente o vê, com o papel do usuário personificado. Mas o membro devolvido pelo
guard leva também `actorUserId`, o admin real. Autor de mensagem, responsável
pela conversa e trilha usam o `actorUserId`.

**Permissões só valem no servidor.** O catálogo e a matriz ficam em
`src/lib/permissions.ts`, onde o esqueleto já existe, e cada action chama
`requirePermission`. Menu e botões só leem a mesma matriz para esconder o que a
pessoa não pode usar. A matriz é a do SEG-05:

| Permissão | Dono | Admin | Atendente | Visualizador |
| --- | --- | --- | --- | --- |
| Ver conversas e contatos | sim | sim | sim, nas suas unidades | só leitura |
| Assumir, responder e transferir conversa | sim | sim | sim | não |
| Agenda | sim | sim | sim | não |
| Configurar agente e base | sim | sim | não | não |
| Integrações | sim | sim | não | não |
| Disparos | sim | sim | não | não |
| Relatórios e financeiro | sim | sim | não | sim |
| Exportar ou excluir paciente (LGPD) | sim | sim | não | não |
| Gerenciar usuários | sim | sim, exceto Dono | não | não |
| Histórico de auditoria | sim | sim | não | não |
| Plano, cobrança e excluir organização | sim | não | não | não |

Proposta para as áreas que nasceram depois do card, a confirmar na aprovação:

- **CRM**: ver o quadro para os quatro papéis; mover card e atribuir para Dono,
  Admin e Atendente.
- **Campanhas**: como Disparos.
- **Perguntas sem resposta**: ver a fila para Dono, Admin e Atendente; aprovar
  resposta como "configurar agente e base".
- **Editar dados do contato**: como "assumir, responder e transferir".

**Isolamento por extensão do Prisma.** O client único (`src/lib/prisma.ts`)
ganha uma extensão de consulta (`$extends`), exportada com o mesmo tipo para
nenhuma chamada mudar. A regra: toda operação num modelo que tem `tenantId`
carrega a conta no `where` ou no `data`, por `tenantId` ou por chave composta
que comece por ele (`tenantId_id`, `tenantId_month`). A lista de modelos sai do
DMMF do Prisma, então um modelo novo entra sozinho.

Quem lê várias contas por natureza roda dentro de `systemScope(fn)`
(AsyncLocalStorage): worker, webhooks, login, admin, resolução de token do MCP e
scripts. A extensão tem três modos, por variável de ambiente:

- `throw` nos testes (e no job `integracao` do CI);
- `log` no desenvolvimento e em produção: uma linha por modelo, operação e
  ponto do código por hora, sem dados. É o inventário do que falta escopar
  (`[tenant-scope]` nos logs);
- `throw` em produção quando os registros zerarem (`TENANT_SCOPE_GUARD=throw`);
- `off` só por escolha explícita (`TENANT_SCOPE_GUARD=off`).

Os modelos filhos sem `tenantId` próprio (`Message`, `BroadcastRecipient`,
`WhatsappHistoryRecoveryItem`) ficam cobertos pela suíte com duas contas no
banco, que passa a rodar no CI como portão do deploy.

**Unidade é um modelo novo, `Unit`.** Campos: `tenantId`, `name`, `isPrimary`,
`active`, `agentId` (o agente que responde nos números da unidade; vazio = o
agente principal da conta) e `clinicorpBusinessId`. Toda conta ganha a
"Unidade principal".

Fuso e expediente **não** ficam na unidade. Eles vêm do `ScheduleConfig` do
agente da unidade, onde já moram hoje e de onde o agente e os relatórios já
leem; uma segunda fonte de horário acabaria divergindo.

O que passa a ser por unidade:

- `WhatsappInstance.unitId`, obrigatório: até uma linha por provedor **por
  unidade**.
- `Conversation.whatsappInstanceId`: o número em que o contato escreveu por
  último. Substitui `whatsappProvider` como origem do envio, e o provedor sai da
  instância. A regra continua: responde por esse número e, com ele fora do ar,
  espera; nunca troca de número.
- `Appointment.unitId`: herdado da conversa quando o agente agenda; escolhido na
  tela no agendamento manual.
- `UserUnit` (`userId`, `unitId`): as unidades em que Atendente e Visualizador
  atuam. Dono e Admin veem todas.

O que fica na conta na primeira versão: Google Agenda, iCloud, Bitrix,
`CalendarFeatures` e as credenciais do Clinicorp (o `businessId` é por unidade,
dentro do mesmo assinante).

A linha de WhatsApp que já existe mantém o nome de instância atual na Evolution
(`tenant_<tenantId>`) e não pede QR novo. Só as linhas novas usam um nome pelo
id da própria linha. No webhook da Meta, a linha passa a ser escolhida pelo
`phone_number_id` do evento dentro da conta de negócios (WABA), porque uma WABA
pode ter números de unidades diferentes.

### Chaves únicas

| Modelo | Hoje | Depois | Migração |
| --- | --- | --- | --- |
| `WhatsappInstance` | `@@unique([tenantId, provider])` | `@@unique([tenantId, provider, unitId])` e `@@index([tenantId, provider])`, com `unitId` opcional | Um deploy (implementado em 01/12/2026). `prisma/manual/004-unidades.sql` cria a coluna e o índice com `IF NOT EXISTS` antes do `db push`, que então não pede `--accept-data-loss`. A unidade principal nasce na primeira leitura da conta (`ensurePrimaryUnit`, sob `pg_advisory_xact_lock`) e adota as linhas sem `unitId`. Tornar `unitId` obrigatório fica para depois de toda conta ter passado por essa leitura. |
| `User` | `email @unique` | igual | Nenhuma (decisão acima). |
| `Unit` | não existe | `@@unique([tenantId, id])`; "uma principal por conta" garantida em código, porque o `db push` não cria índice parcial | Criada na primeira leitura da conta, sem script. |
| `UserUnit` | não existe | `@@unique([userId, unitId])` | Nasce vazia. |
| `Invitation` | não existe | `tokenHash @unique` | Nasce vazia. |
| Integrações (`CalendarIntegration`, `ClinicorpIntegration`, `IcloudCalendarIntegration`, `CalendarFeatures`, `BitrixIntegration`) | uma por conta | igual na primeira versão | Nenhuma. |
| `TeamMemberWhatsapp` | `@@unique([tenantId, userId])` | igual | Nenhuma. |

### Diagrama

```mermaid
erDiagram
  Tenant ||--o{ User : "membros"
  Tenant ||--o{ Invitation : "convites"
  Tenant ||--o{ Unit : "unidades"
  Unit }o--o| Agent : "responde pelos numeros"
  Unit ||--o{ WhatsappInstance : "numeros"
  Unit ||--o{ UserUnit : "quem atua"
  User ||--o{ UserUnit : "onde atua"
  WhatsappInstance ||--o{ Conversation : "ultimo numero"
  Unit ||--o{ Appointment : "agenda"
  User {
    UserRole role "plataforma, sem mudanca"
    TeamRole teamRole "novo"
    Boolean active "novo"
    Int sessionVersion "novo"
  }
  Unit {
    String name
    Boolean isPrimary
    String agentId
    String clinicorpBusinessId
  }
  Invitation {
    String email
    TeamRole teamRole
    String tokenHash
    DateTime expiresAt
  }
```

## Alternativas descartadas

- **Vínculo por clínica (`Membership`).** Deixaria a mesma pessoa em várias
  clínicas, mas exige escolher a clínica no login, trocar de clínica na sessão e
  revisar todo uso de `session.user.tenantId`. Não há caso real hoje. Reavaliar
  quando alguém precisar atender duas clínicas com o mesmo e-mail.
- **RLS no Postgres.** O `db push` não gerencia policies, que ficariam fora do
  schema e divergiriam dele. Exige uma transação por requisição para o
  `set_config`, e worker e webhooks precisariam de outro papel de banco.
- **Organização como entidade nova acima do `Tenant`.** Duplicaria plano, cota e
  integrações; o `Tenant` já é a organização.
- **Cada filial como conta separada.** CRM, relatórios, cota e cobrança ficariam
  divididos, e o dono precisaria de um login por filial.
- **Fuso e expediente na unidade.** Duplicaria o `ScheduleConfig` do agente, que
  já é a fonte do agente e dos relatórios.

## Consequências

- Login, cadastro e contas atuais não mudam: todo usuário atual vira Dono pelo
  padrão da coluna.
- Toda requisição autenticada passa a ler o Redis, e o banco a cada 60 s por
  usuário. É o custo que o README de autenticação deixava como decisão em
  aberto; fica aceito.
- Criar usuário sem informar `teamRole` criaria um Dono. O teste estático dos
  pontos de criação existe para isso.
- Unidades com horários diferentes precisam de agentes diferentes, e cada agente
  conta no limite do plano (`maxAgents`).
- A regra "uma linha por provedor" do `AGENTS.md` e do README do WhatsApp deixa
  de valer com as unidades e precisa ser reescrita junto com o código.
- A troca de chave do `WhatsappInstance` sai em dois deploys, com ensaio num
  Postgres pgvector descartável.
- Num modelo que tem `tenantId` próprio, a consulta que filtra a conta só pela
  relação (`where: { conversation: { tenantId } }`) passa a ser apontada pela
  extensão e precisa incluir o `tenantId` direto.

## Pontos de código afetados

- **C1, isolamento (SEG-02):** `src/lib/prisma.ts`; `workers/follow-up-worker/`;
  `src/app/api/webhooks/`; `src/auth.ts` e `src/modules/auth/`;
  `src/app/(admin)/` e `src/modules/admin/`; `src/modules/agent-mcp/auth.ts`;
  `scripts/`; `tests/`; `.github/workflows/deploy.yml`.
- **C2, membros e sessão (SEG-03, SEG-04):** `User` no schema; `src/auth.ts`;
  `src/lib/session.ts`; `src/lib/impersonation.ts`; `src/lib/redis.ts`;
  `src/modules/tenants/provision.ts`; as consultas `role: "OWNER", usesProduct:
  true` (`conversas/page.tsx`, `crm/assignments.ts`, `crm/board.ts`,
  `crm/handoff-panel.ts`, `crm/handoff-sla.ts`, `crm/lead-detail.ts`,
  `crm/lead-detail-actions.ts`, `knowledge-gaps/notify.ts`,
  `admin/relatorios`); `agent-engine/handoff-group.ts`; troca de senha em
  `configuracoes/actions.ts`, `modules/auth/password-reset.ts` e
  `modules/admin/service.ts`.
- **C3, permissões e autoria (SEG-05, SEG-08):** `src/lib/permissions.ts`;
  `src/lib/session.ts`; `src/lib/require-product.ts`; as porteiras
  `crm/access.ts`, `campaigns/access.ts` e `broadcasts/access.ts`; os 34
  arquivos com `requireTenant`; `src/app/api/`; `src/modules/agent-mcp/`;
  `(dashboard)/layout.tsx`; `tests/autorizacao.test.ts`;
  `crm/conversation.ts`, `crm/reply-actions.ts`,
  `crm/handoff-panel.ts`, `broadcasts/send.ts`, `knowledge-gaps/resume.ts`,
  `ConversationThread.tsx`, `CrmLeadDetail.tsx` e `audit/events.ts`.
- **C4, equipe e responsável (SEG-06, SEG-11):** `Invitation` no schema;
  `/configuracoes/equipe`; `/convite/[token]`; `lib/mail.ts`;
  `crm/assignments.ts`, `crm/handoff-panel.ts`, `crm/lead-detail-actions.ts`;
  a lista de `/conversas`; `crm/trail.ts`, que hoje grava todo usuário como
  `OWNER`.
- **C5, unidades e limites (SEG-07, SEG-22):** `Unit`, `UserUnit` e os `unitId`
  no schema; `whatsapp/instances.ts`, `whatsapp/evolution.ts`,
  `whatsapp/embedded-signup.ts` e os webhooks; os 18 arquivos que leem
  `whatsappProvider`; `agent-engine/orchestrator.ts`; o espelho do Clinicorp;
  filtros de Conversas, Agenda e Relatórios; `billing/plans.ts`,
  `admin/service.ts`, `TenantRow.tsx` e `admin/audit-revert.ts`; `AGENTS.md` e
  `src/modules/whatsapp/README.md`.
