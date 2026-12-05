# SDD — Contatos, Oportunidades e Régua de Relacionamento

> Spec para o Claude Code. Leia inteiro antes de começar. Explore o código existente (menus Contatos, CRM, Conversas, Agenda, Campanhas, Disparos) antes de propor mudanças e adapte nomes, ORM e padrões ao projeto.

## 1. Contexto

O Fechai é a plataforma da Mavellium de **gestão do atendimento e do relacionamento com o paciente/cliente**. O objetivo é que a clínica **nunca perca o relacionamento** com uma pessoa: do primeiro contato, passando pelo tratamento, até os retornos e novos tratamentos anos depois.

Hoje existem:
- **Contatos:** cadastro simples (nome, telefone, nascimento, sexo, endereço) + histórico.
- **CRM:** um único kanban com etapas que misturam **quem está atendendo** (Atendimento IA, Aguardando humano, Em atendimento humano) com **etapa do negócio** (Novo lead, Agendado, Compareceu).

### Jornada de referência

> Vinícius entra em contato querendo um implante. Agenda avaliação. Falta. O sistema o resgata. Ele vai à avaliação e fecha. Três meses após concluir o implante, o sistema sugere um clareamento. Ele volta e fecha. No aniversário, recebe um vídeo com um desconto válido naquela semana. E o sistema sempre sabe quando é o próximo contato.

Toda decisão desta spec deve permitir essa jornada.

### Limite do produto

O Fechai cuida do **relacionamento**. Não é sistema de gestão clínica. **Não implementar:** prontuário, anamnese, odontograma, montagem detalhada de orçamento/procedimentos, financeiro, faturamento, convênios, estoque. Esses dados, quando necessários, virão de integrações (ex.: Clinicorp) como leitura.

## 2. Conceitos

| Conceito | O que é |
|---|---|
| **Contato** | A pessoa. Um registro por pessoa, para a vida toda. Perfil + linha do tempo. |
| **Situação do contato** | `lead`, `paciente_ativo`, `paciente_inativo`, `ex_paciente`. Calculada a partir das oportunidades e da última interação. |
| **Oportunidade** | Cada negócio com o contato (implante, clareamento, revisão). Um contato tem várias, ao longo do tempo. |
| **Funil** | Conjunto de etapas para um tipo de oportunidade. Vários por tenant. |
| **Etapa** | Coluna do funil. Só etapas de **negócio**. |
| **Situação do atendimento** | Quem está cuidando da conversa agora: `ia`, `aguardando_humano`, `humano`, `encerrado`. Pertence à **conversa**, não à oportunidade. |
| **Régua de relacionamento** | Regras "quando X, depois de Y, faça Z". |
| **Próximo contato** | Toda pessoa tem uma próxima ação agendada (data + motivo). |
| **Evento** | Tudo o que acontece com o contato, para a linha do tempo. |

Rótulos mudam por nicho (usar a config de nichos da spec de perfil): "Paciente" na odontologia, "Cliente" na imobiliária.

## 3. Escopo

### Dentro
1. Contato com ficha 360 (perfil + linha do tempo + oportunidades + próximo contato + ligações).
2. Oportunidades e múltiplos funis configuráveis.
3. Separar a situação do atendimento das etapas do CRM, com uma **Fila de atendimento** própria.
4. Próximo contato obrigatório + alerta "sem próximo passo".
5. Régua de relacionamento com regras configuráveis e execução automática.
6. Migração dos dados do CRM atual.

### Fora (agora)
- Integração Clinicorp (deixar ponto de entrada para eventos externos).
- Busca semântica, grafo completo, visualização em grafo.
- Segmentos avançados e testes A/B.
- Vídeos personalizados gerados automaticamente (a régua só referencia um modelo de mensagem/mídia já existente).

## 4. Modelo de dados

> Adapte ao ORM e às convenções. Tudo isolado por `tenant_id`.

### 4.1 `contato` (evoluir a tabela existente)
Manter campos atuais. Adicionar:
- `situacao` enum (`lead`, `paciente_ativo`, `paciente_inativo`, `ex_paciente`)
- `origem` enum (`anuncio`, `whatsapp_direto`, `indicacao`, `cadastro_manual`, `instagram`, `site`, `outro`). Já existe algo parecido nos cards do CRM ("Anúncio", "WhatsApp direto (QR)", "Cadastro manual"); reaproveitar.
- `indicado_por_contato_id` fk nullable
- `responsavel_id` fk usuário nullable
- `opt_out` bool + `opt_out_em` (não recebe régua/campanhas)
- `proximo_contato_em` timestamp nullable (desnormalizado de 4.6 para listagem e alerta)

### 4.2 `contato_ligacao`
Ligações entre pessoas: `contato_origem_id`, `contato_destino_id`, `tipo` (`responsavel_por`, `parente_de`, `indicou`), `created_at`.
Ex.: a mãe é contato no WhatsApp e `responsavel_por` o filho.

### 4.3 `funil` e `etapa`
- `funil`: `id`, `tenant_id`, `nome`, `tipo` (`novo_paciente`, `tratamento`, `retorno`, `reativacao`, `personalizado`), `ordem`, `ativo`.
- `etapa`: `id`, `funil_id`, `nome`, `ordem`, `tipo` (`aberta`, `ganha`, `perdida`), `prazo_dias` nullable.

Funis padrão criados para tenants de odontologia (seed por nicho):
- **Novo paciente:** Novo lead → Em conversa → Avaliação agendada → Faltou → Compareceu → Orçamento enviado → Fechou (ganha) / Perdido (perdida)
- **Tratamento:** Em tratamento → Concluído (ganha) / Interrompido (perdida)
- **Retorno e pós-tratamento:** A contatar → Contatado → Agendado → Fechou (ganha) / Sem interesse (perdida)
- **Reativação:** A contatar → Respondeu → Agendado → Voltou (ganha) / Sem retorno (perdida)

O tenant pode editar etapas (a tela "Configurar etapas" já existe; estender para múltiplos funis).

### 4.4 `oportunidade`
- `id`, `tenant_id`, `contato_id`, `funil_id`, `etapa_id`
- `titulo` (ex.: "Implante", "Clareamento")
- `interesse` string/enum por nicho (usar especialidades da config de nichos)
- `valor_estimado` decimal nullable
- `motivo_perda` enum nullable (`preco`, `medo`, `tempo`, `concorrente`, `sem_resposta`, `outro`) + texto
- `responsavel_id` fk nullable
- `origem_regra_id` fk nullable (se criada pela régua)
- `oportunidade_anterior_id` fk nullable (encadeia: implante → clareamento)
- `aberta_em`, `fechada_em`, `updated_at`

### 4.5 Situação do atendimento (na conversa)
Na entidade de conversa existente, adicionar ou reaproveitar:
- `situacao_atendimento` enum (`ia`, `aguardando_humano`, `humano`, `encerrado`)
- `atendente_id` fk nullable
- `aguardando_desde` timestamp nullable

Os "Indicadores do transbordo" e "Prazos do transbordo" atuais passam a ler daqui. **Não perder essas funcionalidades.**

### 4.6 `proximo_contato`
- `id`, `tenant_id`, `contato_id`, `oportunidade_id` nullable
- `agendado_para` timestamp
- `motivo` string
- `canal` enum (`whatsapp`, `ligacao`, `outro`)
- `executor` enum (`automatico`, `humano`)
- `regra_id` fk nullable
- `status` enum (`pendente`, `feito`, `cancelado`, `falhou`)
- `executado_em`

Regra: ao concluir ou cancelar um próximo contato, o sistema (ou o usuário) deve definir o seguinte. Contatos com `situacao` ≠ `ex_paciente`, sem `opt_out` e sem próximo contato pendente entram no alerta "sem próximo passo".

### 4.7 `regra_relacionamento` (régua)
- `id`, `tenant_id`, `nome`, `ativa`
- `gatilho` enum:
  - `oportunidade_etapa` (ex.: entrou em "Concluído" do funil Tratamento; filtro por `interesse`)
  - `aniversario`
  - `sem_interacao` (N dias sem evento)
  - `falta` (entrou em "Faltou")
  - `data_fixa` (ex.: recesso)
- `filtros` json (interesse, situação do contato, funil, etapa)
- `espera_dias` int (0 = imediato; para aniversário, dias antes/depois)
- `acao` enum:
  - `enviar_mensagem` (usa modelo/template existente de Disparos/Campanhas)
  - `criar_oportunidade` (funil + etapa + título)
  - `criar_tarefa_humana` (vira próximo contato com executor humano)
- `acao_config` json
- `respeitar_horario` bool (usar horário de funcionamento do tenant)

Exemplos seed para odontologia (criados **inativos**, a clínica ativa):
1. Tratamento "Implante" concluído + 90 dias → criar oportunidade "Clareamento" no funil Retorno + enviar mensagem.
2. Aniversário → enviar mensagem de aniversário (modelo com mídia).
3. Entrou em "Faltou" → enviar mensagem de resgate em 2h + tarefa humana se não responder em 24h.
4. Sem interação 180 dias → criar oportunidade no funil Reativação.
5. Última consulta + 180 dias → lembrete de revisão.

### 4.8 `evento_contato` (linha do tempo)
- `id`, `tenant_id`, `contato_id`, `oportunidade_id` nullable
- `tipo` (`mensagem_recebida`, `mensagem_enviada`, `etapa_alterada`, `oportunidade_criada`, `consulta_agendada`, `faltou`, `compareceu`, `campanha_recebida`, `regra_executada`, `nota`, `externo`)
- `dados` json, `origem` (`sistema`, `usuario`, `ia`, `integracao`), `autor_id` nullable, `created_at`

Gerar eventos a partir dos fluxos existentes (conversas, agenda, campanhas, disparos). `externo` fica reservado para integrações futuras.

## 5. Telas

### 5.1 Contatos (lista)
- Nome do menu segue o nicho ("Pacientes" na odontologia).
- Abas/filtros: **Todos | Leads | Pacientes ativos | Inativos**.
- Colunas extras: situação, oportunidades abertas (qtd), próximo contato (data + motivo), responsável.
- Filtro **"Sem próximo passo"** com contador em destaque.
- Manter "Continuar conversa" e ações atuais.

### 5.2 Ficha do contato (evoluir `/contatos/:id`)
Cabeçalho: nome, telefone, situação, responsável, origem, quem indicou, botões atuais (Conversar, Enviar mensagem).

Seções/abas:
- **Visão geral:** próximo contato (editar/concluir/reagendar), oportunidades abertas, últimas 5 interações.
- **Linha do tempo:** todos os eventos, filtráveis por tipo (substitui/absorve a aba "Histórico" atual).
- **Oportunidades:** abertas e encerradas, com funil, etapa, valor, motivo de perda; criar nova.
- **Perfil:** o formulário atual (nome, nascimento, sexo, endereço) + opt-out.
- **Ligações:** família, responsável por, indicou/foi indicado (lista simples, sem grafo visual).

### 5.3 CRM (evoluir `/crm`)
- Seletor de **funil** no topo.
- Colunas = etapas do funil selecionado (só negócio).
- Card mostra: contato, título/interesse, valor, origem, responsável, tempo na etapa, **etiqueta da situação do atendimento** (IA / Aguardando humano / Humano).
- Filtro rápido "Aguardando humano".
- Mover para etapa `perdida` exige motivo.
- Manter "Configurar etapas" (agora por funil), busca e filtros atuais.

### 5.4 Fila de atendimento (nova)
Kanban operacional da recepção, a partir das **conversas**:
- Colunas: **IA → Aguardando humano → Em atendimento humano → Encerrado (hoje)**.
- Card: contato, última mensagem, tempo aguardando, atendente, link para a conversa e para a oportunidade aberta.
- "Aguardando humano" ordenado por tempo de espera, com destaque quando passar do prazo do transbordo.
- Mover os "Indicadores do transbordo" e "Prazos do transbordo" para esta tela.
- Local sugerido: aba dentro de **Conversas** ("Lista | Fila"). Se ficar ruim, item próprio no menu.

### 5.5 Régua de relacionamento (nova)
Em **Campanhas** (aba "Régua") ou item próprio:
- Lista de regras (ativa/inativa, gatilho, ação, execuções no mês).
- Criar/editar regra com formulário guiado: **Quando** (gatilho + filtros) → **Esperar** (dias) → **Fazer** (ação).
- Prévia: "Esta regra afetaria hoje X contatos".
- Log de execuções por regra.

## 6. Regras de negócio

1. **Um contato, várias oportunidades.** Nunca duplicar contato por telefone dentro do tenant.
2. **Situação do contato** recalculada quando: oportunidade ganha no funil Novo paciente ou Tratamento → `paciente_ativo`; sem evento há N dias (config, padrão 365) → `paciente_inativo`.
3. **Régua:**
   - Executada por job agendado (idempotente: nunca executar a mesma regra duas vezes para o mesmo contato/gatilho).
   - Respeitar `opt_out`, horário de funcionamento e limite de envios do tenant.
   - **Regras da Meta:** fora da janela de 24h só é possível enviar **template aprovado**. Ações `enviar_mensagem` da régua devem usar template quando a janela estiver fechada; se não houver template válido, registrar `falhou` e criar tarefa humana.
   - Cada execução gera `evento_contato` (`regra_executada`) e cria/atualiza o próximo contato.
   - Custos de envio entram no total da aba Disparos/Campanhas.
4. **Situação do atendimento** muda pelos fluxos atuais de transbordo (IA ↔ humano). Mudar de etapa no CRM **não** altera a situação do atendimento, e vice-versa.
5. **Permissões:** usuários do tenant veem tudo do próprio tenant. Configurar funis e régua: apenas papéis de gestão/dono (verificar o modelo de papéis existente).
6. **LGPD:** nada de dado clínico. Opt-out sempre respeitado e registrado.

## 7. Migração do CRM atual

Etapas atuais do Instituto do Sorriso: Novo lead (688), Atendimento IA (550), Aguardando humano (0), Em atendimento humano (13), Agendado (66), Compareceu…

1. Criar funis padrão para cada tenant (seed por nicho).
2. Para cada lead do CRM atual, criar/vincular o **contato** e uma **oportunidade** no funil "Novo paciente":
   - Novo lead → Novo lead
   - Atendimento IA / Aguardando humano / Em atendimento humano → **Em conversa** + gravar a `situacao_atendimento` equivalente na conversa
   - Agendado → Avaliação agendada
   - Compareceu → Compareceu
   - Etapas personalizadas: mapear por nome; sem correspondência → manter como etapa extra do funil "Novo paciente".
3. Migração **reversível** e com **dry-run** que mostra a contagem por etapa antes de aplicar.
4. Rodar primeiro em um tenant de teste.

## 8. Critérios de aceite

- [ ] Um contato pode ter várias oportunidades em funis diferentes; a jornada de referência (seção 1) é possível de ponta a ponta.
- [ ] CRM com seletor de funil; colunas só de negócio; etiqueta e filtro de situação do atendimento nos cards.
- [ ] Fila de atendimento funciona e mantém indicadores e prazos do transbordo.
- [ ] Perder oportunidade exige motivo.
- [ ] Ficha do contato com visão geral, linha do tempo, oportunidades, perfil e ligações.
- [ ] Todo contato elegível tem próximo contato ou aparece em "Sem próximo passo".
- [ ] Régua: criar regra, prévia de afetados, execução idempotente, log, respeito a opt-out, horário e janela de 24h/template.
- [ ] Regras seed de odontologia criadas inativas.
- [ ] Migração com dry-run, contagens batendo, e nenhuma conversa ou contato perdido.
- [ ] Nenhuma funcionalidade atual (Continuar conversa, Configurar etapas, transbordo, busca) quebrada.

## 9. Ordem sugerida

1. Explorar o código: contatos, CRM/leads, conversas e transbordo, agenda, campanhas/disparos, jobs agendados, papéis. **Resumir e propor plano antes de codar.**
2. Modelo de dados + seeds de funis por nicho.
3. Separar situação do atendimento + **Fila de atendimento** (entrega independente, já melhora o dia a dia da clínica).
4. Oportunidades + CRM multi-funil + migração (dry-run primeiro).
5. Eventos da linha do tempo a partir dos fluxos existentes.
6. Ficha do contato.
7. Próximo contato + alerta "sem próximo passo".
8. Régua de relacionamento (modelo, job, telas, seeds).
9. Revisão dos critérios de aceite.

## 10. Como trabalhar comigo

- Comece pelo passo 1 e me mostre o resumo e o plano antes de alterar código.
- PRs pequenos, um por etapa da seção 9.
- Se algo conflitar com o código existente, **pare e pergunte**.
- Não remova funcionalidades; mova quando a spec pedir.
- Textos da interface em português do Brasil.

## 11. Perguntas em aberto

- Onde ficam hoje os leads do CRM e como se relacionam com contatos e conversas (mesma entidade?).
- Como o transbordo IA ↔ humano é controlado hoje e onde fica o estado.
- Se a Agenda atual registra comparecimento/falta (necessário para gatilhos).
- Se já existe infraestrutura de jobs agendados (cron/filas) para a régua.
- Quais templates aprovados da Meta o tenant já tem para usar nas regras seed.