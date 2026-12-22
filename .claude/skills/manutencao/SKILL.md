---
name: manutencao
description: Padrão de estrutura e refatoração do código do Fechai. Use antes de criar ou alterar código em src/ ou workers/ (funcionalidade, correção ou refatoração), ao dividir função ou arquivo grande, ao mover código entre módulos, ao criar Server Action e ao executar uma etapa do plano de manutenção.
---

# Manutenção do código

O código tocado não pode sair pior do que entrou. As regras completas estão em [Padrões de código](../../../docs/plataforma/padroes-de-codigo/_index.md): camadas, limites, dependências e o que uma refatoração preserva. Leia esse guia antes da primeira edição da sessão.

Para refatorar neste repositório, esta skill vale no lugar de `ai-codebase-optimization`. Telas seguem também `design-ui`, e a documentação segue `docs`.

## Em qualquer alteração

1. Leia o guia da área indicado em `AGENTS.md` e procure uma função existente antes de criar outra.
2. Decida a camada antes de escrever: regra e consulta em `src/modules/`, autorização e validação na action, montagem na tela.
3. Se for mexer em uma função acima do limite, coloque o comportamento novo em uma função própria e só chame dali. Não aproveite uma tarefa pequena para reescrever a função inteira.
4. Cubra a regra nova com teste.
5. Rode a conferência do fim desta página.

## Ao refatorar

1. **Escolha um alvo.** Uma função ou um ciclo por vez. Se vier do [plano](../../../docs/plans/2026-12-22-manutencao-do-codigo.md), leia a etapa e confira se o código ainda está como ela descreve.
2. **Ache a proteção.** Liste os testes que executam o fluxo (`grep -rl nomeDaFuncao tests`) e rode-os antes de mexer. Desconte os que trocam a função por um mock (`vi.mock`): eles não protegem o fluxo.
3. **Complete a proteção.** Para cada saída antecipada, envio ou gravação sem teste, escreva um que passe no código atual. Esse commit vem antes da mudança.
4. **Mova sem melhorar.** Extraia um trecho por vez, com a mesma ordem, os mesmos `catch` e os mesmos comentários. Rode os testes do fluxo a cada extração.
5. **Limpe depois.** Renomeie e simplifique em outro passo, com os testes passando.
6. **Leia o diff como revisor.** Compare a ordem das checagens e dos efeitos, antes e depois. Os testes não veem tudo.

Pare e avise o usuário quando:

- o código atual parecer ter um bug. Registre e não corrija dentro da refatoração;
- um teste existente precisar mudar o que espera. Isso indica mudança de comportamento;
- a etapa exigir mudança de schema, exclusão de dados ou alteração em produção.

## Armadilhas deste repositório

- **Testes que leem o código-fonte.** `tests/autorizacao.test.ts` e outros procuram texto em caminhos fixos. Ao mover um arquivo, busque o caminho em `tests/` e leve a checagem junto. Não apague a checagem.
- **Nome dos arquivos de actions.** Em 22/12/2026, a checagem de sessão desse teste só lia arquivos chamados exatamente `actions.ts`. Confirme que a etapa 0.2 do plano foi feita antes de dividir um deles.
- **`"use server"` só exporta funções assíncronas.** Schemas, constantes e funções auxiliares síncronas ficam em outro arquivo. Tudo que é exportado dali vira ponto de entrada público e precisa da própria autorização.
- **Mocks por caminho.** `vi.mock("@/modules/...")` deixa de valer quando a função muda de arquivo, e o teste pode passar sem testar nada. Atualize o caminho e confirme que o mock foi chamado.
- **Import do Prisma no navegador.** Função pura usada por componente `"use client"` fica em arquivo sem import de banco.
- **Escopo por conta.** Consulta movida para fora de `systemScope` passa a precisar de `tenantId`. Não aumente o `systemScope` para resolver.

## Medidor

```bash
node .claude/skills/manutencao/scripts/medir.mjs                      # retrato atual
node .claude/skills/manutencao/scripts/medir.mjs --base origin/main   # o que piorou; sai com 1 se houver
node .claude/skills/manutencao/scripts/medir.mjs --ciclos             # imports que fecham cada ciclo
```

Compare com `origin/main`, e não com `main`: quando o commit é feito direto na `main`, a comparação com ela mesma sempre dá zero. Depois do push, passe o commit anterior ao trabalho.

Se o medidor apontar algo que você não alterou, veja se veio de commit anterior da branch e diga isso no relato. Não aumente os limites para passar.

## Antes de encerrar

```bash
npx tsc --noEmit
npm run lint
npm test
node .claude/skills/manutencao/scripts/medir.mjs --base origin/main
```

- Use o Node 22. Se `npm test` falhar ao iniciar, confira `node -v` primeiro.
- Atualize o `README.md` do módulo se arquivos ou contratos mudaram, e a tabela de andamento se a tarefa veio do plano.
- No relato, diga o que mudou, os números antes e depois, os testes executados e os pulados. Os de integração são pulados sem banco.
