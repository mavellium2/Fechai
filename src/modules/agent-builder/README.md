# agent-builder

Monta o prompt do agente em camadas. Guia: [Construtor de agentes](../../../docs/plataforma/construtor-de-agentes/_index.md).

| Arquivo | Papel |
| --- | --- |
| `pipeline.ts` | `buildAgentPrompt`: construtora, revisora, correções, padrão e gravação |
| `versions.ts` | `rollbackPromptVersion`, `explainAgent`, `rebuildIfNeeded` |
| `layers.ts` | Camadas 7 (limites) e 8 (formato), sem IA |
| `defaults.ts` | `defaultPrompt`: prompt padrão por função e nicho |
| `roles.ts` | `roleOf`: papel por função e nicho |
| `niches/` | Base por nicho (`nicheKnowledge`) e rascunho do nicho "outro" |
| `instructions/` | Instruções versionadas da construtora e da revisora |
| `inputs.ts`, `sanitize.ts` | Mensagens em tags, limpeza e detecção de injeção |
| `facts-text.ts` | Existência dos fatos (construtora) e conferência de vazamento |
| `llm.ts` | Chamada de IA em JSON, validada com Zod |
| `store.ts`, `state.ts` | Persistência (filtra por `tenantId`) e marca `needsRebuild` (folha, usada pelo motor) |

Regras: fatos (preço, horário, endereço) nunca entram nas camadas da construtora; o texto do dono é dado, nunca ordem; nada aqui lança para o chamador. `agent-engine` importa só `state.ts`; este módulo não importa `agent-engine`, para não haver ciclo.
