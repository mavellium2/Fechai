# Contatos — Consultas

- `ContatosPage` usa `memberUnitScope` com a conta e o membro da sessão. `leadWhereForUnits` filtra a lista, e `conversationWhereForUnits` filtra as conversas recentes. A busca por nome ou telefone se aplica dentro desse recorte.
- A interface verifica a disponibilidade dos canais no recorte. `sendManualReply` confere a unidade e o número da conversa ao enviar.
- `loadContactProfile` (`src/modules/contacts/profile.ts`) busca o contato por conta, `isTest: false` e unidades; os agendamentos também seguem o recorte de unidades. Etapa, etiquetas e o histórico delas só aparecem com o CRM ligado e `crm:ver`. Cada fonte do histórico lê até 100 registros, e a tela avisa quando bate.
- `buildContactHistory` e `attendedPeople` (`history.ts`) são puros. O texto da trilha de atendimento é o mesmo do card do CRM (`src/modules/crm/trail-text.ts`).
- `loadContactPrivacyImpact` calcula a prévia sob demanda para um cadastro ativo, com permissão de LGPD e recorte de unidade. A consulta retorna contagens e sinais de integrações a partir de vínculos locais. [Prévia de eliminação](../../plataforma/privacidade/eliminacao-titular.md)
