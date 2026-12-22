# Padrões de código e manutenção

Define onde cada tipo de código fica, até que tamanho pode crescer e como refatorar sem mudar o comportamento. Vale para `src/` e `workers/`. Nomes, marca e regras de interface continuam em [CONVENTIONS.md](../../../CONVENTIONS.md).

| Preciso de | Onde |
| --- | --- |
| Passo a passo para editar ou refatorar | [Skill de manutenção](../../../.claude/skills/manutencao/SKILL.md) |
| O que será melhorado e em que ordem | [Plano de manutenção](../../plans/2026-12-22-manutencao-do-codigo.md) |
| Medir o código | [`medir.mjs`](../../../.claude/skills/manutencao/scripts/medir.mjs) |

## Regra principal

**O código que você toca não pode sair pior do que entrou.** O projeto tem dívida antiga, e ela não precisa ser paga em toda tarefa. O que não pode é crescer: função grande não ganha mais ramos, e módulos não ganham ciclos novos.

## Onde cada código fica

| Camada | Faz | Não faz |
| --- | --- | --- |
| `src/app/**/page.tsx` | Confere a permissão, chama leituras dos módulos e monta a tela | Cálculo de negócio |
| `src/app/**/actions.ts` e `*-actions.ts` | Autoriza, valida a entrada, chama **um** serviço do módulo, revalida a rota e traduz o resultado em mensagem | Regra de negócio, transação ou chamada a serviço externo |
| `src/app/api/**/route.ts` | Autentica, lê a requisição e chama o módulo | O mesmo que as actions |
| `src/modules/<nome>/` | Regras, consultas, gravações e integrações do domínio | Importar de `src/app` ou `src/components` |
| `src/lib/` | Infraestrutura sem regra de domínio | Importar de `src/modules` em código novo |
| `workers/` | Agenda e executa os serviços dos módulos | Guardar regra que o painel também usa |

Consulta nova ao banco entra no módulo e recebe `tenantId`. As consultas que já existem em `src/app` saem de lá quando o trecho for alterado.

Todo arquivo com `"use server"` se chama `actions.ts` ou termina em `-actions.ts` ou `-action.ts`. Os testes de autorização encontram as actions pelo nome do arquivo.

## Limites

| Medida | `.ts` | `.tsx` |
| --- | --- | --- |
| Linhas por função | 100 | 200 |
| Complexidade por função (quantidade de caminhos) | 20 | 30 |
| Linhas por arquivo | 500 | 500 |

- Código novo respeita os limites.
- Código antigo acima do limite não pode crescer. O medidor tolera 5 linhas por função e 10 por arquivo, para um import ou comentário a mais. Complexidade não tem folga.
- Passar do limite pede uma divisão por responsabilidade. Não corte uma função em `parte1` e `parte2` só para baixar o número.

## Como dividir uma função grande

Separe **decidir** de **executar**:

1. **Carregar:** reúne os dados do banco e dos serviços.
2. **Decidir:** função pura, sem banco, rede ou relógio próprio. Recebe os dados e `now` e devolve o que fazer.
3. **Executar:** grava, envia e registra conforme a decisão.

A decisão devolve uma união com nome, em vez de `true`/`false` ou `null` com vários sentidos. Exemplo do próprio projeto, em [`clinicorp-reconcile.ts`](../../../src/modules/scheduling/clinicorp-reconcile.ts):

```ts
export type ReconcileDecision =
  | { kind: "same" }
  | { kind: "moved"; startsAt: Date; endsAt: Date }
  | { kind: "canceled" }
  | { kind: "missing" }
  | { kind: "unverified" };
```

Outras referências:

- **Action fina:** [`crm/etapas/actions.ts`](../../../src/app/(dashboard)/crm/etapas/actions.ts) autoriza, valida, chama `editCrmStages` e traduz cada resultado.
- **Envio que não pode repetir:** [`reminder-dispatch.ts`](../../../src/modules/scheduling/reminder-dispatch.ts) reserva o envio com `claimReminder` antes de mandar e fecha com `finishReminder`.

## Dependência entre módulos

A ordem das camadas e os 6 ciclos que restam estão no [ADR-007](../../decisions/ADR-007-direcao-das-dependencias.md).

- Não crie um par de módulos em que cada um importa do outro. `import type` e `import()` também contam.
- Se A precisa de algo de B e B já usa A, escolha nesta ordem:
  1. Passe o dado por parâmetro.
  2. Mova a função para o módulo que é dono do assunto.
  3. Se for um tipo ou cálculo sem dono claro, coloque-o no módulo mais básico dos dois.
  4. Se a função só coordena vários módulos, suba a coordenação para quem chama os dois.
- Mover para `src/lib` só vale para código sem regra de negócio.
- Cada módulo tem um `README.md` com o que faz, os arquivos, os contratos expostos e o que não faz.

## O que uma refatoração preserva

Refatorar é mudar a estrutura sem mudar o resultado. Estes pontos quebram com facilidade ao mover código e precisam continuar iguais:

- **Ordem das checagens.** Em webhook, bloqueio e duplicidade vêm antes de criar conversa ou baixar mídia.
- **Releitura antes do envio.** Lembretes conferem de novo a consulta, a configuração e a pausa depois de reservar o envio.
- **Resultado `unknown`.** Um envio sem confirmação não volta sozinho para a fila.
- **Falha segura.** Alguns erros são ignorados de propósito, e outros impedem o envio. Mantenha cada `catch` com o mesmo efeito.
- **Escopo.** `tenantId`, unidade e `systemScope` acompanham a consulta movida.
- **Comentários que explicam o motivo.** Eles registram incidentes e decisões. Mova-os junto com o código.

Correção de bug encontrada no caminho vai em outro commit, com teste próprio.

## Como conferir

```bash
npx tsc --noEmit
npm run lint
npm test
node .claude/skills/manutencao/scripts/medir.mjs --base origin/main
```

Use o Node 22, a versão do `Dockerfile`. No Node 18 os testes nem iniciam. Os testes `*.integration.test.ts` são pulados sem banco; o job `integracao` do CI os executa.

O medidor conta como consulta em `src/app` as chamadas feitas por `prisma`, `tx` ou `db`. Ele não avalia se a divisão ficou boa; isso é papel da revisão.

## Histórico

- 2026-12-22: criação do guia, da skill e do medidor. Motivo: a avaliação do código encontrou 147 funções acima do limite e 29 pares de módulos em ciclo.
