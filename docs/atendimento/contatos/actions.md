# Contatos — Ações

- `addContact(prev, formData)` exige o nome, valida o telefone e exige acesso à unidade principal. `getOrCreatePanelContactConversation` resolve o número e seus aliases sob a trava do contato e verifica a unidade antes de reutilizá-lo. A criação nova gera `lead.created`.
- `saveContactInformation(prev, formData)` salva o formulário Informações da página do contato (`personal-service.ts`): nome e variáveis por `editContactProfile`; sobrenome, sexo, nascimento e endereço no lead. Nome obrigatório; nome mais sobrenome até 80 caracteres. No cadastro manual o nome já nasce travado.
- `saveContactProfile(prev, formData)` edita nome e variáveis de um contato do recorte (`isTest: false`) por `editContactProfile` com `via: "contatos"`, mesmo com o CRM desligado. Grava `crm.contact_edited` quando algo mudou e revalida `/contatos`, `/conversas`, `/inicio` e `/crm`.
- `sendMessageToContact(leadId, text)` confere o lead e a conversa nas unidades da pessoa e recusa sandbox. O limite do texto é 4.096 caracteres. Para quem tem unidades atribuídas, conversa sem um número vinculado usa somente os canais da principal.
- `addContactNote(prev, formData)` e `removeContactNote(leadId, noteId)` exigem `conversas:atender` e conferem o contato no recorte. A anotação tem até 2.000 caracteres. Apagar grava `lead.note_removed`, sem o texto.
