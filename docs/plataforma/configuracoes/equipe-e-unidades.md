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

- **Permissões extras** (`User.extraPermissions`): somam ao papel, nunca tiram. `usuarios:gerenciar` e `conta:gerenciar` não são concedíveis (valem só pelo papel). Ninguém muda as próprias, Admin não mexe em Dono, ninguém dá o que não tem, trocar o papel zera a lista e mudar derruba as sessões da pessoa. Confira com `hasPermission(member, …)` ou `sessionCan(session.user, …)`, nunca só com o papel; para filtrar quem pode algo no banco use `whereCan`.
- **Adicionar usuário direto** (`createMemberAction` → [`createMember`](../../../src/modules/team/create.ts)): nome, e-mail, senha temporária, papel e unidades. Exige `usuarios:gerenciar`, Admin não cria Dono, conta no limite do plano e recusa e-mail com login ou com convite em aberto na conta. A senha vai só como hash e fica fora da trilha. O login nasce com `User.mustChangePassword`: o layout do painel leva a `/trocar-senha` até a troca (ou a redefinição por e-mail). Na personificação não há desvio.
- Em `/configuracoes/equipe` e `/convite/[token]`, o [convite](../../../src/modules/team/invitations.ts) expira em 72 horas. O banco guarda o hash e o aceite marca o convite como usado na transação que cria o login. E-mail com login em qualquer conta é recusado.
- A [gestão da equipe](../../../src/modules/team/manage.ts) impede mudanças em si mesmo. Admin não altera Dono nem cria Dono. A conta mantém pelo menos um Dono ativo.
- **Editar outra pessoa** (`updateMemberAction`): nome, e-mail, papel, permissões extras e unidades. Trocar o e-mail derruba as sessões, apaga links de redefinição pendentes e desfaz o vínculo com o Google. O e-mail de quem é afiliado só a própria pessoa muda.
- **Desativar** com atendimento atribuído ou tarefa aberta no CRM exige escolher quem assume (ativo e com `conversas:atender`): os atendimentos são transferidos (`via: "deactivation"`) e as tarefas abertas mudam de responsável. Tarefas concluídas e histórico ficam como estão.
- **Excluir** é definitivo e só vale para quem não tem vínculo ([`memberLinks`](../../../src/modules/team/links.ts)): atendimentos, tarefas, histórico, movimentações, mensagens, campanhas, revisões, integrações ou conta de afiliado. A trilha de auditoria não conta, porque guarda o rótulo da pessoa. Modelo novo que aponte para `User` precisa entrar em `memberLinks`.
- Só quem tem `conversas:atender` recebe ou transfere atendimento. Na desativação, `releaseConversationsOf` é a rede de segurança: o que não puder ser transferido volta para a fila. `releaseConversation` abre um novo `HandoffNotice` com gatilho `release`, reinicia o prazo e avisa o grupo citando a espera anterior. [Atribuições e fila](../../../src/modules/crm/assignments.ts)
- [Os limites do plano](../../../src/modules/billing/team-limits.ts) cobrem pessoas (incluindo convites em aberto), unidades e números, com override do admin no `Tenant`. Confira no servidor ao adicionar, convidar ou reativar pessoas, criar unidades e conectar números.

## Recorte das unidades

- A unidade principal nasce na primeira leitura. [O script de manutenção](../../../scripts/unidade-principal.ts) cria as principais em lote. [Serviço de unidades](../../../src/modules/units/units.ts)
- `resolveUnitScope` resolve `?unidade=` para Conversas, Agenda e a visão operacional de Relatórios, incluindo CSV. Atendente ou Visualizador com `UserUnit` fica no conjunto permitido, inclusive com URL direta. As actions de Conversas e Agenda conferem novamente com `conversationUnitWhere` e `appointmentUnitWhere`. A visão operacional é a única visão da clínica para quem tem restrição por unidade. A visão de afiliados pertence à pessoa.
- Contatos aplica o recorte dos vínculos à listagem, às sugestões e às ações. Contato sem conversa ou com conversa sem unidade pertence à principal. [Contatos](../../atendimento/contatos/_index.md)
- `agendaUnit` resolve a cadeira e o `clinicorpBusinessId` da unidade para conflitos e horários livres do agente. O profissional fixado na integração de uma clínica não vale noutra. Uma conta com uma só unidade continua usando o fluxo legado por conta (`agendaUnit` retorna `undefined`).
- Use o mesmo `agendaUnitScope` na tela e no pulso de 15 segundos para que comparem a versão do mesmo recorte. [Agenda por unidade](../../../src/modules/scheduling/README.md#cada-unidade-é-uma-agenda-seg-07-02122026)
- Cada unidade tem no máximo uma linha de WhatsApp por provedor. As actions de `/integracoes` resolvem a unidade com `resolveUnitId`. Consulte o guia para o canal exato de uma conversa e os envios por número. [Números por unidade](../../../src/modules/whatsapp/README.md#números-por-unidade-seg-07-01122026)
