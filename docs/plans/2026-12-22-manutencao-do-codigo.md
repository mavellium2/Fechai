# Plano de manutenção do código

Plano de trabalho e continuidade · 22/12/2026 · nenhuma etapa iniciada

## Objetivo

Deixar os fluxos críticos fáceis de alterar e impedir que a dívida volte a crescer. O resultado para o usuário final não muda: nenhuma etapa acrescenta funcionalidade.

Comece pela **fase 0**. Ela é pequena e protege todas as outras. Quem executa segue a [skill de manutenção](../../.claude/skills/manutencao/SKILL.md) e os [padrões de código](../plataforma/padroes-de-codigo/_index.md).

## Ponto de partida

Medido em 22/12/2026 na branch `codex/lgpd-protecao-dados`, commit `f4057dc`:

| Medida | Início | Commit `82be190` | Meta |
| --- | --- | --- | --- |
| Funções acima do limite | 147 | 134 | 110 ou menos, sem nenhuma nos três fluxos da fase 2 |
| Arquivos acima de 500 linhas | 27 | 15 | 20 ou menos |
| Pares de módulos em ciclo | 29 | 6 | 8 ou menos |
| Consultas ao banco em `src/app` | 335 em 69 arquivos | 334 em 81 arquivos | Cair a cada etapa da fase 4 |

Faltam duas metas: funções grandes (134 para 110) e consultas em `src/app`, que só mudaram de arquivo.

As metas são uma proposta inicial. Reveja-as ao fim da fase 2, quando o ritmo real for conhecido.

A tendência justifica a trava da fase 0: nos 25 commits desta branch em relação à `main`, `runAgentTurn` passou de 343 para 386 linhas e a complexidade dela foi de 63 para 85.

## Andamento

Atualize esta tabela no mesmo commit da etapa.

| Etapa | Entrega | Depende de | Situação |
| --- | --- | --- | --- |
| 0.1 | Node 22 em todo lugar | | Feita em 22/12/2026 |
| 0.2 | Testes de autorização leem todas as actions | | Feita em 22/12/2026 |
| 0.3 | Medidor no CI | 0.1 | Feita em 22/12/2026 (roda no workflow Seguranca) |
| 0.4 | Trava entre contas em `throw` | | Código feito em 22/12/2026; falta ligar no laboratório e na produção (exige aprovação) |
| 1.1 | Retirar os ganchos da campanha de implantes | 0.3 | Feita em 22/12/2026 |
| 1.2 | Retirar o modelo do banco | 1.1 e aprovação | Pendente |
| 2.1 | Dividir a entrada do WhatsApp | 0.3 | Feita em 22/12/2026 |
| 2.2 | Dividir o turno do agente | 2.1 | Feita em 22/12/2026 |
| 2.3 | Dividir os lembretes | 0.3 | Feita em 22/12/2026 (falta acompanhar no laboratório) |
| 3.1 | [ADR-007](../decisions/ADR-007-direcao-das-dependencias.md): direção das dependências | 1.1 | Feita em 22/12/2026 |
| 3.2 | Desfazer os ciclos de um import | 3.1 | Feita em 22/12/2026: de 27 para 6; os que restam estão no ADR-007 |
| 3.3 | Separar conversa e transbordo do motor | 2.1, 2.2 e 3.1 | Feita em 22/12/2026: conversa em `crm`, entrada em `inbound` |
| 4.1 | Dividir as actions grandes | 0.2 | Feita em 22/12/2026 |
| 4.2 | Dividir telas e formulários grandes | 0.3 | Feita em 22/12/2026; falta conferir no navegador |
| 5.1 | [ADR-008](../decisions/ADR-008-prisma-migrate.md) e ensaio do `prisma migrate` | 1.2 | Ensaiado em banco vazio em 22/12/2026, antes da 1.2; falta a cópia do backup |
| 5.2 | Trocar `db push` no deploy | 5.1 e aprovação | Pendente |

## Fase 0: proteção

**0.1 Node 22.** O `Dockerfile` usa o 22, quatro configurações do CI usam o 20 e o projeto não declara versão. No Node 18, `npm test` nem inicia.
- Criar `.nvmrc` com `22`, declarar `engines.node` no `package.json` e trocar o `node-version: "20"` em `deploy.yml`, `deploy-test.yml` e `security.yml`.
- Pronto quando: o CI inteiro passa no 22.

**0.2 Testes de autorização.** Em [`autorizacao.test.ts`](../../tests/autorizacao.test.ts), a função `walk` só aceita o nome exato `actions.ts`. Hoje 12 arquivos `*-actions.ts` ficam fora das checagens de sessão e de escrita por id. Todos chamam uma guarda, mas o teste não garante isso.
- Usar a mesma busca de `walkActions` e reprovar arquivo com `"use server"` fora do padrão de nome.
- Pronto quando: os 12 arquivos aparecem no teste, e retirar a guarda de um deles faz o teste falhar.

**0.3 Medidor no CI.** Rodar `medir.mjs --base` em pull requests e no push para a `main`.
- O checkout precisa de `fetch-depth: 0`. No push, a base é `github.event.before`; comparar `main` com ela mesma não acusa nada.
- Integrar antes a branch atual, que já tem pontos acima da `main`.
- Pronto quando: um commit de teste que aumenta uma função grande é reprovado.

**0.4 Trava entre contas.** Por padrão, a produção registra a consulta sem `tenantId` e a deixa passar ([`tenant-scope.ts`](../../src/lib/tenant-scope.ts)). O `throw` é o destino previsto no [ADR-006](../decisions/ADR-006-organizacao-unidades-membros.md).
- Em 22/12/2026, a leitura de todas as consultas achou fluxos da web que parariam com `throw`: e-mail repetido no cadastro, comissão e painel do afiliado, envio imediato ao Clinicorp e telas do superadmin. Estão corrigidos e cobertos por [`escopo-fluxos-web`](../../tests/escopo-fluxos-web.integration.test.ts). Os avisos da VPS ainda não foram conferidos.
- Conferir o valor na VPS, listar os avisos `[tenant-scope]` e corrigir cada origem.
- Ligar `TENANT_SCOPE_GUARD=throw` primeiro no laboratório. Na produção, só depois de sete dias sem avisos e com aprovação.
- Risco: uma consulta esquecida passa a falhar. A volta é retornar a variável para `log`.
- Pronto quando: a produção roda em `throw` sem erros `[tenant-scope]`.

## Fase 1: retirar o que venceu

A regra da campanha de implantes expirou em 19/11/2026, mas seis arquivos fora do módulo ainda a consultam, entre eles agenda, campanhas, motor do agente e lembretes.

**1.1 Código.** Seguir a [lista de remoção do módulo](../../src/modules/campaign-override/README.md#remoção-depois-de-19112026).
- Confirmar antes que nenhuma conta usa a regra e que o histórico em `/admin/logs` continua legível sem os eventos `campaign_override.*`. Se não continuar, manter a definição dos eventos.
- Não apagar os testes que também cobrem campanhas comuns; separá-los primeiro.
- Pronto quando: os ciclos com `campaigns` e `scheduling` somem do medidor.

**1.2 Banco.** Retirar o modelo `CampaignOverride` apaga dados. Exige backup conferido, ensaio e aprovação, em entrega separada.

## Fase 2: fluxos críticos

Cada etapa segue a mesma ordem: completar os testes, extrair sem mudar comportamento e limpar depois. Uma etapa por entrega.

**2.1 Entrada do WhatsApp:** `processAuthorizedMessage` em [`process-incoming.ts`](../../src/modules/inbound/process-incoming.ts), 391 linhas, complexidade 89. Nove arquivos de teste citam a entrada do fluxo, mas 3 deles a simulam; os outros 6 são a proteção real. Vem primeiro porque o corte é o mais natural:
1. identificar a conta e aplicar bloqueios, comandos da equipe, duplicidade e limite de taxa;
2. tratar o que a própria equipe enviou (`isFromMe`), incluindo reação e ecos;
3. tratar a mensagem do contato até chamar o agente.

Cuidado: a ordem das checagens evita pausar o agente por engano e criar cadastro indevido.

**2.2 Turno do agente:** `runAgentTurn` em [`orchestrator.ts`](../../src/modules/agent-engine/orchestrator.ts), 386 linhas, complexidade 85. Dos 14 arquivos de teste que a citam, 10 a simulam e só 4 a executam, um deles com banco. Complete os testes antes de extrair. Cortes:
1. registrar a mensagem recebida;
2. decidir se o agente responde (pausa, cota, agente desligado);
3. carregar o contexto;
4. montar o prompt em função pura;
5. executar o ciclo de ferramentas;
6. conferir e gravar a resposta.

Cuidado: a recuperação de chamada escrita em texto não pode repetir uma ação já executada.

**2.3 Lembretes:** `scanAndSendReminders` em [`reminders.ts`](../../workers/follow-up-worker/reminders.ts), 350 linhas, complexidade 126, a maior do projeto. Só 2 arquivos de teste a executam, e um erro aqui manda mensagem repetida ou errada a pacientes. Por isso os testes vêm antes, em commit próprio. Cortes:
1. carregar configurações, campanhas, pausas e consultas;
2. decidir o que fazer com cada consulta em função pura;
3. conferir tudo de novo depois de reservar o envio;
4. enviar e registrar.

Em seguida, `sendClinicorpConfirmation` (152 linhas, complexidade 100) usa a mesma divisão.

**Pronto quando:** cada função respeita o limite, nenhum teste existente mudou o que espera e o fluxo foi acompanhado no laboratório antes da produção.

## Fase 3: limites entre módulos

**3.1 ADR-007.** Decidir a direção das dependências. Proposta, da base para o topo:

1. base: `audit`, `units`, `tenants`, `billing`, `ai`;
2. canal: `whatsapp`, só transporte;
3. conversa e transbordo, em módulo novo;
4. domínios: `crm`, `scheduling`, `campaigns`, `knowledge-base`;
5. coordenação: motor do agente, disparos e entrada de mensagens;
6. leitura: `reports`, `lead-insights`.

**3.2 Ciclos simples.** 17 dos 29 pares dependem de um único import. `medir.mjs --ciclos` lista cada um. Exemplos: `opportunities` usa só `scheduling/time`, e `contacts` usa só `broadcasts/phone`. Uma entrega por grupo de pares relacionados.

**3.3 Conversa e transbordo.** `conversation.ts`, `conversation-lock.ts`, `handoff-notice.ts` e as variáveis ficam em `agent-engine`, mas CRM e WhatsApp também dependem deles. Levá-los para o módulo novo e tirar `process-incoming.ts` do módulo de transporte. Isso ataca os ciclos mais fortes: `agent-engine` com `crm` e com `whatsapp`.

Ao tocar em cada módulo, criar o `README.md` que falta: `account`, `contacts`, `follow-up`, `privacy`, `service-queue`, `team` e `units`.

## Fase 4: actions e telas

**4.1 Actions.** Começar por [`agentes/actions.ts`](../../src/app/(dashboard)/agentes/actions.ts), com 1.534 linhas e seções já marcadas: agente, voz, persona, ações, agenda, follow-up, transferência e conhecimento. Cada seção vira um arquivo `*-actions.ts`, e a regra vai para o módulo. `saveScheduleConfigAction` é a primeira a sair. Depois, `integracoes/actions.ts` (1.162), `admin/actions.ts` (1.081) e `disparos/actions.ts` (1.040).

**4.2 Telas.** Dividir por seção e levar estado e validação para funções testáveis: `NewBroadcastWizard` (679 linhas), `TemplateEditor` (595), `CadastroPage` (589), `IntegracoesPage` (511), `AgendaPage` (490) e `RelatoriosPage` (466). O usuário confere a tela ao fim de cada uma.

Prefira a tela que já for mudar por outro motivo.

## Fase 5: migrações do banco

Hoje o deploy roda `prisma db push` entre arquivos SQL manuais ([`apply-schema.sh`](../../deploy/apply-schema.sh)). Funciona, mas não deixa histórico completo.

**5.1 Ensaio.** Registrar no ADR-008 a adoção do `prisma migrate`. Gerar a migração inicial a partir do schema, incluir os objetos criados só por SQL (gatilhos da auditoria, privilégios e índices) e ensaiar em uma cópia restaurada do backup.
- Repetir com `bash scripts/ensaio-migracoes.sh` (Docker e Node 22, cerca de 25 segundos). Rode de novo depois da 1.2, que muda o schema.

**5.2 Troca.** Marcar a migração inicial como já aplicada em produção e passar o deploy e o CI para `prisma migrate deploy`. Exige backup conferido e aprovação.

- Pronto quando: um banco vazio criado só pelas migrações fica igual ao de produção.

## Regras de execução

- Uma etapa por entrega. Refatoração, correção de bug e funcionalidade nova não dividem o mesmo commit.
- Funcionalidade urgente passa na frente. Ela só precisa respeitar os limites.
- Etapa que altera produção, apaga dados ou muda o deploy espera aprovação explícita.
- Se o código tiver mudado desde 22/12/2026, meça de novo antes de seguir os números deste plano.
