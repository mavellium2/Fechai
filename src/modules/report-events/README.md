# report-events

Grava em `ReportEvent` o que os relatórios contam depois. Fica separado de `reports` para que o atendimento e os envios registrem eventos sem depender dos relatórios.

- `conversation.ts`: `recordReportEvent` (contato qualificado, transbordo, pergunta sem resposta).
- `message-purpose.ts`: `recordMessageContext` registra a finalidade de um envio (lembrete, campanha, follow-up) pelo id da mensagem. `PURPOSE_KINDS` lista as finalidades.

Registrar nunca lança: falhar aqui não pode derrubar o atendimento nem um envio. Conversa e lead de teste ficam fora. Nada aqui lê ou calcula relatório.
