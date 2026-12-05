# SDD — Perfil do Cliente (Admin do Fechai)

> Spec para o Claude Code. Leia inteiro antes de começar. Explore o código existente antes de propor mudanças e adapte nomes, ORM e padrões ao que o projeto já usa.

## 1. Contexto

O Fechai é a plataforma da Mavellium de **gestão do atendimento e do relacionamento com o paciente/cliente**. Não é só uma IA de WhatsApp: o WhatsApp é um dos canais, e a IA é uma das ferramentas.

Hoje, cada cliente da Mavellium é um **tenant**. O tenant é genérico: guarda plano, cota, status do WhatsApp e quantidade de usuários, leads e conversas. **Não sabemos quem é o cliente**, nem nicho, porte, como atende, como cuida do relacionamento ou qual era a situação antes do Fechai.

Sem esses dados não conseguimos segmentar clientes, criar pacotes por nicho, provar ROI, comparar clientes parecidos nem entender o mercado.

Foco atual de mercado: **clínicas odontológicas**. Mesmo assim, o sistema aceita outros nichos (ex.: imobiliárias). O modelo de dados precisa ser **comum a todos**, com **opções que variam por nicho**.

## 2. Objetivo desta entrega

Transformar a área admin de "Contas" (visão técnica) em **"Clientes"** (visão de negócio), com:

1. Um **perfil do cliente** estruturado, ligado ao tenant, com **histórico de alterações**.
2. Um **cadastro em etapas** (wizard) para criar clientes.
3. Uma **ficha do cliente** com abas, começando pela aba **Perfil**.
4. Uma **lista de clientes** melhorada.

## 3. Fora do escopo (não fazer agora)

- Módulo de pesquisas periódicas (ele vai gravar nos mesmos campos depois; deixe o modelo preparado).
- Perfil detalhado de usuários além de cargo e papel na compra.
- Health score calculado, abas Resultados, Pesquisas e Atendimento com dados reais (podem existir como abas vazias com "em breve").
- Integração com Clinicorp, grafo de pacientes, campanhas.
- Cadastro feito pelo próprio cliente (por enquanto só o admin da Mavellium cadastra).

## 4. Modelo de dados

> Adapte ao ORM e às convenções do projeto. Não quebre o modelo atual de tenant, que continua sendo a unidade de isolamento.

### 4.1 `tenant_profile` (1:1 com tenant)

**Identificação**
| Campo | Tipo | Obrig. | Observação |
|---|---|---|---|
| nome_fantasia | string | sim | |
| razao_social | string | não | |
| cnpj | string | não | validar formato; único quando preenchido |
| cidade | string | sim | |
| uf | string(2) | sim | |
| responsavel_nome | string | sim | contato principal da conta |
| responsavel_cargo | string | não | |
| responsavel_telefone | string | não | |
| responsavel_email | string | não | |

**Negócio**
| Campo | Tipo | Obrig. | Observação |
|---|---|---|---|
| nicho | enum | sim | `odontologia`, `imobiliaria`, `outro` |
| nicho_outro | string | não | quando nicho = outro |
| especialidades | string[] | não | opções dependem do nicho (ver 4.4) |
| modelo_atendimento | enum | não | `particular`, `convenio`, `misto` (fazer sentido principalmente para saúde) |
| num_unidades | int | não | |
| num_profissionais | int | não | dentistas, corretores etc. (rótulo muda por nicho) |
| num_pessoas_atendimento | int | não | |
| horario_funcionamento | json | não | por dia da semana: abre/fecha/fechado |

**Como atendem hoje**
| Campo | Tipo | Obs. |
|---|---|---|
| canais_atendimento | enum[] | `whatsapp`, `telefone`, `instagram`, `presencial`, `email`, `site` |
| canal_primeiro_contato | enum | mesma lista |
| quem_atende | enum[] | `dono`, `recepcao`, `crc`, `equipe_comercial`, `terceirizado` |
| tempo_medio_resposta | enum | `minutos`, `ate_1h`, `ate_4h`, `mesmo_dia`, `mais_de_1_dia` |

**Como cuidam do relacionamento**
| Campo | Tipo | Opções |
|---|---|---|
| confirmacao_consultas | enum | `nao_faz`, `ligacao`, `mensagem_manual`, `automatica` |
| acompanhamento_orcamentos | enum | `nao_faz`, `as_vezes`, `sempre` |
| responsavel_acompanhamento | string | livre |
| pos_atendimento | enum[] | `retorno`, `pesquisa_satisfacao`, `lembrete_manutencao`, `nenhum` |
| recuperacao_faltosos | enum | `nao_faz`, `as_vezes`, `rotina` |
| campanhas | enum[] | `aniversario`, `reativacao`, `promocoes`, `nenhuma` |

**Ferramentas atuais**
| Campo | Tipo | Opções |
|---|---|---|
| sistema_gestao | enum | `clinicorp`, `simples_dental`, `outro`, `nenhum` |
| sistema_gestao_outro | string | |
| controle_relacionamento | enum | `crm`, `planilha`, `caderno`, `nenhum` |
| indicadores_acompanhados | enum[] | `faltas`, `conversao`, `faturamento`, `nenhum` |

**Ponto de partida (antes do Fechai)** — estimativas, usadas no relatório de ROI
| Campo | Tipo | Obs. |
|---|---|---|
| baseline_taxa_faltas | decimal (%) | |
| baseline_conversao_orcamentos | decimal (%) | |
| baseline_clientes_novos_mes | enum faixa | `ate_20`, `21_50`, `51_100`, `101_200`, `mais_200` |
| baseline_clientes_nao_voltam | decimal (%) | |
| baseline_data | date | quando o ponto de partida foi registrado |

**Interno da Mavellium** (nunca visível ao cliente)
| Campo | Tipo | Obs. |
|---|---|---|
| data_inicio | date | |
| origem_cliente | enum | `indicacao`, `prospeccao`, `evento`, `inbound`, `outro` |
| responsavel_mavellium_id | FK usuário admin | quem acompanha o cliente |

**Controle**
- `etapa_cadastro_atual` (int) e `cadastro_concluido` (bool): permitem retomar o wizard.
- `created_at`, `updated_at`.

Plano e cota **continuam onde estão hoje** (no tenant). Não duplicar.

### 4.2 `tenant_profile_history` (histórico de alterações)

Toda alteração em campo do perfil gera uma linha. **Nunca sobrescrever sem registrar.**

| Campo | Tipo |
|---|---|
| id | pk |
| tenant_id | fk |
| campo | string (nome do campo) |
| valor_anterior | json |
| valor_novo | json |
| origem | enum: `cadastro`, `admin`, `pesquisa`, `sistema` |
| alterado_por | fk usuário (nullable para `sistema`) |
| created_at | timestamp |

Motivo: o perfil muda com o tempo (clínica cresce, troca de sistema), e o histórico é a base para mostrar evolução e ROI. A origem `pesquisa` será usada pelo futuro módulo de pesquisas.

### 4.3 Usuário (mudança mínima)

Adicionar ao usuário do tenant:
- `cargo`: enum `dono`, `profissional`, `recepcao`, `crc`, `gestor`, `outro`
- `papel_compra`: enum `decisor`, `influenciador`, `usuario`

### 4.4 Opções por nicho

Centralizar em **um arquivo de configuração** (não espalhar pelo código), ex.: `nichos.config.ts`:

```ts
odontologia: {
  rotuloProfissional: "Dentistas",
  rotuloCliente: "Paciente",
  especialidades: ["clinica_geral", "implante", "ortodontia", "estetica", "endodontia", "periodontia", "protese", "odontopediatria", "harmonizacao"],
  usaModeloAtendimento: true,
},
imobiliaria: {
  rotuloProfissional: "Corretores",
  rotuloCliente: "Cliente",
  especialidades: ["venda", "locacao", "lancamentos", "administracao"],
  usaModeloAtendimento: false,
},
outro: { rotuloProfissional: "Profissionais", rotuloCliente: "Cliente", especialidades: [], usaModeloAtendimento: false },
```

Adicionar um nicho novo deve ser só adicionar uma entrada aqui.

## 5. Telas

### 5.1 Lista de clientes (`/admin/contas` → renomear para "Clientes")

Colunas:
- **Cliente:** nome fantasia + badge do nicho + cidade/UF embaixo
- **Plano** (já existe)
- **Perfil:** % de completude (ver 6.2), com barra
- **Canais:** ícones dos canais conectados/declarados (WhatsApp vira um dos ícones)
- **Responsável Mavellium**
- **Status** (já existe)
- Ações: ver / gerenciar (já existem)

Filtros: nicho, UF/cidade, plano, status, "perfil incompleto" (< 100%).

O tenant interno "Plataforma (Admin)" fica **oculto por padrão**, com um filtro para exibir.

Tenants antigos sem perfil: mostrar nome do tenant, perfil 0% e um botão "Completar perfil" que abre o wizard na etapa 1, já com o nome preenchido.

### 5.2 Cadastro em etapas ("Nova conta" → "Novo cliente")

1. **Identificação**
2. **Negócio** (especialidades e rótulos mudam conforme o nicho escolhido)
3. **Como atendem hoje** + **Relacionamento** + **Ferramentas**
4. **Ponto de partida**
5. **Configuração técnica:** plano, cota, WhatsApp e o que o "Nova conta" faz hoje

Regras:
- Indicador de progresso com as 5 etapas.
- **Salvar a cada etapa** (rascunho). Fechar e voltar retoma de `etapa_cadastro_atual`.
- Só os campos marcados como obrigatórios bloqueiam o avanço. O resto pode ficar em branco.
- O tenant é criado na etapa 1 (status rascunho/inativo) ou na etapa 5. **Verifique como o tenant é criado hoje e escolha a opção que não quebra o fluxo atual.** Explique a escolha no PR.
- Gravações pelo wizard geram histórico com origem `cadastro`.

### 5.3 Ficha do cliente ("Gerenciar")

Abas:
- **Visão geral:** cabeçalho (nome, nicho, cidade, plano, status, responsável Mavellium, % do perfil) + cards com o ponto de partida.
- **Perfil:** todas as seções da 4.1, editáveis por seção. Cada seção mostra "última alteração em dd/mm/aaaa por X". Link "ver histórico" abre a lista de alterações daquela seção.
- **Pessoas:** usuários do tenant com cargo e papel na compra (editáveis).
- **Técnico:** tudo o que a tela "Gerenciar" mostra hoje (plano, cota, WhatsApp, agentes etc.). **Mover, não reescrever.**
- **Atendimento, Resultados, Pesquisas:** abas visíveis com estado vazio "em breve".

## 6. Regras de negócio

### 6.1 Permissões
- Só usuários com papel de admin/superadmin da Mavellium veem e editam o perfil.
- Os campos "Interno da Mavellium" nunca aparecem para usuários do tenant, nem em APIs acessíveis por eles.

### 6.2 Completude do perfil
- % = campos preenchidos / campos considerados × 100.
- Considerar todos os campos das seções Identificação, Negócio, Como atendem, Relacionamento, Ferramentas e Ponto de partida.
- Ignorar campos condicionais que não se aplicam (ex.: `nicho_outro` quando nicho ≠ outro; `modelo_atendimento` quando o nicho não usa).
- Calcular em uma função única e testada, reutilizada na lista e na ficha.

### 6.3 Histórico
- Gravar só campos que realmente mudaram.
- Gravação do perfil + histórico na **mesma transação**.

### 6.4 LGPD
- Coletar só os campos desta spec.
- Nenhum dado de paciente entra nesta entrega.

## 7. Critérios de aceite

- [ ] Migration cria `tenant_profile`, `tenant_profile_history` e os campos novos de usuário sem afetar tenants existentes.
- [ ] Tenants existentes aparecem na lista com perfil 0% e botão "Completar perfil".
- [ ] Wizard de 5 etapas cria um cliente completo, e um cliente pode ser retomado no meio.
- [ ] Especialidades e rótulos mudam conforme o nicho.
- [ ] Editar um campo na aba Perfil gera uma linha de histórico com valor anterior, novo, origem e autor.
- [ ] % de completude correto na lista e na ficha (com testes unitários da função).
- [ ] Filtros da lista funcionando (nicho, UF, plano, status, perfil incompleto).
- [ ] Tenant "Plataforma (Admin)" oculto por padrão.
- [ ] Aba Técnico mantém tudo o que a tela "Gerenciar" fazia antes.
- [ ] Campos internos não vazam para usuários do tenant (teste de API).
- [ ] Fluxo atual de criação de conta continua funcionando.

## 8. Ordem sugerida de implementação

1. Explorar o código: modelo de tenant, criação de conta, tela admin, padrões de form, auth/permissões. **Resumir o que encontrou antes de codar.**
2. Modelo de dados + migration + config de nichos.
3. Serviço de perfil (ler, salvar por seção, histórico, completude) + testes.
4. Ficha do cliente com abas (Perfil e Técnico primeiro).
5. Wizard de cadastro.
6. Lista de clientes (colunas, filtros, completar perfil).
7. Revisão dos critérios de aceite.

## 9. Como trabalhar comigo (instruções para o Claude Code)

- Comece pelo passo 1 da seção 8 e me mostre um resumo do que encontrou e um plano curto antes de alterar código.
- Faça em PRs/commits pequenos, por etapa da seção 8.
- Se algo nesta spec conflitar com o código existente, **pare e pergunte** em vez de assumir.
- Não remova nem reescreva funcionalidades existentes; mova quando a spec pedir.
- Textos da interface em português do Brasil.

## 10. Perguntas em aberto

- Onde o tenant é criado hoje e se um tenant em rascunho afeta cobrança, cota ou WhatsApp.
- Se já existe algum campo de perfil espalhado no tenant que deve migrar para `tenant_profile`.
- Se o "responsável Mavellium" deve ser um usuário admin existente ou um campo livre por enquanto.