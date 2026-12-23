# Criar agente (Fluxo B)

Roteiro único de até 10 perguntas (B1 a B10) usado para criar qualquer agente: o primeiro, um novo ou uma cópia. A SPEC é [roteiro de entrada](../../SDD/roteiro-de-entrada.md#fluxo-b-criar-agente); esta página descreve os dados e as regras que já existem no código (fase 3, parte de dados e roteiro).

| Aspecto | Onde |
| --- | --- |
| Entrada | Conversa do assistente em modo `agent_flow` e telas de criação (outras peças da fase 3) |
| Acesso | Quem pode criar agentes na conta (`requirePermission` nas actions que chamam o serviço) |
| Código | [`src/modules/agent-brief`](../../../src/modules/agent-brief/README.md) |

## Onde a informação fica

- A **ficha do agente** é `Agent.brief` (Json, formato `AgentBrief` em [`types.ts`](../../../src/modules/agent-brief/types.ts)). Cada campo guarda valor, estado (`vazio`, `a_confirmar`, `confirmado`, `pulado`), origem (`dono`, `material`, `ia`) e data.
- O que vale para o negócio inteiro mora no [Perfil do negócio](../perfil-do-negocio/_index.md). O roteiro nunca pergunta o que o Perfil já confirma.
- Versões do prompt montado ficam em `AgentPromptVersion` (usado pelo construtor de prompt).
- Medição do roteiro: `AgentFlowEvent` guarda só o código da pergunta e a hora. O texto da resposta nunca vai para telemetria nem para log.

## Regras do roteiro

- **Perguntas por função.** B1, B2, B3, B7, B8 e B10 valem sempre. B4, B5, B6 e B9 seguem a tabela da SPEC. Em "Uma campanha" a B4 só entra se as tarefas agendam; em "Outra coisa", B4 e B5 entram conforme as tarefas.
- **Próxima pergunta.** Pula o que está confirmado ou pulado. Resposta entendida pela IA (`a_confirmar`) volta para o dono confirmar.
- **Sem agenda conectada** (Google, Clinicorp ou iCloud habilitado e funcionando), a B4 não é perguntada: a ficha guarda `anotar` como padrão a confirmar, e "marcar direto" é recusado com a explicação do limite.
- **B5** sempre existe. Se o Perfil não tem valores nos serviços, o texto avisa que o valor vai para o Perfil (quem grava lá é o assistente).
- **B7.** "Pediu para falar com uma pessoa" sempre entra. Na clínica, "Dor forte, sangramento ou trauma" também. Na imobiliária, "Proposta de valor" vem sugerida.
- **Copiar agente.** Leva função, tarefas, limites (B4 a B9) e tom. Nome, público e número ficam vazios e são sempre perguntados.

## O que impede Ativar

Ativar libera quando a ficha e o Perfil têm:

- nome do agente, função, público e ao menos uma tarefa;
- quem ele chama e quando (B7); na imobiliária, quem recebe os contatos;
- regra de preço, nas funções que usam a B5;
- na clínica, o que fazer em urgência (campo `urgency` do Perfil, confirmado) e, em "Atender e agendar", a informação de avaliação (`evaluation`).

Cada item volta como frase em português. WhatsApp conectado é conferido por quem ativa, não por este módulo.

## Fechamento

As listas "Ele já faz", "Ele não faz" e "Falta configurar" saem da configuração real: a ficha, as ações ligadas do agente (`TenantAction`) e o Perfil. Uma tarefa só aparece em "faz" se estiver ligada e configurada; as demais vão para "falta configurar".

## Referências

- [Contrato e arquivos do módulo](../../../src/modules/agent-brief/README.md)
- [SPEC do roteiro](../../SDD/roteiro-de-entrada.md)
- [Perfil do negócio](../perfil-do-negocio/_index.md)

## Histórico

- 2026-12-23: dados e roteiro (ficha, perguntas por função, bloqueios de ativação, fechamento, cópia e medição).
