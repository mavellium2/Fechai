# Contatos — Telas

- `ContactSearchForm` atualiza a busca por nome ou telefone. **Novo contato** abre `/contatos/novo`, no molde do perfil, com nome e telefone obrigatórios (o telefone se formata na digitação); ao salvar (ou se o número já existia), a pessoa vai para o perfil do contato.
- Editar e Enviar mensagem abrem no `Modal` compartilhado. Fechar o envio sem mandar mantém o rascunho.
- **Editar** em cada contato abre `EditContactDialog` com `ContactProfileFields` (o mesmo do card do CRM): original do WhatsApp em cima, só leitura, e nome e variáveis editáveis embaixo. O formulário só monta ao abrir. Quando o nome que vale difere do perfil, a lista mostra "· no WhatsApp: …" ao lado do telefone. O erro aparece em `FormFeedback` dentro do modal; o sucesso, no toast.
- A seção Continuar conversa mostra até três conversas reais recentes. A lista exibe status, resumo quando disponível e o atalho de envio em `SendMessageDialog`.
- A página sinaliza WhatsApp indisponível quando nenhum canal está pronto e configurado.
- O nome e o botão **Perfil** abrem `/contatos/[id]`, com menu de seções (`SectionNav`) como em Configurações. No topo, avatar, nome, status (ou a situação do paciente, com os funis ligados), telefone, responsável, origem, quem indicou, **Conversar** e envio manual.
  - **Visão geral** (abre por padrão): próximo contato (tarefas pendentes, com concluir e marcar, para quem opera o CRM), oportunidades abertas e as últimas cinco interações.
  - **Linha do tempo** (`?secao=linha`, filtro `&tipo=`; `historico` continua funcionando): do mais recente ao mais antigo, com conversa resumida por dia, agenda, atendimento, etapas, oportunidades, disparos recebidos e anotações. Apagar anotação pede confirmação.
  - **Oportunidades** (só com o CRM com funis e `crm:ver`): abertas e encerradas, com nova, mover e editar para `crm:operar`.
  - **Perfil:** `ContactProfileFields` direto na página (quem só consulta vê os dados sem formulário), "Sobre o contato", "Pessoas atendidas", o resumo da conversa e **Relacionamento** (responsável, como chegou e **Não enviar disparos**).
  - **Ligações:** responsável por, parente e indicação, com busca do outro contato.
  - **Privacidade:** exporta um JSON de revisão após a confirmação de que a clínica verificou a identidade do titular ou do representante. **Prévia de eliminação** consulta contagens e vínculos com integrações no recorte da ficha. A seção aparece em conta ativa para quem tem `pacientes:lgpd` e acesso de leitura à ficha, fora da personificação. [Fluxo do titular](../../plataforma/privacidade/atendimento-titular.md) · [Prévia de eliminação](../../plataforma/privacidade/eliminacao-titular.md)
