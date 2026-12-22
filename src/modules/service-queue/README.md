# service-queue

A fila de atendimento: quem está cuidando de cada conversa agora.

- `situation.ts`: `serviceSituation` calcula a situação a partir dos campos do transbordo. Não existe uma segunda fonte; só o encerramento tem coluna própria (`Conversation.closedAt`).
- `queue.ts`: `loadServiceQueue` monta as quatro colunas, no recorte de unidade de quem olha. Só lê.
- `close.ts`: `closeConversationService` encerra, solta o responsável e deixa a IA pronta para a próxima mensagem.

Encerrar não move o card do CRM, e o follow-up não fala com quem foi encerrado. Assumir e devolver ficam em [`crm`](../crm/README.md).
