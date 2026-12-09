# Contatos — Histórico

## 2026-12-09 — Vocabulário por nicho no painel

Clínica vê “Pacientes”; imobiliária e outros negócios veem “Clientes”, no menu, na lista, nas abas, na situação do contato e nos textos do painel (`src/lib/vocabulary.ts`, `useVocabulary` e `<Term>`). Conta sem nicho mantém os textos anteriores. Relatório mensal, mensagens do agente e telas do Clinicorp não mudaram.

## 2026-12-05 — Próximo contato e "Sem próximo passo"

O próximo contato ganhou **canal** e pode ser **reagendado** ou **cancelado**; ao concluir ou cancelar dá para marcar o seguinte na mesma gravação. A lista mostra situação, oportunidades abertas, próximo contato e responsável, com abas por situação e o filtro **Sem próximo passo** ([domínio](domain.md#próximo-contato)). Na odontologia o menu e a lista se chamam **Pacientes**. Schema com acréscimos em `LeadTask` (`channel`, `result`, `opportunityId`, `updatedAt`): `db push` + `generate` nos dois processos.

## 2026-12-05 — Ficha do contato completa

`/contatos/[id]` passou a abrir na **Visão geral** e ganhou **Linha do tempo** (antes Histórico, agora com conversa e disparos), **Oportunidades** (contas com CRM com funis) e **Ligações**. No Perfil entrou **Relacionamento**: responsável, como chegou e **Não enviar disparos**, que vale para disparos, pesquisa e follow-up ([domínio](domain.md)). Schema com acréscimos (`ContactLink`, `Lead.ownerUserId`, `optOutAt`, `optOutById`, novas origens): `db push` + `generate` nos dois processos.

## 2026-12-05 — Perfil e histórico do contato

Cada contato ganhou uma página própria (`/contatos/[id]`) no molde de Configurações, com **Perfil** (dados editáveis, origem, pessoas atendidas e resumo) e **Histórico** (agendamentos, atendimento, etapas do CRM e anotações da equipe). O perfil e o cadastro têm **Informações**: nome, sobrenome, nascimento, sexo e endereço pelo CEP. Modelo novo `LeadNote` e colunas novas em `Lead`: exige `prisma db push` e `prisma generate`.

## 2026-12-02 — Acesso por unidade

A lista, as conversas recentes e as ações de Contatos consideram as unidades do Atendente e do Visualizador. Cadastro manual fica disponível a quem pode atender na unidade principal.

## 2026-11-25 — Editar contato

Cada contato ganhou **Editar**: nome e variáveis do agente editáveis, com o nome do perfil do WhatsApp e o telefone preservados como original. O valor editado vale e o agente não o sobrescreve. Detalhes no [histórico do CRM](../../painel/crm/changelog.md).

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
