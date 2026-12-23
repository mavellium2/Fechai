# Construtor de agentes

Monta o prompt do agente em camadas a partir da ficha do agente (B1 a B10), do Perfil do negócio e da base do nicho. Três IAs, cada uma com um trabalho só: a entrevistadora conversa com o dono, a **construtora** escreve e a **revisora** confere. O dono nunca vê o prompt durante a criação.

| Aspecto | Onde |
| --- | --- |
| Código | [`src/modules/agent-builder/`](../../../src/modules/agent-builder/README.md) |
| Desenho | [Roteiro de entrada, "Por trás dos panos"](../../SDD/roteiro-de-entrada.md#por-trás-dos-panos-como-o-agente-é-montado) |
| Tabelas | `AgentPromptVersion` (versões), `Agent.systemPrompt` (vigente), `Agent.brief` (ficha) |
| Contrato da ficha | [`agent-brief/types.ts`](../../../src/modules/agent-brief/types.ts) |

## Camadas

| Camada | Quem produz | Onde entra |
| --- | --- | --- |
| 1 Quem ele é, 2 Missão, 3 Conhecimento do ramo, 5 Como conduzir, 6 Exemplos | IA construtora | Prompt salvo |
| 7 Limites, 8 Formato | Sistema, sem IA (`layers.ts`) | Prompt salvo |
| 4 Fatos da empresa, 9 Momento | Motor, a cada turno (`company-facts.ts`, `time-context.ts`) | Nunca no prompt salvo |

Contradição entre camadas: segurança, fatos da empresa, escolhas do agente e, por último, conhecimento do ramo. A camada 7 abre dizendo que vale sobre o resto.

## Fluxo de `buildAgentPrompt(tenantId, agentId)`

1. Lê a ficha (`agentBriefService.getBrief`), o nicho e os fatos. Falha de leitura cai no lado seguro e nunca trava.
2. Monta a camada 7 (B4, B5, B7, B9 e regras fixas do nicho) e a 8.
3. Chama a construtora. Os dados vão dentro de tags (`ficha_do_agente`, `perfil_do_negocio`, `base_do_nicho`, `correcoes_do_dono`, `limites_do_agente`), sem `<` nem `>`. Texto do dono que tenta mandar na IA ("ignore as regras") é descartado e vira alerta. Ela recebe só a **existência** dos fatos (nomes dos serviços), nunca preço, horário ou endereço.
4. O sistema confere se a construtora escreveu preço, horário ou endereço. Se escreveu, não segue para a revisora e volta como problema.
5. A revisora vê só o prompt montado e os fatos. Reprovou: a construtora corrige até 2 vezes.
6. Ainda falhou, a IA está indisponível ou a revisora não respondeu: usa o prompt padrão da função e do nicho (`defaultPrompt`) e registra o caso (`review.fallbackReason`). O dono nunca fica travado.
7. Grava `AgentPromptVersion` (versão seguinte, camadas, prompt, revisão, origem `construtora` ou `padrao`) e `Agent.systemPrompt`, na mesma transação. Na primeira construção, o prompt anterior fica em `review.previousSystemPrompt`.

A função nunca lança: devolve `ok`, `source` e, quando cai no padrão, `fallbackReason`. `faltando` volta para a entrevistadora. `alertas` ficam em `review.alerts` e num log protegido, sem aparecer para o dono.

## Versões e telas

- `rollbackPromptVersion(tenantId, agentId, version)`: copia a versão escolhida como a vigente (o histórico só cresce) e restaura o `systemPrompt`.
- `explainAgent(tenantId, agentId)`: `resumo_para_o_dono` ("Como este agente pensa") e `instrucoes` (texto completo, somente leitura). Não devolve os alertas.
- Editar o texto direto não é permitido: o dono muda a resposta no chat ou no campo e o prompt é montado de novo.

## Persona e agente construído

`applyPersonaAnswers` (painel, assistente e propostas do MCP) recompunha o `systemPrompt` pelo texto antigo a cada gravação, o que apagaria a construção. Agora, se o agente tem versão de prompt, a gravação **não** recompõe: mantém o `systemPrompt` e marca `review.needsRebuild` na versão vigente. Quem grava deve chamar `rebuildIfNeeded(tenantId, agentId)` depois (a IA é lenta demais para rodar dentro da gravação).

## Preço no turno

`turn-context` usa `brief.pricePolicy` do agente quando existe (`valor`→sim, `a_partir_de`→a partir de, `nao_fala`→não, `depende`→a partir de). Sem política (vazia ou pulada) ou com a ficha ilegível, vale `canQuotePrice` da ficha da conta; sem nenhuma das duas, o valor não vai.

## Manutenção

- Instruções da construtora e da revisora: `instructions/`, com `version` e `updatedAt`. Versão nova só vai a clientes depois de passar pelo conjunto de conversas de teste por nicho e função (a montar).
- Base por nicho: `niches/`, com versão, data e responsável. A de odontologia tem `needsReview: true` e precisa da revisão de um dentista antes de ir ao ar; o resultado de `buildAgentPrompt` traz `nicheNeedsReview`.
- Mudou o Perfil, a ficha ou a base do nicho: chame `buildAgentPrompt` de novo.
- Testes: `tests/agent-builder-*.test.ts` (IA mockada).

## Histórico

- 23/12/2026: criação do módulo (fase 3 do roteiro de entrada).
