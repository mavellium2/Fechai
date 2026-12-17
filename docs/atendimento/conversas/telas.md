# Conversas — Telas

## `/conversas`

- `ConversationList` mostra contato, última mensagem, agente atribuído e prioridade. `ConversationFilters` e `ContactSearchForm` mantêm filtros na URL.
- `ConversationThread` mostra histórico, autoria, áudio, datas e cartão de satisfação. A resposta da equipe pelo celular da clínica aparece como "Fulana · pelo celular da clínica" ou "Não identificado · pelo celular da clínica" (CRM-09). A busca no histórico é local ao conteúdo carregado.
- `SendMessageForm` oferece texto, voz sintetizada quando disponível e áudio gravado. Na aba Testes, também é possível escrever como se fosse o contato.
- `ContactPanel` abre resumo, dados, variáveis, campanhas e próximo agendamento. Campos ausentes aparecem como **Não informado**.
- **Assumir conversa** faz a pessoa responsável e pausa o agente. Com alguém responsável, a faixa do topo mostra **Com Fulana** e o seletor **Transferir para**. Controles de resolver, reabrir e retomar (que devolve para a IA) ficam nas opções conforme a situação.

Desktop exibe lista, histórico e contato em colunas. No mobile, lista e histórico alternam e o contato abre como painel sobreposto.

[Mapa de componentes](../../../src/app/(dashboard)/conversas/README.md)

## `/conversas/fila`

A [Fila de atendimento](../../../src/app/(dashboard)/conversas/fila/page.tsx) se alterna com a lista por **Lista | Fila** e mostra quem está cuidando de cada conversa real, no recorte de unidade da pessoa. Relê a cada 20 segundos com a aba visível.

| Coluna | Quem entra | Ordem |
| --- | --- | --- |
| IA | Sem sinal da equipe e com mensagem do contato nas últimas 24 horas | Atividade mais recente |
| Aguardando humano | `needsHuman` sem responsável. O selo usa os prazos do transbordo. Sem registro, diz "Espera sem registro". O card sinaliza perguntas que a IA não soube responder. | Quem espera há mais tempo |
| Em atendimento humano | Com responsável, ou agente pausado sem responsável | Atividade mais recente |
| Encerrado hoje | Encerradas no dia (fuso de São Paulo) | Encerramento mais recente |

Cada coluna mostra até 50 cards e o total. Com `conversas:atender`, o card tem **Assumir**, **Devolver para a IA** e **Encerrar**, sem abrir a conversa. **Indicadores do transbordo** e **Prazos do transbordo** ficam no topo desta tela, para contas com CRM (os prazos, só para quem configura o CRM). No celular, a coluna Aguardando humano aparece primeiro.

**Encerrar** tira o responsável, deixa a IA pronta para a próxima mensagem sem responder agora, fecha o transbordo e não move o card no CRM. A conversa encerrada não recebe follow-up e volta quando o contato escreve.
