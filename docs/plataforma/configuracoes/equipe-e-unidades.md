# Equipe, permissões e unidades

Consulte a [decisão de arquitetura](../../decisions/ADR-006-organizacao-unidades-membros.md) para o modelo e o [plano multitenant](../../plans/2026-11-30-multitenant.md) para o histórico das entregas.

## Identidade e acesso

- Cada login pertence a uma clínica e o e-mail é único no Fechai. O membro é o próprio `User`, com `teamRole` (`OWNER`, `ADMIN`, `AGENT`, `VIEWER`) e `active`. `User.role` continua representando o acesso à plataforma (`OWNER` para cliente, `SUPERADMIN` para administração).
- Use [`teamMemberWhere` e `teamWhere`](../../../src/modules/team/members.ts) para localizar a equipe. O primeiro inclui só membros ativos. O segundo também inclui os desativados e serve para gestão. [Teste dos membros](../../../tests/membros.test.ts)
- [`requirePermission`](../../../src/lib/session.ts) autoriza Server Actions e rotas do painel. `requirePagePermission` retorna 404 quando falta permissão em páginas e layouts. Menu e botões usam a mesma [matriz](../../../src/lib/permissions.ts).
- Na personificação, `member.actorUserId` é o admin real. A mensagem sai com esse autor e `sentVia: "support"`.
- Envie o `tenantId` no `where` ou no `data` de toda consulta a modelo escopado. Webhooks, worker, login e MCP antes do token podem usar [`systemScope`](../../../src/lib/tenant-scope.ts) para fluxos que trabalham com várias contas. Nos testes o guard usa `throw`. Em desenvolvimento e produção, o padrão é `log`, com uma linha `[tenant-scope]` por ponto do código por hora. O job `integracao` executa `tests/*.integration.test.ts` no Postgres como portão do deploy.
- Trocar ou redefinir a senha, mudar o papel, desativar a pessoa ou acionar “Sair de todos os dispositivos” incrementa `User.sessionVersion`. O JWT confere a versão em até 60 segundos. [Estado da sessão](../../../src/modules/auth/session-state.ts)

## Gestão da equipe

- Em `/configuracoes/equipe` e `/convite/[token]`, o [convite](../../../src/modules/team/invitations.ts) expira em 72 horas. O banco guarda o hash e o aceite marca o convite como usado na transação que cria o login. E-mail com login em qualquer conta é recusado.
- A [gestão da equipe](../../../src/modules/team/manage.ts) impede mudanças em si mesmo. Admin não altera Dono nem cria Dono. A conta mantém pelo menos um Dono ativo.
- Só quem tem `conversas:atender` recebe ou transfere atendimento. Ao desativar alguém, `releaseConversationsOf` devolve suas conversas para a fila e o nome segue nas mensagens e na trilha. `releaseConversation` abre um novo `HandoffNotice` com gatilho `release`, reinicia o prazo e avisa o grupo citando a espera anterior. [Atribuições e fila](../../../src/modules/crm/assignments.ts)
- [Os limites do plano](../../../src/modules/billing/team-limits.ts) cobrem pessoas (incluindo convites em aberto), unidades e números, com override do admin no `Tenant`. Confira no servidor ao convidar ou reativar pessoas, criar unidades e conectar números.

## Recorte das unidades

- A unidade principal nasce na primeira leitura. [O script de manutenção](../../../scripts/unidade-principal.ts) cria as principais em lote. [Serviço de unidades](../../../src/modules/units/units.ts)
- `resolveUnitScope` resolve `?unidade=` para Conversas, Agenda e a visão operacional de Relatórios, incluindo CSV. Atendente ou Visualizador com `UserUnit` fica no conjunto permitido, inclusive com URL direta. As actions de Conversas e Agenda conferem novamente com `conversationUnitWhere` e `appointmentUnitWhere`. A visão operacional é a única visão da clínica para quem tem restrição por unidade. A visão de afiliados pertence à pessoa.
- Contatos aplica o recorte dos vínculos à listagem, às sugestões e às ações. Contato sem conversa ou com conversa sem unidade pertence à principal. [Contatos](../../atendimento/contatos/_index.md)
- `agendaUnit` resolve a cadeira e o `clinicorpBusinessId` da unidade para conflitos e horários livres do agente. O profissional fixado na integração de uma clínica não vale noutra. Uma conta com uma só unidade continua usando o fluxo legado por conta (`agendaUnit` retorna `undefined`).
- Use o mesmo `agendaUnitScope` na tela e no pulso de 15 segundos para que comparem a versão do mesmo recorte. [Agenda por unidade](../../../src/modules/scheduling/README.md#cada-unidade-é-uma-agenda-seg-07-02122026)
- Cada unidade tem no máximo uma linha de WhatsApp por provedor. As actions de `/integracoes` resolvem a unidade com `resolveUnitId`. Consulte o guia para o canal exato de uma conversa e os envios por número. [Números por unidade](../../../src/modules/whatsapp/README.md#números-por-unidade-seg-07-01122026)
