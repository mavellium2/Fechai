# inbound

Recebe as mensagens do WhatsApp depois que o webhook foi autenticado e decide quem cuida delas. Coordena `whatsapp`, `crm`, `agent-engine`, `satisfaction` e `campaign-reports`. Ninguém importa dele além das rotas e do worker.

## Arquivos

- `process-incoming.ts`: porta de entrada (`processIncomingWhatsapp`). Chama as três etapas em ordem.
- `instagram-incoming.ts`: porta de entrada do Direct do Instagram (`processIncomingInstagram`). Fica aqui, e não em `instagram/`, para o módulo do canal não depender de `crm` nem de `agent-engine`.
- `incoming-gate.ts`: bloqueio, comandos da equipe, grupos, repetidas e limite de taxa, **nesta ordem**.
- `incoming-team-message.ts`: mensagem enviada pela equipe pelo celular.
- `incoming-contact-message.ts`: mensagem do contato, até a resposta do agente.
- `incoming-result.ts`: resultado comum das etapas. `receive-audio.ts`: baixa e transcreve o áudio.
- `button-reply.ts` e `block-button.ts`: clique em botão, inclusive o de não receber mais mensagens.
- `meta-webhook-handler.ts`: separa mensagens, recibos e resultados de disparo do callback da Meta.
- `history-recovery*.ts`: recuperação do histórico perdido enquanto o QR esteve fora.

## Regras

- A ordem das checagens está fixada em `tests/whatsapp-entrada-ordem.test.ts`. Mudar a ordem muda quem recebe resposta.
- As regras de canal e de número estão no [README do WhatsApp](../whatsapp/README.md).

## O que não faz

Não autentica webhook, não envia por conta própria e não guarda regra de CRM ou de agenda.
