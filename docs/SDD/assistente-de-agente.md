# SDD — Assistente de configuração do agente

23 de dez. de 2026 · @Mavellium · Status: implementado na branch `feat/painel-melhorias`; follow-up em dias úteis e confirmação para prompt editado à mão entregues em 23/12/2026

## Visão geral

Em cada agente, o cliente tem um chat onde descreve o que quer e pede alterações em linguagem comum. O assistente sabe qual configuração mexer, mostra o antes e depois e aplica após a confirmação. Tudo continua editável à mão nas telas atuais.

**Problema.** Criar e ajustar um agente é confuso: o cliente não sabe o que o sistema faz, onde fica cada função nem o que não é possível. Regras escritas no prompt não mudam comportamentos que são do sistema (ex.: horário do follow-up). Cada negócio usa o agente de um jeito (primeiro atendimento, pós-atendimento, RH).

**Métricas.**
- % de pedidos resolvidos pelo chat sem ajuda da Mavellium.
- % de mudanças desfeitas (indica que o assistente entendeu errado).
- Pedidos recusados por falta de função, agrupados (entrada para o roadmap).

## Escopo

### Fase 1 — alterar um agente existente
| Área | Exemplo de pedido | Onde grava |
| --- | --- | --- |
| Tom e regras de conversa | "Fala mais informal" | persona (`personaDraft` → `systemPrompt`) |
| Follow-up | "Só cobra em horário comercial" | `TenantAction` `follow_up.config` |
| Chamar a equipe | "Quando pedirem preço, passa pra mim" | `TenantAction` `handoff_human.config` |
| Ouvir e responder áudio | "Responde em áudio com a minha voz" | `Agent.listenAudio`, `speakReplies`, `voiceId` |
| Ligar e desligar o agente | "Para de responder" | `Agent.enabled` |

### Fase 2
- Criar um agente novo pela função (primeiro atendimento, pós-atendimento, RH, outro), com roteiro próprio por função e nicho.
- Vários agentes no mesmo número: regra de qual atende e continua cada conversa. Precisa de SDD próprio.

### Fora de escopo
- Proteções do sistema, que não são configuráveis: agrupar mensagens seguidas antes de responder e não responder mensagem antiga. São correções à parte e **pré-requisito** deste SDD.
- Disparos e campanhas.
- Funções novas criadas sob demanda pelo assistente.

## Primeiro agente (decidido em 23/12/2026)

O onboarding só descobre o cliente. O primeiro agente nasce conversando com o assistente, e teste, WhatsApp e ativação passam a ser o fim desse fluxo.

1. **Onboarding (descoberta).** Guarda só quem é o cliente e o que ele precisa: tipo de negócio, o que o agente vai fazer (`tasks`), atendimentos separados (`separations`) e o que veio do cadastro. Termina quando esses campos estão confirmados: `Tenant.onboardingCompleted = true` e a sessão vai de `coletando` para `testando`. Não aplica ficha nenhuma ao agente.
2. **Primeiro agente.** Rota `/primeiro-agente`: o chat do assistente ao lado de três passos (Testar, Conectar o WhatsApp, Ativar). O agente principal já nasce no cadastro (`provision.ts`); se a conta não tiver nenhum, cria um desligado. O assistente recebe a descoberta como contexto e conduz as perguntas da configuração (serviços e preços, horários, endereço, convênios, pagamento, tom, nome, quando chamar a equipe).
3. **Máquina de estados.** Reaproveita `OnboardingSession.status`: `testando` → `conectando` → `conectado` → `ativo`. O agente fica desligado até "Ativar". `onboardingCompleted` deixa de significar "agente no ar".
4. **Catálogo.** Entram funções novas para o que a ficha configurava: expediente e agenda, e informações do negócio (endereço, serviços, preços, convênios, pagamento).
5. **Redirecionamento do painel.** Descoberta incompleta leva a `/onboarding`. Descoberta concluída e primeiro agente ainda não ativado nem adiado ("Conectar depois") leva a `/primeiro-agente`, uma vez por sessão de navegação.

## Experiência

1. No agente, o botão "Ajustar conversando" abre o chat ao lado da configuração.
2. O cliente pede. Se o pedido for ambíguo, o assistente faz uma pergunta por vez, com opções.
3. O assistente mostra um cartão com a mudança: o que muda, antes, depois e um link para a tela manual.
4. O cliente toca em **Testar**, **Aplicar** ou **Cancelar**.
5. Depois de aplicar, aparece **Desfazer**.

Exemplos de resposta:
- Possível: "Vou mudar o follow-up para sair das 8h às 18h. Hoje está das 6h às 22h."
- Parcial: "Hoje o agente só responde em áudio quando o cliente manda áudio. Ativo assim?"
- Impossível: "O Fechai ainda não faz isso. Registrei o pedido."

## Catálogo de funções

Uma lista única em código, lida pelo assistente. Cada item declara:

| Campo | Conteúdo |
| --- | --- |
| `key` | identificador |
| `label` e `description` | texto em linguagem do cliente |
| `limits` | o que a função não faz |
| `screen` | caminho da tela manual |
| `schema` | parâmetros aceitos (Zod) |
| `read` / `apply` | leitura e gravação pela mesma função que a tela usa |
| `permission` | permissão exigida em `src/lib/permissions.ts` |
| `requires` | pré-requisitos (plano, voz gravada, número conectado) |

O assistente só altera o que está no catálogo. Função nova entra no catálogo na mesma entrega.

## Arquitetura

Módulo novo em `src/modules/agent-assistant/`.

1. **Turno.** O modelo recebe o catálogo e a configuração atual do agente, e chama funções (`consultar`, `propor`, `registrar_pedido`). Reaproveita o padrão de `modules/onboarding-chat`.
2. **Proposta.** `propor` valida os parâmetros e grava antes, depois e hash do estado. Nada muda no agente.
3. **Aplicação.** Só pelo botão, em Server Action com permissão. Se o hash mudou (alguém editou à mão), a proposta fica desatualizada.
4. **Desfazer.** Nova gravação com o "antes", com a mesma checagem de hash.

Reaproveita de `modules/agent-mcp`: diff, hash e estados (`pending`, `applied`, `rejected`, `expired`, `stale`). Lá quem aprova é o superadmin; aqui é o dono da conta. A aplicação precisa ser própria e não pode abrir a aprovação do MCP ao cliente.

### Regras que não podem quebrar
- A IA nunca grava no banco. Ela propõe e o servidor valida.
- A conta vem da sessão, nunca de argumento do modelo.
- Todo acesso ao banco filtra por `tenantId`.
- Mudança altera **só o campo pedido**. Nunca reaplica a ficha inteira do onboarding.
- Ligar qualquer envio automático ao contato exige confirmação explícita.
- Aplicar e desfazer registram auditoria.

## Dados

Modelo novo (mudança de schema: `prisma db push` e `prisma generate` para web e worker):

```
AssistantChange
  id, tenantId, agentId, userId
  capabilityKey
  before Json, after Json, baseHash
  status   pending | applied | rejected | expired | stale | undone
  createdAt, appliedAt, expiresAt
```

Mais o histórico do chat por agente e a lista de pedidos não atendidos.

## Riscos

| Risco | Mitigação |
| --- | --- |
| Recompor o `systemPrompt` pela persona apagar ajuste feito direto no prompt | Detectar prompt editado à mão; nesse caso, avisar e mostrar o diff completo antes de aplicar. **Verificar `applyPersonaAnswers` antes de começar.** |
| Assistente escolher a configuração errada | Cartão de antes e depois, teste e desfazer |
| Instrução vinda de documento enviado pelo cliente | Usar `injection-guard` e só aplicar pelo botão |
| Custo de IA | Definir se o chat consome a cota do plano |

## Critérios de aceite (fase 1)

- [ ] "Só cobra em horário comercial" altera a janela do follow-up e não toca no prompt.
- [ ] Nada muda no agente antes do toque em Aplicar.
- [ ] Editar à mão entre a proposta e a aplicação deixa a proposta desatualizada.
- [ ] Desfazer restaura o valor anterior.
- [ ] Usuário sem permissão não aplica.
- [ ] Uma conta não lê nem altera agente de outra (teste de integração).
- [ ] Pedido fora do catálogo é recusado e registrado, sem prometer prazo.
- [ ] A mudança feita pelo chat aparece igual na tela manual.

## Ordem de entrega

1. Correções de mensagens seguidas, mensagem antiga e janela do follow-up.
2. Catálogo com as funções da fase 1.
3. Propor, aplicar e desfazer (sem IA, com testes).
4. Chat.
5. Piloto na Ademicon e no Instituto do Sorriso.

## Em aberto

| Pergunta | Sugestão |
| --- | --- |
| Quem usa o chat? | Quem já pode editar o agente |
| Consome cota do plano? | Não na fase 1, com limite diário |
| "Áudio personalizado" é responder na voz do dono ou também mandar áudio sem o cliente ter mandado? | Fase 1: só responder, como hoje |
| Horário comercial padrão | **Decidido:** 8h às 18h, segunda a sexta. Janela já salva sem dias continua valendo todo dia. |
