# Contatos — Telas

- `ContactSearchForm` atualiza a busca por nome ou telefone. **Novo contato** abre `/contatos/novo`, no molde do perfil, com nome e telefone obrigatórios (o telefone se formata na digitação); ao salvar (ou se o número já existia), a pessoa vai para o perfil do contato.
- Enviar mensagem abre no `Modal` compartilhado. Fechar o envio sem mandar mantém o rascunho.
- A lista é uma tabela de colunas fixas (Nome, Situação, Última atividade, Próximo passo com `crm:ver`, Responsável quando houver CRM ou alguém atribuído); em área estreita as colunas empilham. A linha inteira abre o perfil. Enviar mensagem só aparece com WhatsApp conectado; sem ele, o aviso do topo leva a `/whatsapp`. Abas de tipo sem ninguém ficam ocultas. Nomes todo em minúsculas aparecem capitalizados (o dado não muda).
- A lista não tem botão de editar: os dados do contato são editados no perfil (`ContactProfileFields`). Quando o nome que vale difere do WhatsApp, a lista mostra "· no WhatsApp: …" ao lado do telefone. `EditContactDialog` continua no painel de contato de Conversas.
- A seção Continuar conversa mostra até três conversas reais recentes. A lista exibe status, resumo quando disponível e o atalho de envio em `SendMessageDialog`.
- Cada linha mostra o responsável e, com `crm:ver`, o próximo contato (data, canal e motivo, com aviso de atraso). Com os funis, a situação substitui o status, aparece a quantidade de oportunidades abertas e há as abas **Todos | Leads | Pacientes ativos | Inativos** (`?aba=`; Inativos inclui ex-pacientes).
- **Sem próximo passo** (`?passo=sem`, só com `crm:ver`) leva um contador em destaque dos contatos com interação nos últimos 90 dias; **Ver todos** (`?passo=sem-todos`) mostra os demais. As contagens seguem a busca e as unidades.
- As colunas **Já aprovou** e **Em aberto** ordenam no servidor (`?ordem=`). O valor é o aprovado, não o pago.
- Na odontologia, o item do menu e o título da lista são **Pacientes** (`contactsLabel`).
- A página sinaliza WhatsApp indisponível quando nenhum canal está pronto e configurado.
- A linha do contato abre `/contatos/[id]`. Um contato é um número e pode ter vários pacientes. O topo vale em todas as abas: indicador (Em dia, Pede atenção, Pede ação), selos só de exceção (Inativo, Não enviar disparos, N pacientes), telefone, responsável, como conheceu, **Conversar** (ou **Conectar WhatsApp**), **Marcar retorno** e um aviso, com os demais em "+N avisos".
  - **Resumo** (padrão): próximo passo, resumo da conversa, um card por paciente, oportunidades abertas e os cinco últimos acontecimentos.
  - **Histórico** (`?aba=historico`, filtros `&tipo=` e `&paciente=`): anotações e acontecimentos por período, com autor e paciente. Oportunidades fechadas aparecem aqui. O filtro por paciente alcança o que tem nome de paciente (consultas, orçamentos e anotações marcadas).
  - **Dados** (`?aba=dados`): o único lugar de edição. Contato, aceite de disparos, etiquetas, cadastro dos pacientes, vínculos e campos extras. O que veio do Clinicorp é leitura, exceto sexo e vínculo.

- **Importar planilha** (`/contatos/importar`, ao lado de Novo contato): escolha do `.xlsx`, modelo para baixar, prévia com as linhas problemáticas e botão de confirmação; no fim mostra quantos foram adicionados, quantos já existiam e quantos falharam.
  - **Privacidade** (`?aba=privacidade`; os formulários voltam por `?secao=privacidade`): exporta um JSON de revisão, consulta o impacto de uma eliminação e registra o pedido com confirmação, motivo e protocolo. A aba aparece em conta ativa para quem tem `pacientes:lgpd` e acesso de leitura à ficha, fora da personificação. [Fluxo do titular](../../plataforma/privacidade/atendimento-titular.md) · [Solicitação de eliminação](../../plataforma/privacidade/eliminacao-titular.md)
