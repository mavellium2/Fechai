# Recessos por agente

Em **Agentes → escolha o agente → Sobre ela → Recessos**, defina um intervalo, o aviso ao contato e como o agente deve atender. A página e a gravação exigem `agentes:configurar`. O agente que atende a conversa determina qual configuração vale, inclusive se uma campanha direcionar o contato a outro agente.

## Programar e consultar

1. Abra **Novo recesso**. No primeiro acesso, o formulário já aparece. O nome é opcional e serve para identificar o período na lista.
2. Escolha o início e o fim. A primeira seleção de início também preenche o fim. Para um único dia, mantenha as datas iguais. Os dois dias estão incluídos no fuso da agenda.
3. Escreva o aviso como ele deve chegar ao contato, sem variáveis. Use o campo separado de orientações para explicar ao agente como conduzir a conversa. Cada texto aceita até 1.000 caracteres.
4. Escolha a regra de agenda e salve. Use **Simular por data** na lista para conferir a resposta em um dia específico.

## Simular por data

Escolha um dia antes, dentro ou depois do intervalo e converse como se fosse um contato. O painel mostra qual regra está em vigor às 9h locais. Cada troca de dia abre uma conversa independente. O botão **Recomeçar conversa** arquiva apenas o teste daquela sessão e data. Para simular um período encerrado, selecione uma data dele. Um período cancelado permanece no histórico e deixa de valer no teste.

A [rota de teste](../../../src/app/api/sandbox/route.ts) aceita `simulationDate` com agente da conta e sessão de teste. O motor exige `isTest` e `dryRunScheduling`. A data orienta as expressões relativas, o aviso de recesso, as consultas de disponibilidade e a antecedência mínima. As mensagens mantêm a hora real de gravação. O teste consulta os dados atuais da agenda e da configuração, sem reconstruir versões históricas, enviar WhatsApp ou reservar horários.

| Opção | Antes do início | Durante o recesso |
| --- | --- | --- |
| Pausar agendamentos e remarcações | Bloqueia os horários que caem no período. | Suspende a oferta de vagas, novas marcações e remarcações, mesmo para depois do retorno. |
| Agendar só fora do recesso | Bloqueia os horários que caem no período. | Aceita marcações e remarcações para fora do intervalo. |
| Manter a agenda normal | Mantém a configuração habitual. | Mantém as regras habituais. Informe pelo menos um aviso ou uma orientação. |

As opções respeitam as habilidades já habilitadas. A pausa preserva a consulta de reservas e o cancelamento quando disponíveis. A equipe continua usando a agenda manual. Consultas existentes, lembretes e esteiras de follow-up mantêm suas configurações.

Ao expandir um registro, a pessoa consulta as datas, o aviso, a regra e as orientações. Períodos programados ou em andamento permitem edição e cancelamento com confirmação. No dia seguinte ao fim, o agente volta à configuração habitual. **Histórico** reúne períodos encerrados e cancelados em modo de leitura.

## Persistência e atendimento

- [saveAgentRecess](../../../src/app/(dashboard)/agentes/actions.ts) usa a conta da sessão e rejeita agente ausente ou arquivado. [changeRecess](../../../src/modules/agent-engine/recesses.ts) rejeita datas inválidas, intervalo invertido, fim anterior a hoje e sobreposição com outro período não cancelado. O cancelamento conserva o registro.
- `TenantAction.config` guarda `revision` e `items` para o par agente e chave `recesses`. Cada item tem `id`, `name`, `start`, `end`, `message`, `instructions`, `mode` e `canceled`. A criação inicial usa a unicidade existente. Edições comparam a revisão também na gravação para evitar perda de dados entre abas.
- [runAgentTurn](../../../src/modules/agent-engine/orchestrator.ts) calcula a data local com `dayKeyInZone`, mesmo quando a habilidade de agendamento está desligada. O contexto inclui orientações do período atual e até 12 intervalos de bloqueio. As ferramentas verificam todos os períodos aplicáveis, inclusive para vagas de eventos.
- O aviso acompanha a primeira resposta automática da conversa durante o período. O motor procura no histórico uma resposta do agente iniciada pelo mesmo texto desde o início local do recesso. Alterar o texto pode gerar um novo aviso. O cadastro não inicia conversas nem dispara mensagens para uma lista. Conversas assumidas pela equipe e agentes desligados mantêm as regras habituais.

## Testes

[Datas e estados](../../../tests/recessos.test.ts) · [Gravação por conta](../../../tests/weekly-availability-action.test.ts) · [Aviso no turno](../../../tests/agente-desligado.test.ts) · [Ferramentas de agenda](../../../tests/agendamento-tools.test.ts) · [Campanhas](../../../tests/campanha-regras.test.ts)
