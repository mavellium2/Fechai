# Contatos — Consultas

- `ContatosPage` usa `memberUnitScope` com a conta e o membro da sessão. `leadWhereForUnits` filtra a lista, e `conversationWhereForUnits` filtra as conversas recentes. A busca por nome ou telefone se aplica dentro desse recorte.
- A interface verifica a disponibilidade dos canais no recorte. `sendManualReply` confere a unidade e o número da conversa ao enviar.
