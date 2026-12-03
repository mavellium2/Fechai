# Contatos — Ações

- `addContact(prev, formData)` valida o telefone e exige acesso à unidade principal. `getOrCreatePanelContactConversation` resolve o número e seus aliases sob a trava do contato e verifica a unidade antes de reutilizá-lo. A criação nova gera `lead.created`.
- `saveContactProfile(prev, formData)` edita nome e variáveis de um contato do recorte (`isTest: false`) por `editContactProfile` com `via: "contatos"`, mesmo com o CRM desligado. Grava `crm.contact_edited` quando algo mudou e revalida `/contatos`, `/conversas`, `/inicio` e `/crm`.
- `sendMessageToContact(leadId, text)` confere o lead e a conversa nas unidades da pessoa e recusa sandbox. O limite do texto é 4.096 caracteres. Para quem tem unidades atribuídas, conversa sem um número vinculado usa somente os canais da principal.
