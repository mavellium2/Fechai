# Contatos — Histórico

## 2026-12-22 — Contato do Instagram sem telefone

O contato do Direct (`Lead.phone = "ig:<IGSID>"`) aparece como "@usuario" (se o nome do contato for um usuário) ou "Instagram", nunca como número (`phoneLabel(phone, name)` em `src/lib/format.ts`). Não tem link de WhatsApp nem botão de copiar telefone. "Enviar mensagem" funciona sem WhatsApp conectado e avisa a janela de 24 h do Instagram. Fica fora de follow-up, lembretes, Disparos, satisfação, aniversário e Bitrix24. Lista dos pontos: [guardas](../../operacao/instagram/guardas.md).

## 2026-12-22 — Importar contatos por planilha

`/contatos/importar` cadastra vários contatos de uma vez por um Excel (.xlsx) com as colunas `nome` e `telefone` (até 500 linhas, 2 MB, primeira aba). A tela mostra uma prévia (prontos, repetidos, linhas com problema) e só grava ao confirmar. Cada linha segue a regra de `addContact`: número existente não é duplicado nem renomeado, o nome nasce travado e a criação gera `lead.created`. A validação fica em `modules/contacts/import.ts` e a leitura do arquivo reaproveita `readBroadcastFile` dos Disparos.

## 2026-12-22 — Privacidade na ficha em abas

A aba **Privacidade** passou para a ficha em abas. A prévia, a exportação e a eliminação incluem os pacientes e o histórico importados do Clinicorp. Registros com nome de outra pessoa do mesmo número ficam para conferência, e o CPF segue fora do arquivo.

## 2026-12-11 — Eliminação e acompanhamento por protocolo

O Dono e o Admin podem executar a decisão aprovada nas clínicas habilitadas e acompanhar a remoção dos áudios e espelhos em **Contatos → Eliminações**. O fechamento mensal conserva os agregados. [Execução e recuperação](../../plataforma/privacidade/eliminacao-titular.md#executar-uma-decisão-aprovada)

## 2026-12-11 — Importação em ritmo baixo e "Sem histórico"

A importação do Clinicorp faz até 120 chamadas por hora (`clinicorp-pace.ts`) e espera 6 horas se o limite for recusado. O cadastro inteiro saiu da primeira leitura e vem aos poucos, seguido do histórico antigo e de nascimento, e-mail e CPF de cada paciente. Só é paciente quem compareceu ou aprovou orçamento; quem está apenas no cadastro aparece como **Sem histórico** e fica fora da aba Leads.

## 2026-12-11 — Valor do contato

"Já aprovou" e "Em aberto" somam todos os pacientes do número (`modules/contacts/value.ts`): no topo, em Dados e na lista, com ordenação no servidor. É o valor aprovado, não o pago. Em aberto vale orçamento de até um ano sem aprovação posterior do mesmo paciente; o aviso do topo e o card do paciente usam a mesma regra.

## 2026-12-11 — Ficha em três abas

A ficha passou a ter Resumo (agir), Histórico (investigar) e Dados (consultar e editar), em `?aba=`; os endereços `?secao=` redirecionam. O topo mostra um aviso, na ordem de `WARNING_PRIORITY`, e cada informação só se edita em Dados. Pacientes podem ser criados no Fechai e ter vínculo marcado; anotação pode indicar o paciente. `db push` + `generate` na web e no worker.

## 2026-12-11 — Pacientes do número na ficha

A importação guarda código do paciente, dentista, procedimentos (dente, feito, valor) e como conheceu. A ficha mostra cada pessoa do telefone, e a recepção marca o sexo. Observações da agenda não são guardadas. O CPF é guardado cifrado, aparece só mascarado, aponta cadastro repetido no mesmo telefone e fica fora da exportação. `db push` + `generate` na web e no worker.

## 2026-12-11 — Cadastro de paciente separado do telefone

Modelo `Patient`: cada pessoa do cadastro do Clinicorp (código, nome, nascimento, e-mail e sexo) ligada ao contato do telefone, pois uma família pode dividir o número. CPF não é importado. Exige `db push` + `generate` na web e no worker.

## 2026-12-11 — Histórico completo do Clinicorp em segundo plano

Depois da primeira leitura (12 meses), o worker lê o restante aos poucos: nascimentos e, em passos de 30 dias, agenda e orçamentos até um ano seguido sem nada ([clinicorp-history.ts](../../../src/modules/scheduling/clinicorp-history.ts)). Contatos mostra o andamento. Orçamento aberto há mais de um ano deixa de contar na ficha. `ClinicorpIntegration` ganhou os campos `history*`: `db push` + `generate` na web e no worker.

## 2026-12-11 — Como conheceu, separado da importação

Importação não comprova origem: o contato importado aparece como não informado e a equipe escolhe no topo da ficha (indicação, Instagram, Facebook, Google, site, passou em frente ou outra). A importação aparece no Perfil. `LeadOriginChannel` ganhou `google`, `facebook` e `walk_in`: `db push` + `generate` na web e no worker.

## 2026-12-11 — Resumo do contato com sinais (em teste)

O topo da ficha ([ContactHeader](../../../src/app/(dashboard)/contatos/[id]/ContactHeader.tsx)) reúne identidade e ações, última e próxima consulta, orçamento e os sinais com o motivo (consulta hoje ou amanhã, sumido, faltas, dinheiro, paciente novo), com uma carinha no avatar. Substitui o aviso e os cartões separados. Regras em [overview.ts](../../../src/modules/contacts/overview.ts).

## 2026-12-11 — Identificação do contato e responsável por oportunidade

O topo da ficha mostra telefone (com copiar), idade e origem, sem o responsável. O responsável aparece em cada oportunidade e é escolhido em **Editar oportunidade** na ficha.

## 2026-12-11 — Visão geral para a recepção

A ficha abre com o aviso mais urgente (consulta hoje ou amanhã, orçamento sem resposta, falta sem remarcação ou mais de 180 dias sem consulta), a última e a próxima consulta, o orçamento e o histórico recente. O formulário de próximo contato só abre a pedido ([regras](../../../src/modules/contacts/overview.ts)).

## 2026-12-11 — Lista em colunas

A lista virou uma tabela de colunas fixas, com a linha inteira clicável, envio em ícone (sem botão de editar na lista), aviso do WhatsApp com botão de conexão e abas de tipo vazias ocultas ([telas](telas.md)).

## 2026-12-09 — Revisão dos pedidos de eliminação

Dono e Admin podem registrar a aprovação ou devolver o pedido para revisão. A ficha mantém o protocolo e mostra a situação atual. A auditoria acompanha cada decisão, e os dados do titular permanecem disponíveis nessa fase. A atualização acrescenta colunas ao protocolo. Aplique `prisma db push` e gere o client usado pelo web e pelo worker. [Registrar a decisão](../../plataforma/privacidade/eliminacao-titular.md#registrar-a-decisão)

## 2026-12-09 — Vocabulário por nicho no painel

Clínica vê “Pacientes”; imobiliária e outros negócios veem “Clientes”, no menu, na lista, nas abas, na situação do contato e nos textos do painel (`src/lib/vocabulary.ts`, `useVocabulary` e `<Term>`). Conta sem nicho mantém os textos anteriores. Relatório mensal, mensagens do agente e telas do Clinicorp não mudaram.

## 2026-12-08 — Protocolo de solicitação de eliminação

A seção **Privacidade** passou a registrar o pedido para revisão. A ficha mostra protocolo, motivo e data. A prévia agora inclui atribuições, transbordos, origem de anúncio, remarcações e agendamentos com nome ausente ou divergente. [Solicitação de eliminação](../../plataforma/privacidade/eliminacao-titular.md)

## 2026-12-07 — Prévia de eliminação

A seção **Privacidade** ganhou uma consulta de impacto com contagens do cadastro e vínculos detectados com integrações. A prévia apoia a análise de retenção, anonimização e remoção. [Prévia e decisões pendentes](../../plataforma/privacidade/eliminacao-titular.md)

## 2026-12-07 — Exportação individual para revisão

A seção **Privacidade** na ficha baixa os dados locais selecionados do contato em JSON. A clínica confirma a verificação de identidade, revisa o arquivo e faz a entrega por canal seguro. A solicitação fica registrada na trilha. [Fluxo do titular](../../plataforma/privacidade/atendimento-titular.md)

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
