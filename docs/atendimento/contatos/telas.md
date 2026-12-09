# Contatos — Telas

- `ContactSearchForm` atualiza a busca por nome ou telefone. **Novo contato** abre `/contatos/novo`, no molde do perfil, com nome e telefone obrigatórios (o telefone se formata na digitação); ao salvar (ou se o número já existia), a pessoa vai para o perfil do contato.
- Editar e Enviar mensagem abrem no `Modal` compartilhado. Fechar o envio sem mandar mantém o rascunho.
- **Editar** em cada contato abre `EditContactDialog` com `ContactProfileFields` (o mesmo do card do CRM): original do WhatsApp em cima, só leitura, e nome e variáveis editáveis embaixo. O formulário só monta ao abrir. Quando o nome que vale difere do perfil, a lista mostra "· no WhatsApp: …" ao lado do telefone. O erro aparece em `FormFeedback` dentro do modal; o sucesso, no toast.
- A seção Continuar conversa mostra até três conversas reais recentes. A lista exibe status, resumo quando disponível e o atalho de envio em `SendMessageDialog`.
- Cada linha mostra o responsável e, com `crm:ver`, o próximo contato (data, canal e motivo, com aviso de atraso). Com os funis, a situação substitui o status, aparece a quantidade de oportunidades abertas e há as abas **Todos | Leads | Pacientes ativos | Inativos** (`?aba=`; Inativos inclui ex-pacientes).
- **Sem próximo passo** (`?passo=sem`, só com `crm:ver`) leva um contador em destaque dos contatos com interação nos últimos 90 dias; **Ver todos** (`?passo=sem-todos`) mostra os demais. As contagens seguem a busca e as unidades.
- Na odontologia, o item do menu e o título da lista são **Pacientes** (`contactsLabel`).
- A página sinaliza WhatsApp indisponível quando nenhum canal está pronto e configurado.
- O nome e o botão **Perfil** abrem `/contatos/[id]`, com menu de seções (`SectionNav`) como em Configurações. No topo, avatar, nome, status (ou a situação do paciente, com os funis ligados), telefone, responsável, origem, quem indicou, **Conversar** e envio manual.
  - **Visão geral** (abre por padrão): próximo contato (tarefas pendentes, com concluir, reagendar, cancelar e marcar, para quem opera o CRM), oportunidades abertas e as últimas cinco interações. Concluir ou cancelar abre um diálogo que já sugere marcar o seguinte quando não há outro pendente.
  - **Linha do tempo** (`?secao=linha`, filtro `&tipo=`; `historico` continua funcionando): do mais recente ao mais antigo, com conversa resumida por dia, agenda, atendimento, etapas, oportunidades, disparos recebidos e anotações. Apagar anotação pede confirmação.
  - **Oportunidades** (só com o CRM com funis e `crm:ver`): abertas e encerradas, com nova, mover e editar para `crm:operar`.
  - **Perfil:** `ContactProfileFields` direto na página (quem só consulta vê os dados sem formulário), "Sobre o contato", "Pessoas atendidas", o resumo da conversa e **Relacionamento** (responsável, como chegou e **Não enviar disparos**).
  - **Ligações:** responsável por, parente e indicação, com busca do outro contato.
