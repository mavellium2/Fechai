# Agentes — Histórico

### 2026-12-24 — Conversa natural

- **Arquivos** `natural-conversation.ts`, `turn-prompt.ts`, `orchestrator.ts` e `follow-up/compose.ts`.
- **Razão** O tom natural dependia do texto escrito em cada agente.
- **Impacto** Todos os agentes seguem a mesma regra de conversa, e o menu numerado não chega ao contato.

### 2026-12-17 — Simulação visível na lista

A lista de recessos mostra o teste em andamento com contagem regressiva e ações para retomar ou encerrar.

### 2026-12-17 — Recesso em andamento

A tela destaca a regra vigente e a data de retorno no [painel de recessos](recessos.md).

### 2026-12-17 — Hora da simulação

O [teste de recesso](recessos.md#simular-este-recesso) tem data, hora inicial e final, contagem regressiva e encerramento automático da conversa isolada.

### 2026-12-17 — Modelos no aviso de recesso

[Recessos](recessos.md) permite escolher um modelo aprovado, preencher variáveis fixas e visualizar o texto enviado pelo QR Code.

### 2026-12-16 — Simulação por data

O teste agora abre diretamente no recesso salvo e restringe as datas ao intervalo escolhido. [Como testar](recessos.md#simular-este-recesso)

### 2026-12-16 — Recessos por agente

O editor ganhou [Recessos](recessos.md) para programar avisos, orientações temporárias e restrições de agenda sem alterar a configuração habitual. Períodos encerrados e cancelados continuam disponíveis para consulta.
### 2026-12-04 — Mensagem de aniversário no CRM

- **Arquivos** `AgentWizard.tsx`, `BirthdayReminderSettings.tsx`, `birthday-actions.ts` e `crm/birthday-config.ts`.
- **Impacto** Quem tem CRM ativo pode configurar no agente a felicitação para contatos com data de nascimento cadastrada. O envio começa desligado. A configuração permite escolher a data relativa ao aniversário, o horário, a mensagem e o desconto oferecido. A Meta usa um modelo aprovado com a oferta no texto ou em uma variável.

### 2026-11-25 — Comandos no grupo de transbordo

- **Arquivos** `handoff.ts` (`HANDOFF_GROUP_COMMANDS = true`), `HandoffSettings.tsx`, `crm/handoff-group.ts`.
- **Razão** O CRM-08 passa a ler o grupo, então o aviso pode prometer os comandos.
- **Impacto** O aviso termina com "Responda *assumo* ou reaja 👍 para ficar com este lead. *#ia* devolve para a IA.", e a tela de transferência mostra essa linha no exemplo e explica os comandos. O agente nunca responde no grupo.

### 2026-11-24 — Aviso de transbordo v2

- **Arquivos** `handoff.ts`, `handoff-notice.ts`, `handoff-form.ts`, `HandoffSettings.tsx`.
- **Razão** O CRM-06 pede o card em Aguardando humano, o link do card no aviso, o vínculo entre a mensagem do grupo e a conversa e a escolha de pausar a IA.
- **Impacto** O aviso ganha origem, motivo e link do card; cada espera vira um `HandoffNotice` com o `messageId`; transbordo repetido com espera aberta não avisa de novo; a pausa é opcional e desligada por padrão.

### 2026-11-23 — Documentação por funcionalidade

- **Arquivos** Esta pasta.
- **Razão** Reunir a entrada de Agentes, suas habilidades e o fluxo de teste.
- **Impacto** A documentação técnica do motor e o mapa da interface continuam disponíveis pelos links.

### 2026-10-27 — Agentes v7

- **Arquivos** `AgentDirectory`, `AgentWizard` e sandbox.
- **Impacto** Cards no diretório, editor com resumo e teste lateral com inspeção e comparação. [Registro da versão](../../../src/app/(dashboard)/agentes/README.md)
