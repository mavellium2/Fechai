# Contatos — Histórico

## 2026-12-11 — Eliminação e acompanhamento por protocolo

O Dono e o Admin podem executar a decisão aprovada nas clínicas habilitadas e acompanhar a remoção dos áudios e espelhos em **Contatos → Eliminações**. O fechamento mensal conserva os agregados. [Execução e recuperação](../../plataforma/privacidade/eliminacao-titular.md#executar-uma-decisão-aprovada)

## 2026-12-09 — Revisão dos pedidos de eliminação

Dono e Admin podem registrar a aprovação ou devolver o pedido para revisão. A ficha mantém o protocolo e mostra a situação atual. A auditoria acompanha cada decisão, e os dados do titular permanecem disponíveis nessa fase. A atualização acrescenta colunas ao protocolo. Aplique `prisma db push` e gere o client usado pelo web e pelo worker. [Registrar a decisão](../../plataforma/privacidade/eliminacao-titular.md#registrar-a-decisão)

## 2026-12-08 — Protocolo de solicitação de eliminação

A seção **Privacidade** passou a registrar o pedido para revisão. A ficha mostra protocolo, motivo e data. A prévia agora inclui atribuições, transbordos, origem de anúncio, remarcações e agendamentos com nome ausente ou divergente. [Solicitação de eliminação](../../plataforma/privacidade/eliminacao-titular.md)

## 2026-12-07 — Prévia de eliminação

A seção **Privacidade** ganhou uma consulta de impacto com contagens do cadastro e vínculos detectados com integrações. A prévia apoia a análise de retenção, anonimização e remoção. [Prévia e decisões pendentes](../../plataforma/privacidade/eliminacao-titular.md)

## 2026-12-07 — Exportação individual para revisão

A seção **Privacidade** na ficha baixa os dados locais selecionados do contato em JSON. A clínica confirma a verificação de identidade, revisa o arquivo e faz a entrega por canal seguro. A solicitação fica registrada na trilha. [Fluxo do titular](../../plataforma/privacidade/atendimento-titular.md)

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
