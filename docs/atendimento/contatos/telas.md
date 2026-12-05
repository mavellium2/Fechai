# Contatos — Telas

- `ContactSearchForm` atualiza a busca por nome ou telefone. **Novo contato** abre `/contatos/novo`, no molde do perfil, com nome e telefone obrigatórios (o telefone se formata na digitação); ao salvar (ou se o número já existia), a pessoa vai para o perfil do contato.
- Editar e Enviar mensagem abrem no `Modal` compartilhado. Fechar o envio sem mandar mantém o rascunho.
- **Editar** em cada contato abre `EditContactDialog` com `ContactProfileFields` (o mesmo do card do CRM): original do WhatsApp em cima, só leitura, e nome e variáveis editáveis embaixo. O formulário só monta ao abrir. Quando o nome que vale difere do perfil, a lista mostra "· no WhatsApp: …" ao lado do telefone. O erro aparece em `FormFeedback` dentro do modal; o sucesso, no toast.
- A seção Continuar conversa mostra até três conversas reais recentes. A lista exibe status, resumo quando disponível e o atalho de envio em `SendMessageDialog`.
- A página sinaliza WhatsApp indisponível quando nenhum canal está pronto e configurado.
- O nome e o botão **Perfil** abrem `/contatos/[id]`, com menu de seções (`SectionNav`) como em Configurações. No topo, avatar, nome, status, telefone, **Conversar** e envio manual.
  - **Perfil:** `ContactProfileFields` direto na página (quem só consulta vê os dados sem formulário), "Sobre o contato", "Pessoas atendidas" e o resumo da conversa.
  - **Histórico** (`?secao=historico`, filtro `&tipo=`): linha do tempo do mais recente ao mais antigo, com o campo de nova anotação. Apagar anotação pede confirmação.
