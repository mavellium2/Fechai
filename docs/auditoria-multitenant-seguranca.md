# Auditoria de arquitetura e segurança — multi-usuário, permissões e LGPD

- **Data:** 12/11/2026
- **Base analisada:** `origin/main` em `b709974` (somente leitura; nenhum código alterado)
- **Destino:** Márcio (CTO), para implementação. As tarefas estão no Operum, projeto Fechai, com o prefixo `SEG-`.

## Resumo

O Fechai **já tem tenant**. O modelo `Tenant` (`prisma/schema.prisma:31`) é dono de todos os dados, e `User.tenantId` liga cada login a uma conta. Os guards `requireTenant`/`requireOwner` (`src/lib/session.ts`) entregam o `tenantId` a todas as actions. Existe também um teste estático que exige guard e `tenantId` em toda Server Action (`tests/autorizacao.test.ts`).

O problema real é outro: **o tenant comporta um login só**. A conta nasce com um único `User` (`src/modules/tenants/provision.ts:104`) e não existe outro caminho que crie usuário. `UserRole` tem só `OWNER` e `SUPERADMIN`, e nenhuma action verifica papel dentro da conta. Por isso a recepção e os dentistas dividem a mesma senha, e a trilha de auditoria registra todos como a mesma pessoa.

Já existem: trilha de auditoria com antes/depois, IP e personificação marcada; limite de tentativas de login e bloqueio de IP; recuperação de senha com token em hash e prazo de 30 min; segredos de terceiros cifrados com AES-256-GCM; personificação assinada com prazo de 30 min; monitor de saúde do WhatsApp com registro de incidentes; backup diário com `pg_dump`.

Os riscos mais graves encontrados:

1. **Áudios de pacientes numa CDN pública.** As mensagens de voz recebidas são enviadas à Bunny com caminho previsível (`voz/<tenantId>/<conversationId>/<timestamp>`) e servidas por URL pública sem assinatura (`src/modules/voice/storage.ts:29`, `src/modules/whatsapp/process-incoming.ts`). Áudio de paciente pode conter dado de saúde.
2. **Trilha de auditoria apagável.** O superadmin exclui entradas da trilha sem deixar registro (`deleteAuditEvent`, `src/app/(admin)/actions.ts:951`; `src/modules/audit/delete.ts`). Isso anula o não repúdio.
3. **Sessão sem revogação.** É JWT com o prazo padrão do Auth.js (30 dias), e papel e tenant ficam congelados no token. Trocar a senha não derruba as outras sessões (`src/modules/auth/README.md:82-90`). Desativar um usuário, quando existir, não terá efeito até o token expirar.
4. **Backup só no mesmo servidor.** São 3 diários e 1 mensal em `./backups` na própria VPS (`scripts/backup-daemon.ts:8`). Sem chave configurada, o backup é gravado sem criptografia (`scripts/backup.ts:79`). O banco da Evolution (sessões do WhatsApp) não entra, e não há teste de restauração.
5. **Sem direito do titular.** Não há exportação nem exclusão de um paciente: só se apaga conversa de teste (`src/app/(dashboard)/conversas/actions.ts:304`). Também não há política de retenção: conversas, áudios e tentativas de login ficam para sempre.

## Situação por tema

| # | Tema | Status | Principal risco | Prioridade |
|---|------|--------|-----------------|------------|
| 1 | Organização e isolamento | Parcial | Isolamento depende de disciplina; nenhum teste executa a consulta com duas contas no banco | Alta |
| 2 | Unidades | Inexistente | Integrações e WhatsApp são únicos por conta (`@@unique`/`@unique` em `tenantId`) | Alta (decidir antes do 3) |
| 3 | Vários usuários | Inexistente | Login compartilhado; desligar uma pessoa exige trocar a senha de todos | Alta |
| 4 | Papéis e permissões | Inexistente | Quem entra pode tudo: agente, integrações, disparos, cobrança | Alta |
| 5 | Auditoria e não repúdio | Parcial | Logs apagáveis; mensagem humana sem autor; cliente não vê a trilha | Alta |
| 6 | Autenticação | Parcial | Sessão de 30 dias sem revogação; sem 2FA; tokens do Google Agenda em texto puro | Média (revogação sobe para Alta) |
| 7 | Atribuição de conversas | Inexistente | Transbordo é só um sinal `needsHuman`, sem responsável | Média |
| 8 | Acesso de suporte | Parcial | Sem motivo, aviso ao cliente nem limite do que o suporte vê | Média |
| 9 | LGPD e dados de saúde | Parcial | Áudio público, sem exclusão/exportação por paciente, sem retenção, PostHog no painel | Alta |
| 10 | Planos e limites | Parcial | Plano limita mensagens e agentes, não usuários nem números | Baixa |
| 11 | Backup e recuperação | Parcial | Cópias só na mesma VPS; Evolution fora; restauração nunca testada | **Alta** (sobe da baixa) |
| 12 | Continuidade do WhatsApp | Parcial | Monitor e incidentes existem; banimento não é tratado à parte e não há plano de contingência | Baixa |

## Detalhes e evidências

### 1. Organização (tenant) e isolamento

**Hoje**
- `Tenant` é a organização e tem relação com todos os dados de negócio: agentes, leads, conversas, agendamentos, integrações, disparos e relatórios. Exceções:
  - `Message` não tem `tenantId`. Herda a conta pela `Conversation`, e toda leitura passa por ela.
  - `AuditLog.tenantId` é opcional, de propósito (`SetNull`).
- `ARCHITECTURE.md` define a regra "toda query filtra por `tenantId`". Os guards ficam em `src/lib/session.ts`. O padrão observado é ler com `findFirst({ where: { id, tenantId } })` e depois gravar por `id` (ex.: `src/app/(dashboard)/agentes/actions.ts`).
- `tests/autorizacao.test.ts` lê o código-fonte e trava a disciplina: há guard em toda action, e `updateMany` usa `tenantId`.
- Webhooks:
  - Evolution: segredo global `WHATSAPP_WEBHOOK_SECRET`, comparado com `timingSafeEqual`.
  - Meta: valida a `X-Hub-Signature-256`.
  - Stripe: valida a assinatura com `constructEvent`.

**Lacunas**
- O isolamento é por convenção. Nenhuma camada impede uma consulta nova sem `tenantId`: não há extensão do Prisma nem RLS no Postgres.
- Não há teste de integração com duas contas no banco provando que A não lê nem altera dados de B.
- `User.email` é `@unique` global, então uma pessoa só pode pertencer a uma conta. Um dentista que atende em duas clínicas, ou um atendente da Mavellium, não cabe nesse modelo.

**Fazer**
- Manter `Tenant` como Organização. Não é preciso criar outra entidade: a conta atual já é a organização.
- Isolar por escopo obrigatório: extensão do Prisma que injeta e exige `tenantId` nos modelos com tenant, ou RLS no Postgres. A primeira é menos invasiva com Prisma 6.
- Criar testes de integração com duas organizações no banco de teste (`saas_test`): leitura, escrita, exclusão, exportação, relatórios e MCP.
- Migração: cada conta atual vira uma organização (já é), e o login atual vira Dono (ver tema 3).

### 2. Unidades

**Hoje**, o vínculo "um por conta" está em vários pontos do schema:
- `WhatsappInstance`: `@@unique([tenantId, provider])`, ou seja, um número por provedor por conta.
- `CalendarIntegration`, `ClinicorpIntegration`, `IcloudCalendarIntegration` e `BitrixIntegration`: `tenantId @unique`.
- `ScheduleConfig` e `CalendarFeatures` também são por conta.
- `Conversation.whatsappProvider` identifica o canal pelo provedor, não pelo número.

O Clinicorp já prevê "conta de grupo/franquia" com `businessId` (`schema.prisma`, `ClinicorpIntegration`).

**Impacto no schema**: alto. Unidade é o que muda as chaves únicas, por isso deve ser **decidida antes** de implementar membros e papéis. Um papel pode ser "atendente da unidade X".

**Fazer**
- Criar o modelo `Unit` (`tenantId`, nome, endereço, fuso, expediente).
- `WhatsappInstance` passa a ter `unitId` e unicidade por número (`metaPhoneNumberId`/`externalId`), não por `(tenantId, provider)`.
- A conversa grava a instância (`whatsappInstanceId`), não só o provedor.
- Agenda e integrações passam a ser por unidade quando fizer sentido; o Clinicorp já tem `businessId`.
- Migração: cada conta ganha a "Unidade principal", e os registros atuais apontam para ela.
- Impacto no código: `listWhatsappChannels`/`pickWhatsappChannel` (`modules/whatsapp/instances.ts`), webhooks, monitor de saúde, lembretes, Disparos e relatórios por unidade.

### 3. Vários usuários por organização

**Hoje**
- Só `provision.ts` cria usuário (um por conta). Não há convite, nem tela de equipe, nem ativo/inativo.
- Excluir a conta apaga os usuários em cascata (`onDelete: Cascade`).

**Fazer**
- Criar `Membership` (usuário × organização × papel × unidades × `active` × `deactivatedAt`/motivo), ou ao menos `User.active` + papel por organização se o e-mail continuar único.
- Convite por e-mail com token em hash, validade de 72h e uso único (mesmo padrão de `PasswordResetToken`), aceite com definição de senha e reenvio/cancelamento.
- Desativar sem apagar: a mensagem, o log e a atribuição continuam apontando para o usuário. Desativar revoga as sessões (tema 6).
- Migração: o `User` atual de cada conta vira membro **Dono**.

### 4. Papéis e permissões (RBAC)

**Hoje**: `UserRole` = `OWNER | SUPERADMIN`. Nenhuma checagem de papel dentro da conta; `requireTenant()` aparece em 88 pontos e libera tudo.

**Matriz proposta**

| Permissão | Dono | Admin | Atendente | Visualizador |
|---|:-:|:-:|:-:|:-:|
| Ver conversas e contatos | ✓ | ✓ | ✓ (da sua unidade) | ✓ (somente leitura) |
| Assumir, responder e transferir conversa | ✓ | ✓ | ✓ | — |
| Agenda: criar, remarcar, cancelar | ✓ | ✓ | ✓ | — |
| Configurar agente, base de conhecimento, ações | ✓ | ✓ | — | — |
| Integrações (WhatsApp, Clinicorp, Google, iCloud, Bitrix) | ✓ | ✓ | — | — |
| Disparos (criar e enviar) | ✓ | ✓ | — | — |
| Ver relatórios e financeiro | ✓ | ✓ | — | ✓ |
| Exportar ou excluir dados de paciente (LGPD) | ✓ | ✓ | — | — |
| Gerenciar usuários e papéis | ✓ | ✓ (exceto Dono) | — | — |
| Ver histórico de auditoria | ✓ | ✓ | — | — |
| Plano e cobrança, excluir a organização | ✓ | — | — | — |

**Fazer**
- Criar o catálogo de permissões em código e `requirePermission(perm)` no servidor (actions, rotas `/api`, MCP).
- O menu só esconde o que já foi barrado no servidor.
- Estender `tests/autorizacao.test.ts` para exigir `requirePermission` em toda action.
- Testes de unidade da matriz.

### 5. Auditoria e não repúdio

**Hoje**
- `AuditLog` guarda quem, papel, personificação, evento, alvo, antes/depois, IP e user agent (`src/modules/audit/log.ts:53`).
- O catálogo de eventos fica em `src/modules/audit/events.ts`.
- A tela existe só para o superadmin (`/admin/configuracoes/historico`).

**Lacunas**
- O superadmin apaga entradas (`src/modules/audit/delete.ts`). Nada no banco impede `UPDATE`/`DELETE`.
- `Message.sentBy` é texto ("human"/"ai") sem usuário (`sendManualReply`, `src/modules/agent-engine/conversation.ts`). As mensagens humanas também não geram evento de auditoria.
- A gravação falha em silêncio (`console.error`) por contrato. É aceitável, mas precisa de alerta quando falhar.

**Fazer**
- Tornar a trilha só de inserção:
  - remover a exclusão;
  - trigger no Postgres que recusa `UPDATE`/`DELETE` em `AuditLog`, exceto o campo de reversão, ou mover a reversão para uma linha nova;
  - cadeia de hash (`prevHash`) para detectar adulteração.
- `Message.sentByUserId` em toda mensagem humana: manual, áudio manual, Disparos, retomada de pergunta.
- Eventos para: assumir/transferir conversa, mensagem humana, exportação e exclusão LGPD, convites e papéis.
- Tela de histórico no painel do cliente (Dono/Admin), com filtro por pessoa, período e tipo, sem segredos (`redact.ts` já existe).

### 6. Segurança de autenticação

**Hoje**
- Política de senha forte em senha nova (`src/lib/password.ts`, `password-schema.ts`), bcrypt custo 12 com hash falso contra enumeração (`src/auth.ts`).
- Limite de tentativas por e-mail+IP e por IP (`src/lib/login-throttle.ts`), bloqueio manual de IP e `LoginAttempt`.
- Redefinição de senha com token em hash, 30 min, uso único.
- Login com Google só para conta existente, com e-mail verificado.
- Segredos de terceiros cifrados (`src/lib/crypto.ts`: Meta, Clinicorp, iCloud, Bitrix, credenciais de IA).

**Lacunas**
- A sessão JWT dura 30 dias (sem `maxAge`), sem `sessionVersion`. Não dá para revogar ao trocar a senha, desativar o usuário ou perder o aparelho.
- Sem 2FA, nem para o superadmin, que pode personificar qualquer cliente.
- **Tokens do Google Agenda (`accessToken`/`refreshToken`) em texto puro** (`src/modules/scheduling/google.ts:104-145`).

**Fazer**
- `maxAge` menor (ex.: 12h de inatividade, 7 dias no máximo), `sessionVersion` no usuário conferido na renovação (custo de uma leitura indexada, com cache curto no Redis), "sair de todos os dispositivos".
- TOTP opcional para clientes e **obrigatório** para o superadmin, com códigos de recuperação.
- Cifrar os tokens do Google com `encryptSecret`, com migração dos existentes.

### 7. Atribuição de conversas

**Hoje**: o transbordo só liga `needsHuman`/`agentPaused` em `Conversation`; não há responsável. O aviso vai para um grupo do WhatsApp.

**Fazer**
- Criar `Conversation.assignedUserId` + `assignedAt` e o histórico de atribuições (tabela ou evento de auditoria).
- Ações: assumir, transferir para outra pessoa, liberar.
- Filtro "minhas conversas", com o responsável visível na lista.
- Responder uma conversa de outra pessoa exige assumir antes, ou registra quem respondeu.
- É a base do módulo Transbordo + CRM.

### 8. Acesso de suporte da Mavellium

**Hoje**: a personificação existe e é bem feita tecnicamente (`src/lib/impersonation.ts`):
- cookie assinado com prazo de 30 min dentro do payload;
- registra `admin.impersonated`/`admin.impersonation_ended`;
- os eventos durante a personificação ficam com o admin como ator e `impersonated: true`.

**Lacunas**: não pede motivo, não avisa o cliente, dá acesso total (inclusive conversas com dado de saúde), e o cliente não vê que houve acesso.

**Fazer**
- Motivo obrigatório (ticket).
- Aviso ao Dono por e-mail/painel.
- Modo somente leitura por padrão; escrita com justificativa à parte.
- Opção de exigir aprovação do Dono para ver conversas.
- Lista de acessos de suporte na tela de histórico do cliente.
- 2FA obrigatório para quem personifica.

### 9. LGPD com dados de saúde

**Técnico — hoje**
- Mascaramento para quem não é da clínica em `/admin/perguntas` (`src/modules/knowledge-gaps/mask.ts`).
- Relatórios sem nome/telefone por regra.
- Segredos cifrados.
- Exportação da conta inteira só pelo superadmin (`src/modules/admin/tenant-export.ts`).
- Página `/privacidade`.

**Técnico — lacunas**
- Áudio de paciente em CDN pública (ver resumo).
- Não há exportação nem exclusão **por paciente** (direito do titular). A exclusão precisa alcançar mensagens, áudios na Bunny, agendamentos, espelhos (Google/iCloud/Clinicorp/Bitrix) e insights.
- Sem retenção: conversas, áudios, `LoginAttempt` e `AuditLog` sem prazo.
- 220 chamadas `console.*` em `src/` e `workers/`. Algumas imprimem o corpo da resposta de terceiros (ex.: `src/modules/scheduling/google.ts:204` imprime a resposta do Google Agenda, que pode conter o título do evento com o nome do paciente). Falta uma regra única de mascaramento.
- PostHog no navegador em todo o painel com as opções padrão (`instrumentation-client.ts`): captura automática e possivelmente gravação de sessão, conforme o projeto PostHog. Isso pode enviar texto de conversas a terceiro fora do Brasil. **Verificar a configuração do projeto PostHog** e desligar captura/gravação nas telas com dados de paciente.
- Criptografia em trânsito: HTTPS pelo Traefik. Em repouso: depende do disco da VPS. Não há cifra por coluna no conteúdo das mensagens; avaliar para `Message.content` só depois de resolver os itens acima, pelo custo na busca.

**Jurídico (fora do código, para o jurídico/diretoria)**
- Contrato de operador (DPA) com cada clínica: a clínica é controladora, a Mavellium é operadora.
- Lista de suboperadores com contrato e transferência internacional: provedores de IA (OpenAI e outros da cadeia), Bunny, Meta, Evolution (self-hosted), Resend, PostHog, Stripe, Fish Audio.
- RIPD (relatório de impacto) por tratar dado de saúde.
- Base legal e aviso ao paciente no primeiro contato.
- Encarregado (DPO) e canal do titular.
- Prazos de retenção definidos com as clínicas.

### 10. Planos e limites

**Hoje**: `src/modules/billing/plans.ts` limita `messagesPerMonth` e `maxAgents` por plano.

**Fazer**: `maxUsers` e `maxWhatsappNumbers` (e `maxUnits`) no plano, override por conta no admin como já existe para mensagens, e checagem no servidor no convite e na conexão de número. Sem cobrança por enquanto.

### 11. Backup e recuperação

**Hoje**
- `scripts/backup-daemon.ts` (systemd, `deploy/BACKUP_SERVICE.md`): diário às 02:00 com 3 cópias, mensal com 1, na mesma VPS.
- Criptografia opcional (`BACKUP_ENCRYPTION_KEY`; sem ela grava em texto).
- `scripts/restore.ts` existe.

**Lacunas**
- Sem cópia fora do servidor: perder a VPS é perder tudo.
- Retenção curta (3 dias).
- Não há prova de restauração nem RTO/RPO definidos.
- O banco da Evolution (`evolution-postgres`) fica fora: perdê-lo exige reconectar o QR de todas as clínicas.

**Fazer**
- Cópia cifrada obrigatória fora da VPS (bucket S3/Bunny Storage em outra região), com retenção 7 diários + 4 semanais + 6 mensais.
- Incluir o banco da Evolution.
- Alerta quando o backup falhar.
- Restauração testada todo mês num ambiente separado, com tempo medido e RTO/RPO documentados.

### 12. Continuidade do WhatsApp

**Hoje**
- Monitor de saúde por provedor no worker, com alerta por e-mail e cooldown (`src/modules/whatsapp/health.ts`).
- Incidentes registrados (`WhatsappIncident`).
- Regra de nunca dar o primeiro contato pelo QR.
- Bloqueio de QR pelo admin.
- Relatório de incidente de 21/09/2026 (`docs/incidentes/`).

**Lacunas**
- Banimento não é distinguido de desconexão.
- O alerta vai só por e-mail ao cliente, sem aviso à equipe Mavellium nem escalonamento.
- Não há plano de contingência documentado (número reserva, migração assistida para a Meta, mensagem aos pacientes, prazo).

**Fazer**
- Classificar a causa da queda (banimento, logout, instância fora).
- Alerta interno imediato (canal da equipe), além do e-mail ao cliente.
- Runbook de contingência.
- Limites de envio pelo QR (ritmo e volume diário) para reduzir o risco de banimento.

### Outros achados

- **Superadmin sem 2FA** e com poder de personificar, apagar logs e exportar contas: o maior alvo de ataque. Coberto em SEG-12 e SEG-09.
- **E-mail único global** impede uma pessoa em duas organizações. Decidido em SEG-01.
- `docs/SECURITY_AUDIT.md`, citado em `src/proxy.ts` (VULN-02), não existe no repositório. Recuperar ou atualizar a referência.

## Ordem de execução

1. **SEG-01** Decisão de modelo (Organização, Unidade, membros, e-mail) — sem dependência
2. **SEG-02** Isolamento obrigatório por organização + testes com duas contas — depois de SEG-01
3. **SEG-03** Membros e papéis no schema + migração (Dono) — depois de SEG-01
4. **SEG-04** Sessões revogáveis — depois de SEG-03
5. **SEG-05** RBAC no servidor — depois de SEG-03
6. **SEG-06** Convites e tela Equipe (ativar/desativar) — depois de SEG-04 e SEG-05
7. **SEG-07** Unidades no schema e WhatsApp por unidade — depois de SEG-01 e SEG-03
8. **SEG-08** Mensagem humana com autor + eventos — depois de SEG-03
9. **SEG-09** Trilha imutável — sem dependência (pode começar já)
10. **SEG-10** Histórico de auditoria no painel do cliente — depois de SEG-05, SEG-08 e SEG-09
11. **SEG-14** Áudios fora da CDN pública — sem dependência (começar já)
12. **SEG-15** Exportar e excluir dados de paciente — depois de SEG-05 e SEG-14
13. **SEG-16** Retenção e expurgo — depois de SEG-15
14. **SEG-17** Dados pessoais em logs e PostHog — sem dependência
15. **SEG-18** Inventário para o jurídico — sem dependência
16. **SEG-11** Atribuição de conversas — depois de SEG-05 e SEG-08
17. **SEG-12** 2FA — depois de SEG-04
18. **SEG-13** Cifrar tokens do Google Agenda — sem dependência
19. **SEG-19** Acesso de suporte auditado — depois de SEG-10 e SEG-12
20. **SEG-20** Backup externo cifrado — sem dependência (começar já)
21. **SEG-21** Teste de restauração e RTO/RPO — depois de SEG-20
22. **SEG-22** Limites por plano — depois de SEG-06 e SEG-07
23. **SEG-23** Contingência de banimento — sem dependência

Podem rodar em paralelo à trilha multi-usuário, porque não dependem dela: SEG-09, SEG-13, SEG-14, SEG-17, SEG-18, SEG-20 e SEG-23.
