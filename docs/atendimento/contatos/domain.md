# Contatos — Domínio

- `Lead` representa o contato. `Conversation` guarda histórico, resumo e canal de resposta.
- Nome e variáveis editados pela equipe valem e ficam travados; o nome do perfil do WhatsApp (`Lead.whatsappName`) e o telefone ficam como original. A regra completa está no [domínio do CRM](../../painel/crm/domain.md) e em `src/modules/crm/contact-profile.ts`.
- Os rótulos de estado da lista vêm de `Lead.status` (`new`, `warm`, `hot`, `scheduled`, `lost`). As etapas comerciais do CRM usam `Lead.stageId`.
- **Contato não é o mesmo que pessoa atendida.** O contato é quem conversa pelo número; ele pode marcar para um filho ou outra pessoa (`Appointment.patientName`). A tela chama o registro de contato, em qualquer nicho, e lista as **Pessoas atendidas** a partir dos agendamentos não cancelados, juntando o mesmo nome.
- `Lead.name` é o nome completo; `lastName` só separa o sobrenome no formulário (se o nome mudar em outra tela, o formulário mostra o nome inteiro). `sex`, `birthDate` e o endereço são preenchidos só pela equipe e não vão para a trilha. CPF não é coletado.
- **O endereço é um só.** Enquanto a equipe não mexe nele (`Lead.addressEditedAt` nulo), a página preenche os campos com o que o contato disse (`{{endereco}}` e a cidade de `ConversationInsight`), reconhecendo CEP, rua, número, bairro, município do IBGE e UF (`address.ts`). A frase original aparece junto. Quando a equipe muda o endereço, os campos passam a valer, viram o `{{endereco}}` travado do agente e a conversa não sobrescreve. `{{endereco}}` não aparece como campo separado nessa página. A derivação é só na leitura: as colunas ficam vazias até alguém salvar.
- **Situação do paciente** (só com o CRM com funis) é calculada na leitura ([`situation.ts`](../../../src/modules/contacts/situation.ts)): Lead; Paciente ativo (ganhou a primeira avaliação ou está em tratamento); Paciente inativo (tratamento pausado, ou 365 dias sem interação); Ex-paciente (tratamento concluído e nenhum em andamento).
- **Opt-out** é `Lead.optOutAt`, registrado pela equipe, ou o pedido feito na conversa (`followUpReason = "stop"`). [`optedOutLead`](../../../src/modules/contacts/opt-out.ts) vale para disparos, pesquisa de satisfação, follow-up e envio de relatório. Lembretes de consulta e respostas da equipe continuam. A mudança pela ficha fica na trilha; desmarcar não apaga o pedido feito na conversa.
- **Origem** informada pela equipe (`manual`, `referral`, `instagram`, `site`, `other`) nunca substitui origem comprovada nem anúncio.
- `ContactLink` liga duas pessoas da conta (`responsible_for`, `relative_of`, `referred`). Só um indicador por contato. Pessoa fora das unidades de quem olha não aparece.
- `LeadNote` é a anotação da equipe no histórico: texto, autor (nome gravado junto) e data. Cai com o contato. Contato com anotação não é excluído pelo quadro do CRM.

## Próximo contato

É a tarefa pendente (`LeadTask` sem `completedAt`) mais próxima do contato; a lista é a mesma dos lembretes do CRM. Tem motivo, data, canal (`whatsapp`, `call`, `other`), responsável opcional e, quando nasce de uma oportunidade parada, o negócio (`opportunityId`). Ao sair dos pendentes guarda `completedAt` e `result` (`done` ou `canceled`; vazio em registro antigo quer dizer feito). Reagendar só altera pendente. Concluir ou cancelar duas vezes não encerra de novo nem cria um segundo seguinte.

**Sem próximo passo** ([`loadContactList`](../../../src/modules/contacts/list.ts)): contato sem tarefa pendente que pode ser procurado, ou seja, sem opt-out (ficha ou pedido na conversa), sem número bloqueado e não marcado como fora do perfil. Ex-paciente conta. Consulta marcada na Agenda não substitui o próximo contato. O destaque considera interação (cadastro, última mensagem ou consulta passada) nos últimos 90 dias.

A data do próximo contato não é copiada para o contato: a lista lê a tarefa. Executor automático e vínculo com regra chegam com a régua.
