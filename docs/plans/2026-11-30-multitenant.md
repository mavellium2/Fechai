# Multi-tenant do Fechai: equipe, permissões e unidades

Plano de implementação e continuidade · atualizado em 30/11/2026 · v0.1

## Primeira entrega

Começar pelo **SEG-01**: escrever e aprovar o ADR-006 com o desenho de organização, membros, isolamento e unidades. É uma entrega sem código. Nenhuma mudança de schema começa antes dele.

Em seguida vem o **SEG-02**: a suíte com duas contas no banco, rodando no CI. Ela é a rede de segurança para os conjuntos seguintes, que mexem em todos os guards do painel.

O objetivo do plano é que cada clínica tenha vários logins, cada um com papel próprio (Dono, Admin, Atendente, Visualizador). Nenhuma consulta pode vazar dados entre contas, e toda ação fica registrada por pessoa. Por último, uma clínica pode ter filiais, cada uma com número próprio.

O plano cobre os 8 cards com a etiqueta **multi-tenant** e mais 2 de que eles dependem: **SEG-04** (sessões revogáveis) e **SEG-08** (autor da mensagem). Os cards são de 13/11/2026, anteriores ao CRM (CRM-05 a CRM-11), que já entregou parte do SEG-08 e do SEG-11. O relatório citado no SEG-01 (`docs/auditoria-multitenant-seguranca.md`) não está no repositório.

## O que já existe no repositório

| Parte | Como funciona hoje | Onde |
| --- | --- | --- |
| Login e conta | A conta (`Tenant`) nasce com um login só, criado por `createTenantWithOwner`. `User.tenantId` é obrigatório, o e-mail é único no Fechai inteiro e `User.role` só tem `OWNER` (cliente) e `SUPERADMIN`. Não há ativo/inativo. O admin cria conta nova, nunca um segundo login numa conta existente. | [`schema.prisma`](../../prisma/schema.prisma), [`provision.ts`](../../src/modules/tenants/provision.ts) |
| Sessão | JWT do Auth.js sem `maxAge`, ou seja, 30 dias. Papel e conta são copiados no login e nunca relidos. Trocar a senha não derruba as outras sessões. | [`auth.ts`](../../src/auth.ts), [README de autenticação](../../src/modules/auth/README.md) ("Pendência conhecida") |
| Guards | `requireTenant` (90 chamadas em 34 arquivos), `requireOwner` por trás de `requireProductAccess` e porteiras por área (`requireCrmSession`, `requireCampaignActor`, `requireBroadcastActor`). Nenhuma confere papel dentro da conta. | [`session.ts`](../../src/lib/session.ts), [`require-product.ts`](../../src/lib/require-product.ts), [`crm/access.ts`](../../src/modules/crm/access.ts), [`broadcasts/access.ts`](../../src/modules/broadcasts/access.ts) |
| Permissões | Primeira peça do SEG-05: catálogo com uma permissão (`crm:ver`) e matriz `OWNER`/`SUPERADMIN`, lida pelo menu e pelo CRM. `canEditCampaigns()` devolve sempre `true` à espera dos papéis. | [`permissions.ts`](../../src/lib/permissions.ts), [`campaigns/access.ts`](../../src/modules/campaigns/access.ts) |
| Personificação | Cookie assinado de 30 min. O guard troca `session.user.id` pelo do cliente, então o que o suporte faz sai no nome do cliente. A `AuditLog` é a exceção: guarda o admin real com `impersonated`. | [`impersonation.ts`](../../src/lib/impersonation.ts), [`audit/log.ts`](../../src/modules/audit/log.ts) |
| Isolamento | Convenção: a "Regra de ouro" do [`ARCHITECTURE.md`](../../ARCHITECTURE.md). O Prisma não tem extensão, e o teste de autorização só lê o código-fonte. Já existem testes no banco com as contas A e B (`CRM_TEST_DATABASE_URL`), mas o CI roda sem Postgres e eles são pulados. | [`prisma.ts`](../../src/lib/prisma.ts), [`autorizacao.test.ts`](../../tests/autorizacao.test.ts), [`crm-foundation.integration.test.ts`](../../tests/crm-foundation.integration.test.ts), [`deploy.yml`](../../.github/workflows/deploy.yml) |
| Equipe | O código já supõe vários usuários por conta: cerca de dez consultas `user.findMany({ tenantId, role: "OWNER", usesProduct: true })` montam a lista para assumir, transferir e avisar. O WhatsApp pessoal de cada pessoa já existe (`TeamMemberWhatsapp`, CRM-05). | [`conversas/page.tsx`](../../src/app/(dashboard)/conversas/page.tsx), [`crm/assignments.ts`](../../src/modules/crm/assignments.ts) |
| Autoria | `Message.sentByUserId` e `sentVia` existem desde o CRM-09, mas só a resposta pelo celular grava o autor. Painel, CRM, Disparos e retomada de pergunta gravam `sentBy: "human"` sem pessoa, e a conversa mostra "Você · equipe". | [`conversation.ts`](../../src/modules/crm/conversation.ts), [`broadcasts/send.ts`](../../src/modules/broadcasts/send.ts), [`knowledge-gaps/resume.ts`](../../src/modules/knowledge-gaps/resume.ts), [`ConversationThread.tsx`](../../src/app/(dashboard)/conversas/ConversationThread.tsx) |
| Responsável | Boa parte já existe (CRM-07, 08 e 09): `Conversation.assignedUserId`, histórico em `ConversationAssignment`, assumir, transferir, devolver para a IA, assumir ao responder e filtro "sem responsável" no quadro do CRM. | [`crm/assignments.ts`](../../src/modules/crm/assignments.ts), [`crm/handoff-panel.ts`](../../src/modules/crm/handoff-panel.ts), [`crm/board-filters.ts`](../../src/modules/crm/board-filters.ts) |
| Canais e integrações | Uma linha de `WhatsappInstance` por provedor (`@@unique([tenantId, provider])`). O nome da instância Evolution vem do `tenantId`, o webhook acha a conta por `externalId` ou `metaPhoneNumberId` e a conversa guarda só o provedor (`whatsappProvider`, lido em 18 arquivos). Google, Clinicorp, iCloud e Bitrix: um de cada por conta. Quem responde é o agente principal. | [`whatsapp/instances.ts`](../../src/modules/whatsapp/instances.ts), [`whatsapp/evolution.ts`](../../src/modules/whatsapp/evolution.ts), [webhook do WhatsApp](../../src/app/api/webhooks/whatsapp/route.ts), [`orchestrator.ts`](../../src/modules/agent-engine/orchestrator.ts) |
| Planos | Limita mensagens, ações e agentes. Só mensagens e preço têm override por conta, com trilha e reversão. | [`billing/plans.ts`](../../src/modules/billing/plans.ts), [`admin/service.ts`](../../src/modules/admin/service.ts), [`TenantRow.tsx`](../../src/app/(admin)/admin/contas/TenantRow.tsx), [`audit/revert.ts`](../../src/modules/admin/audit-revert.ts) |

## Decisões já tomadas

- **1 login = 1 clínica (30/11/2026).** O membro é o próprio `User`, e o e-mail continua único no Fechai inteiro. Um convite para e-mail que já tem login no Fechai é recusado com mensagem clara. A tabela de vínculo (`Membership`), que deixaria uma pessoa em duas clínicas, fica registrada no ADR-006 como alternativa descartada até aparecer um caso real.

## Conjuntos

Os 10 cards formam 6 conjuntos. Cada conjunto é uma entrega, com no máximo uma mudança de schema, na ordem das dependências.

```
C0  SEG-01            decisão (ADR-006)
C1  SEG-02            isolamento + suíte com duas contas
C2  SEG-03 + SEG-04   membros + sessões revogáveis
C3  SEG-05 + SEG-08   permissões + autoria
C4  SEG-06 + SEG-11   convite e tela Equipe + responsável
C5  SEG-07 + SEG-22   unidades + limites por plano
```

C1 e C2 dependem só do C0 e podem andar em paralelo, se houver duas frentes. O C5 não trava nenhum conjunto anterior e pode esperar a primeira clínica com filial.

### C0 · Decisão (SEG-01)

Entrega: `docs/decisions/ADR-006-organizacao-unidades-membros.md`, no padrão dos [ADRs existentes](../decisions/), aprovado pelo CTO. Sem código.

O ADR registra:

- `Tenant` é a Organização; nenhuma entidade nova.
- Membros conforme a decisão acima. Campos novos no `User`: `teamRole` (enum novo `TeamRole`: OWNER, ADMIN, AGENT, VIEWER), `active`, `deactivatedAt`, `deactivatedById`, `deactivationReason` e `sessionVersion`.
- `User.role` continua sendo o papel de plataforma (`OWNER` = cliente, `SUPERADMIN`). O enum não é renomeado, porque com `db push` isso vira perda de dados.
- `Tenant.ownerNames` (o decisor do relatório mensal) continua separado de `teamRole = OWNER`.
- Isolamento por **extensão do Prisma**, não por RLS. O `db push` não gerencia policies, o RLS pede uma transação por requisição, e worker e webhooks precisam de acesso de sistema.
- `Unit`: campos, fuso e expediente. O que passa a ser por unidade (número, agente que responde, `businessId` do Clinicorp, agenda) e o que fica na conta na primeira versão (Google, iCloud, Bitrix).
- As chaves únicas que mudam e a migração de cada uma. A principal é `WhatsappInstance @@unique([tenantId, provider])`.
- Os pontos de código afetados, a partir da tabela acima.

### C1 · Isolamento obrigatório e suíte com duas contas (SEG-02)

Vem antes porque C2 a C5 mexem em todos os guards: a suíte pega vazamento entre contas a cada push.

- Em [`prisma.ts`](../../src/lib/prisma.ts), uma extensão `$extends` com a lista dos modelos que têm `tenantId` (tirada do DMMF).
  - Consulta a esses modelos sem `tenantId` no `where` ou no `data` (ou sem a chave `tenantId_id`) **lança em teste** e **só registra em produção**, até a lista de casos zerar.
  - Saída explícita `systemScope(fn)`, com AsyncLocalStorage, para worker, webhooks, login, admin e MCP antes de resolver o token.
- Modelos filhos sem `tenantId` (`Message`, `BroadcastRecipient`, `WhatsappHistoryRecoveryItem`) ficam cobertos pela suíte, não pela extensão.
- `tests/isolamento.integration.test.ts`, no padrão de [`crm-foundation.integration.test.ts`](../../tests/crm-foundation.integration.test.ts): `describe.skipIf`, banco local com "test" no nome, contas A e B com `randomUUID` e limpeza no fim.
  - Áreas: conversas, contatos e leads, agenda, agentes, Disparos, relatórios e exportação (`/api/agents/[id]/export`, `/api/admin/tenants/[id]/export`).
  - MCP: ler, propor e excluir com o token de A em ids de B.
- CI: um job novo em [`deploy.yml`](../../.github/workflows/deploy.yml), com serviço Postgres pgvector, `prisma db push` no banco de teste e as suítes `*.integration.test.ts`, como portão do deploy. Como o fluxo é de commit direto na main, ele roda a cada push.

**Pronto quando:** uma consulta sem escopo falha na suíte; A recebe vazio ou 404 nos ids de B em todas as áreas; o job fica verde no CI.

### C2 · Membros, papéis e sessões revogáveis (SEG-03 + SEG-04)

Juntos porque mexem nos mesmos lugares: o `User` no schema (um `db push` só), o callback `jwt` de [`auth.ts`](../../src/auth.ts) e os guards de [`session.ts`](../../src/lib/session.ts).

- Schema com os campos do ADR. O script `scripts/membros-dono.ts` simula por padrão e só grava com `--apply`: todo usuário que não é superadmin vira `teamRole OWNER` e `active true`.
- Em `auth.ts`:
  - `sessionVersion` entra no JWT no login.
  - O callback `jwt` confere `active`, `sessionVersion`, `teamRole` e `tenantId` no banco, com cache de 60 s no [Redis](../../src/lib/redis.ts). Se divergir, a sessão cai.
  - `maxAge` de 7 dias, `updateAge` curto e expiração por inatividade de 12 h.
  - Antes de codar, ler `node_modules/next/dist/docs/` e confirmar em que runtime o [`proxy.ts`](../../src/proxy.ts) roda, porque ele chama `auth()`.
- Guards: `requireTenant` e `requireOwner` devolvem o membro (`userId`, `tenantId`, `teamRole`) e recusam inativo. Na personificação, o membro leva também o admin real (`actorUserId`), base do SEG-08.
- Helper único da equipe, `src/modules/team/members.ts` (`listTeamMembers`, `isActiveMember`), no lugar das consultas `role: "OWNER", usesProduct: true`. A leitura do grupo de transbordo ([`handoff-group.ts`](../../src/modules/agent-engine/handoff-group.ts)) passa a ignorar inativo.
- `sessionVersion` sobe ao trocar e redefinir a senha ([`configuracoes/actions.ts`](../../src/app/(dashboard)/configuracoes/actions.ts), [`password-reset.ts`](../../src/modules/auth/password-reset.ts), `adminSetUserPassword`) e no botão "Sair de todos os dispositivos" em `/configuracoes`. Os eventos vão para a `AuditLog`.

**Pronto quando:** as contas atuais entram como antes e aparecem como Dono; um inativo não passa em nenhum guard; trocar a senha no aparelho A derruba o B em até 60 s; o callback tem teste com versão divergente; a migração foi ensaiada num dump anonimizado.

### C3 · Permissões no servidor e autoria das mensagens (SEG-05 + SEG-08)

Juntos porque os dois passam por cada action: quem pode agir e em nome de quem fica gravado.

- SEG-05: a matriz do card (Dono, Admin, Atendente, Visualizador) em [`permissions.ts`](../../src/lib/permissions.ts) e `requirePermission(perm)` em `session.ts`, devolvendo o membro.
  - Ligar primeiro nos pontos únicos que já existem: `requireCrmSession`, `canEditCampaigns`, `requireBroadcastActor` e `requireProductAccess`.
  - Depois nos 34 arquivos com `requireTenant`, nas rotas `/api` e nas ferramentas do MCP. Criar token do MCP exige a permissão de configurar agente.
  - Menu ([`(dashboard)/layout.tsx`](../../src/app/(dashboard)/layout.tsx)) e botões leem a mesma matriz.
  - O Atendente vê todas as conversas da conta até existirem unidades (C5).
- Testes: uma asserção por célula da matriz. O [`autorizacao.test.ts`](../../tests/autorizacao.test.ts) passa a exigir `requirePermission`, ou uma porteira da área que o chame, em toda action exportada.
- SEG-08: `sendManualReply` grava `sentByUserId` e `sentVia: "panel"`; o `actorUserId` já chega até ela.
  - O mesmo vale para a resposta do CRM, para `returnToAiAndReply`, para Disparos (autor = `BroadcastCampaign.confirmedBy`) e para a retomada de pergunta (quem aprovou).
  - Na personificação, grava o admin real e marca como suporte.
  - A conversa e o card do CRM mostram "enviada por Fulano" ([`ConversationThread.tsx`](../../src/app/(dashboard)/conversas/ConversationThread.tsx), [`CrmLeadDetail.tsx`](../../src/app/(dashboard)/crm/CrmLeadDetail.tsx)).
  - Evento `conversation.message_sent` na trilha, sem o texto.

**Pronto quando:** um Atendente que chama a action de configurar agente recebe "sem permissão" (com teste); toda mensagem humana nova tem autor, com teste para cada caminho de envio; uma mensagem enviada na personificação aparece como do suporte.

### C4 · Convite, tela Equipe e responsável pela conversa (SEG-06 + SEG-11)

Juntos porque desativar alguém precisa devolver as conversas dessa pessoa, e "para quem transferir" passa a ser a equipe ativa.

- SEG-06: modelo `Invitation` (campos do card, `tokenHash`, validade de 72 h, uso único), no padrão de [`password-reset.ts`](../../src/modules/auth/password-reset.ts) e [`mail.ts`](../../src/lib/mail.ts).
  - Tela `/configuracoes/equipe`: lista, convidar, reenviar, cancelar, mudar papel, desativar com motivo e reativar.
  - Aceite em `/convite/[token]`, fora de `(guest)`, pelo mesmo motivo de `/redefinir-senha`.
  - Travas: não desativar o último Dono, Admin não altera Dono, ninguém desativa a si mesmo. Desativar sobe `sessionVersion`.
  - Tudo com `usuarios:gerenciar` e registrado na trilha. E-mail que já tem login no Fechai: convite recusado com mensagem clara.
  - A tela separa "papel na equipe" de "Papéis da conta (cliente · afiliado)", que já existe em [`RolesForm.tsx`](../../src/app/(dashboard)/configuracoes/RolesForm.tsx).
  - Formulários seguem o [guia de toasts](../../src/components/ui/toast/TOASTS.md) e usam o [`SelectMenu`](../../src/components/ui/select-menu.tsx).
- SEG-11, o que falta:
  - "Liberar para a fila": limpa o responsável, com histórico em `ConversationAssignment` e evento na trilha.
  - Filtros "Minhas" e "Sem responsável" na lista de `/conversas`.
  - Transferir só para membro ativo com `conversas:atender`, trocando as checagens `role: "OWNER"` de [`assignments.ts`](../../src/modules/crm/assignments.ts), [`handoff-panel.ts`](../../src/modules/crm/handoff-panel.ts) e [`lead-detail-actions.ts`](../../src/modules/crm/lead-detail-actions.ts).
  - Desativar um membro devolve as conversas abertas dele para a fila.

**Pronto quando:** o convite expira em 72 h e só pode ser usado uma vez (com teste); um desativado não entra, e o nome dele continua nas mensagens e na trilha; "Minhas" mostra só as conversas do usuário; nenhum desativado fica com conversa aberta.

### C5 · Unidades e limites por plano (SEG-07 + SEG-22)

O maior conjunto, e o único que muda a regra de canais do WhatsApp ("uma linha por provedor"). Sai em quatro entregas:

1. **Schema e migração.** `Unit`, com a "Unidade principal" criada em toda conta; `WhatsappInstance.unitId` com unicidade pelo número; `Conversation.whatsappInstanceId`; unidades permitidas por membro. Ensaiar o `db push` num Postgres pgvector descartável, porque há índice único novo.
2. **Canal pela instância.** O nome da instância Evolution passa a ser por linha, não mais pelo `tenantId`. Os webhooks resolvem instância → unidade → agente, e os 18 leitores de `whatsappProvider` passam a usar a instância da conversa ([`instances.ts`](../../src/modules/whatsapp/instances.ts)). Continua valendo: responde pelo número em que o contato escreveu e, com ele fora do ar, espera.
3. **Agenda e integrações por unidade**, conforme o ADR: `businessId` do Clinicorp, agente e lembretes da unidade.
4. **Filtro por unidade** em Conversas, Agenda e Relatórios. O Atendente vê só as unidades dele, um escopo somado às permissões do C3.

- SEG-22: `maxUsers`, `maxUnits` e `maxWhatsappNumbers` em [`plans.ts`](../../src/modules/billing/plans.ts), com overrides no `Tenant` no mesmo desenho de `messageLimitOverride` ([`admin/service.ts`](../../src/modules/admin/service.ts), [`TenantRow.tsx`](../../src/app/(admin)/admin/contas/TenantRow.tsx), trilha e [`revert.ts`](../../src/modules/admin/audit-revert.ts)).
  - Checagem no servidor ao convidar ou reativar, ao criar unidade e ao conectar número; uso visível em `/configuracoes`.
  - Antes do deploy, um script confere que nenhuma conta fica acima do limite.
- Atualizar o `AGENTS.md` e o [README do WhatsApp](../../src/modules/whatsapp/README.md), onde "uma linha por provedor" deixa de valer.

**Pronto quando:** duas unidades com dois números QR respondem cada contato pelo número certo (com teste); as contas atuais funcionam sem configurar nada; o Atendente da unidade A não vê conversas da B; o convite além do limite é recusado, e o override do admin vence o plano.

## Regras para todos os conjuntos

- Mudança de schema: `db push` + `generate` nos dois processos (web e worker). Índice único novo: ensaiar antes num Postgres pgvector descartável, porque o `deploy.sh` recusa sem `--accept-data-loss`.
- Migração de dados por script em `scripts/`, que simula por padrão e só grava com `--apply`.
- Commit direto na main, sem branch nem PR.
- Validação com `npx tsc --noEmit`, `npm run lint`, `npm test` e as suítes de integração num banco local de teste ([`test-environment.ts`](../../scripts/test-environment.ts), `npm run test:db:prepare`). A conferência da tela fica com o Márcio.
- Documentação de cada conjunto pela [skill de docs](../../.claude/skills/docs/SKILL.md), mais uma seção nova no [`AGENTS.md`](../../AGENTS.md) ("Working in equipe e permissões").
- Cada conjunto pode rodar com `/card` (planejador → desenvolvedor → revisor → documentador).

## Verificação de ponta a ponta (ao fim do C4)

- Banco de teste com a conta A (Dono, Atendente e Visualizador) e a conta B: suíte de integração verde.
- O Atendente responde e assume conversa, e recebe "sem permissão" ao tentar configurar o agente. O Visualizador só lê.
- O Dono desativa o Atendente: a sessão dele cai em até 60 s, as conversas voltam para a fila e as mensagens antigas continuam com o nome dele.
- Na personificação, a mensagem enviada aparece como do suporte.

## Ordem dos cards no Operum

Os dez cards estavam no backlog do projeto **Fechai** em 30/11/2026, sem sprint. Use os códigos na busca do projeto.

| Card | Conjunto | Depende de | O que já existe |
| --- | --- | --- | --- |
| SEG-01 | C0 | — | Nada. O relatório citado no card não está no repositório. |
| SEG-02 | C1 | SEG-01 | Testes com contas A e B do CRM, fora do CI. |
| SEG-03 | C2 | SEG-01 | `TeamMemberWhatsapp` por pessoa; nenhum papel além de `OWNER`. |
| SEG-04 | C2 | SEG-03 | Nada; pendência registrada no README de autenticação. |
| SEG-05 | C3 | SEG-03 | `permissions.ts` com `crm:ver` e `canEditCampaigns()`. |
| SEG-08 | C3 | SEG-03 | `sentByUserId` e `sentVia`, gravados só na resposta pelo celular. |
| SEG-06 | C4 | SEG-04, SEG-05 | Nada. |
| SEG-11 | C4 | SEG-05, SEG-08 | Assumir, transferir, devolver e histórico (CRM-07, 08 e 09). |
| SEG-07 | C5 | SEG-01, SEG-03 | Nada. |
| SEG-22 | C5 | SEG-06, SEG-07 | Override de mensagens e preço, como modelo. |

## Continuidade para a próxima IA

1. Ler o [`AGENTS.md`](../../AGENTS.md), este plano e os cards do conjunto. Conferir o diff atual e as mudanças recentes dos cards antes de editar.
2. Começar pelo C0. Nenhum schema muda antes do ADR-006 aprovado.
3. Rodar cada conjunto com `/card`, um card por vez, respeitando a ordem da tabela acima.
4. Ao terminar um conjunto, atualizar aqui o estado, os arquivos alterados, os testes executados e o próximo passo. Anotar decisões novas em "Decisões já tomadas", com referência ao card.

### Estado da implementação

C0: o [ADR-006](../decisions/ADR-006-organizacao-unidades-membros.md) foi escrito em 30/11/2026 e aguarda aprovação do CTO. Além das decisões do plano, ele propõe permissões para as áreas que nasceram depois do card SEG-05 (CRM, Campanhas, Perguntas sem resposta e edição do contato). Essas propostas precisam ser confirmadas na aprovação.

**C1 (SEG-02) implementado em 30/11/2026**, sem commit:

- [`tenant-scope.ts`](../../src/lib/tenant-scope.ts): regra do escopo, `systemScope` (que também executa a consulta preguiçosa do Prisma dentro do escopo), `systemClient` para preparação de dados e scripts, e `markSystemProcess` (usado pelo worker). Modos: `throw` nos testes, `log` no desenvolvimento, `off` em produção até o inventário zerar.
- [`prisma.ts`](../../src/lib/prisma.ts) aplica a extensão sem mudar o tipo exportado.
- Cerca de 90 consultas passaram a levar `tenantId` (codemod com o compilador do TypeScript, só onde havia `tenantId` no escopo, mais ajustes à mão). `getScheduleConfig`, `getFollowUpConfig`, `getHandoffConfig` e `setConversationChannel` recebem a conta.
- Buscas entre contas por natureza ficaram em `systemScope`: webhooks da Evolution e da Meta, token do MCP, papéis do usuário da sessão, decisão de proposta do MCP, varreduras de prazo e de devolução automática do transbordo.
- Disparos: cancelar, pausar e descartar respondem "não encontrado" para disparo de outra conta.
- [`isolamento.integration.test.ts`](../../tests/isolamento.integration.test.ts): contas A e B em conversas, contatos, agenda, agentes e exportação, Disparos, relatórios e MCP. Os dois testes de CRM no banco usam `systemClient` só na preparação.
- CI: job `integracao` em [`deploy.yml`](../../.github/workflows/deploy.yml), com Postgres pgvector e Redis, como portão do deploy.
- Validação: `tsc` limpo; 3.080 testes da suíte padrão; 49 de integração no `saas_test` local (7 de isolamento e 42 de CRM), com a extensão em `throw`.

**C2 (SEG-03 + SEG-04) implementado em 30/11/2026**, sem commit:

- Schema: enum `TeamRole` e, no `User`, `teamRole` (padrão Dono), `active`, `deactivatedAt/ById/Reason`, `sessionVersion` e `lastSeenAt`. Sem script: o padrão da coluna faz toda conta atual virar Dono.
- [`session-state.ts`](../../src/modules/auth/session-state.ts): a regra `sessionProblem`, a renovação `renewSessionToken` (cache de 60 s no Redis, que desiste em 300 ms e lê o banco), `revokeSessions` e `touchLastSeen`. Sessão de 12 h sem uso e no máximo 7 dias.
- [`auth.ts`](../../src/auth.ts): versão no JWT, renovação conferida e acesso desativado recusado depois da senha certa (mensagem "acesso desativado" só para quem acertou a senha).
- Guards: `requireTenant` devolve `member` (papel e, na personificação, o admin real em `actorUserId`). Equipe única em [`team/members.ts`](../../src/modules/team/members.ts); quem é desativado sai das listas e do grupo de transbordo.
- A versão das sessões sobe ao trocar e redefinir a senha (inclusive pelo admin) e em "Sair de todos os dispositivos" (`/configuracoes`). "Esqueci a senha" não manda link para acesso desativado.

**C3 (SEG-05 + SEG-08) implementado em 30/11 e 01/12/2026**, sem commit:

- [`permissions.ts`](../../src/lib/permissions.ts): 17 permissões e a matriz por papel (o card mais CRM, relatórios e perguntas). `requirePermission`, `requirePagePermission` e `assertPermission` em [`session.ts`](../../src/lib/session.ts). Papel ausente vale Dono (sessão antiga); papel inválido não tem permissão.
- Todas as actions e rotas do painel conferem a permissão, e os layouts de área devolvem 404 sem ela. Menu filtrado pela mesma matriz no layout do painel; o wizard de configuração inicial é só de quem gerencia a conta.
- Telas de Conversas, Contatos e CRM sem controles de escrita para quem só lê; Configurações mostra área de atendimento e números bloqueados só para quem pode alterá-los.
- SEG-08: `Message.sentVia` = `panel`, `support` (personificação, autor = admin real), `phone`, `broadcast` (autor = quem confirmou) ou `resume`. Evento `conversation.message_sent` na trilha, sem o texto. Conversa e CRM mostram o autor, inclusive quem já foi desativado.
- Testes: `permissoes.test.ts` (uma asserção por célula e a recusa ao Atendente), regra estática em `autorizacao.test.ts` (toda action exportada confere permissão) e `tests/helpers/session-mock.ts` para os testes que simulam a sessão.
- Validação: `tsc` limpo; 3.278 testes da suíte padrão; 49 de integração no `saas_test`.

**C4 (SEG-06 + SEG-11) implementado em 01/12/2026**, sem commit:

- Schema: `Invitation` (`tokenHash` único, 72 h, `unitIds`, quem convidou). [`invitations.ts`](../../src/modules/team/invitations.ts) cria, renova (link novo), cancela e aceita na mesma transação que cria o login (uso único); e-mail com login em qualquer conta é recusado.
- Tela [`/configuracoes/equipe`](../../src/app/(dashboard)/configuracoes/equipe/page.tsx) (`usuarios:gerenciar`): pessoas, papel, unidades, desativar com motivo, reativar, convites em aberto (reenviar, cancelar, copiar o link quando o e-mail não sai) e unidades. Aceite em [`/convite/[token]`](../../src/app/(auth)/convite/[token]/page.tsx), fora de `(guest)`, com nome e senha forte. Card "Equipe" com o uso dos limites em `/configuracoes`.
- Travas em [`manage.ts`](../../src/modules/team/manage.ts): a si mesmo, Admin x Dono, último Dono. Mudar papel e desativar sobem a versão das sessões; desativar devolve as conversas para a fila.
- SEG-11: "Liberar para a fila" (`releaseConversation`, histórico em `ConversationAssignment` e `handoff.released` na trilha), filtros "Minhas" e "Sem responsável" em `/conversas`, e só quem tem `conversas:atender` recebe ou passa atendimento.
- Liberar para a fila abre uma espera nova (fechado em 02/12/2026, ver abaixo).

**C5 (SEG-07 + SEG-22) implementado em 01/12/2026**, sem commit:

- Schema: `Unit`, `UserUnit`, `WhatsappInstance.unitId` com `@@unique([tenantId, provider, unitId])`, `Conversation.whatsappInstanceId`, `Appointment.unitId`, `Agent.units` e os overrides de limite no `Tenant`. [`prisma/manual/004-unidades.sql`](../../prisma/manual/004-unidades.sql) roda no `deploy.sh` antes do `db push` (ensaiado no `saas_test`).
- [`units.ts`](../../src/modules/units/units.ts): unidade principal criada na primeira leitura (trava por conta) e dona das linhas de antes; `resolveUnitId` nunca devolve unidade de outra conta; `conversationUnitWhere` filtra Conversas (lista, detalhe e actions) para quem tem unidade marcada.
- Canais: nome de instância por unidade na Evolution (a principal mantém `tenant_<id>`), seletor de unidade em `/integracoes` (só com mais de uma), webhook grava a linha exata e o agente da unidade, envios usam a linha da conversa, monitor de saúde por `id`, cadastro oficial da Meta guarda a unidade na tentativa.
- Clinicorp: a consulta da unidade com `clinicorpBusinessId` vai para essa unidade do Clinicorp.
- SEG-22: `maxUsers`, `maxUnits` e `maxWhatsappNumbers` por plano em [`plans.ts`](../../src/modules/billing/plans.ts), override do admin em `/admin/contas` (trilha `admin.team_limits_changed`, reversível), checagem ao convidar, reativar, criar e reativar unidade e conectar número. [`scripts/limites-equipe.ts`](../../scripts/limites-equipe.ts) lista contas acima do limite antes do deploy (só lê).
- Google, iCloud e Bitrix continuam da conta, como o ADR prevê. O restante que ficou de fora do C5 foi fechado em 02/12/2026 (abaixo).
- Testes: [`equipe-unidades.integration.test.ts`](../../tests/equipe-unidades.integration.test.ts) (convite de uso único com unidades, travas, desativar e devolver conversas, liberar para a fila, unidade principal concorrente, escopo do Atendente por unidade, limites e override) e `tests/helpers/units-mock.ts` para os testes que mockam o Prisma.
- Validação: `tsc` limpo; lint limpo nos arquivos alterados; 3.291 testes da suíte padrão; 57 de integração no `saas_test` com a extensão em `throw`.

**Pendências dos cards fechadas em 02/12/2026**, sem commit:

- SEG-07, Agenda por unidade: `?unidade=` na `/agenda` (seletor só com mais de uma unidade), consultas e clínicas do Clinicorp do recorte, contatos recentes do recorte e a unidade escolhida na consulta marcada à mão. O pulso de 15s calcula a versão pelo mesmo recorte (`agendaUnitScope`), e as actions da agenda conferem a unidade de quem age.
- SEG-07, cada unidade é uma agenda: conflito e horários livres do agente olham a cadeira da unidade da conversa e a clínica do Clinicorp dela ([`agendaUnit`](../../src/modules/units/units.ts), [`agenda-unit.ts`](../../src/modules/agent-engine/agenda-unit.ts)); remarcar fica na unidade da consulta. Noutra clínica o profissional fixado na integração não vale (`forBusiness`, `clinicorpTargetFor`). Conta com uma unidade só não muda.
- SEG-07, Relatórios por unidade: a visão operacional e o CSV recebem o recorte (`computePeriodReport(..., { units })`); quem tem unidade marcada vê só essa visão.
- SEG-07, Conversas: seletor de unidade e contagens das abas no mesmo recorte da lista.
- SEG-07, canais: Disparos saem pelo número em que foram preparados, e sem número pelo da unidade principal (antes, com dois números da Meta, um ao acaso). O lembrete das consultas marcadas direto no Clinicorp lê as clínicas de todas as unidades e usa a linha exata da conversa do paciente.
- SEG-07, migração: [`scripts/unidade-principal.ts`](../../scripts/unidade-principal.ts) cria a principal de todas as contas e adota os números sem unidade (simula por padrão; ensaiado no `saas_test`). Tornar `WhatsappInstance.unitId` obrigatório é um deploy seguinte, depois de rodar o script em produção.
- SEG-11: liberar para a fila abre uma espera nova (`HandoffNotice`, gatilho `release`), então o prazo e a devolução automática voltam a contar; com grupo, o aviso cita a espera anterior e vira o aviso da nova ("assumo" citando ele assume).
- SEG-02: a trava de escopo passa a `log` em produção (inventário por ponto do código, sem dados). O `throw` em produção depende desse inventário zerar.
- Testes: [`unidades-agenda.integration.test.ts`](../../tests/unidades-agenda.integration.test.ts) (dois números QR em duas unidades, resposta pelo número certo e espera com o número fora do ar; agenda por unidade; recortes; relatório por unidade; espera nova ao liberar).
- Validação: `tsc` e lint limpos; 3.291 testes da suíte padrão; 63 de integração no `saas_test` com a trava em `throw`.
- Continuam fora (decisões abertas, não pendência de código): aprovação do ADR pelo CTO; ensaio da migração num dump de produção anonimizado; criar disparo pelo número de outra unidade (seletor de número e modelos de cada conta da Meta).

### Identificadores para consulta no Operum

Projeto Fechai `cmt79lg3u000801o9mtscmwc6`. Cards SEG-01 `cmwectsro000a01t8pm1q9m7o`, SEG-02 `cmwectsw7000c01t85hfgwkw8`, SEG-03 `cmwectt03000e01t8lolyezag`, SEG-04 `cmwecunls000g01t80fp301qf`, SEG-05 `cmwecunoy000i01t8p2s9jsf3`, SEG-06 `cmwecuns4000k01t8k4w62soj`, SEG-07 `cmwecuub8000n01t8uwu0r1g6`, SEG-08 `cmwecv03r000p01t874r94e5e`, SEG-11 `cmwecvk9m000v01t820lklcvj` e SEG-22 `cmwecy59r001h01t8ixqpjx8k`.
