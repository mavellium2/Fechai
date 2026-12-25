# Interface e navegação

Reúne a navegação, aparência e feedback de salvamento que as telas do cliente e do admin compartilham.

| Aspecto | Onde |
| --- | --- |
| Casca do painel | [PanelShell](../../../src/components/shell/PanelShell.tsx) |
| Navegação | [ShellNav](../../../src/components/shell/ShellNav.tsx) |
| Convenções de interface | [CONVENTIONS.md](../../../CONVENTIONS.md) |
| Cor de ação (laranja) | [Regra, tokens e exemplos](cores-acao.md) |
| Paleta por papéis | [Papéis, regras e exceções](paleta.md) |
| Estado de rascunho | [Proteção de alterações não salvas](../../../src/components/ui/UNSAVED_CHANGES.md) |

## Regras que afetam várias telas

- Os layouts escolhem os itens de menu pelo papel e as liberações da conta. Os guards no servidor autorizam o acesso direto.
- A barra lateral no desktop e a gaveta no celular usam a navegação do painel. Tema e preferências têm contexto próprio no admin e no tenant.
- O `ToastProvider` de `PanelShell` exibe feedback de salvamento. Use `useActionToast` com `useActionState` e `useSaveFeedback` com `requestSave` nos envios por fetch.
- Em `<dialog>` modal, mantenha `FormFeedback` inline. O diálogo torna o toast externo inalcançável. [Contrato dos toasts](../../../src/components/ui/toast/TOASTS.md)
- Use [`SelectMenu`](../../../src/components/ui/select-menu.tsx) no painel escuro e no cadastro para aplicar os tokens da marca. Se a seleção vazia for válida, inclua uma opção vazia, pois um valor fora da lista exibe a primeira opção. Valide campos obrigatórios no servidor. O componente não oferece `onFocus` ou `onMouseDown` para busca sob demanda.
- Use [`Disclosure`](../../../src/components/ui/disclosure.tsx) para blocos que abrem e fecham. Ele troca o triângulo do navegador por uma seta em SVG e mantém o `<details>` nativo.
- O laranja (`signal`/`signal-ink`) indica ações, com até um CTA preenchido por seção. No menu principal, a cor aparece nos ícones e na barra da página ativa. No escuro, [só o item ativo tem cor](paleta.md#menu). [Cor de ação](cores-acao.md)
- Respeite a preferência por movimento reduzido. [Animações e bibliotecas](animations.md)

## Lista e detalhe no admin

**Agentes**, **Acesso MCP** e **Perguntas** usam a mesma montagem. Uma tela nova que lista algo por empresa segue estas peças de `src/components/ui`:

| Parte | Componente |
| --- | --- |
| Título da lista | `PageHeader`, com sobrescrito `admin` e o nome igual ao do menu |
| Resumo | Uma frase com os totais em destaque |
| Busca e filtros | `SearchField` e `SelectMenu` na mesma linha, `FilterPills` embaixo |
| Itens | `ListSection` por empresa, com `listRow` e `listRowLink` nas linhas |
| Topo do detalhe | `DetailHeader`, com volta para a lista e uma ação à direita |
| Abas | `ViewTabs` na própria tela, `ViewTabLinks` quando cada aba é um endereço |

## Histórico

- 2026-12-24 — A paleta escura por papéis passou a valer em todas as telas da clínica e do admin, e o escuro antigo saiu do código. [Papéis, regras e exceções](paleta.md)
- 2026-12-24 — A tela Início virou piloto da paleta escura por papéis. As outras telas mantêm as cores antigas até serem migradas. [Papéis, regras e migração](paleta.md)
- 2026-12-24 — As telas de agentes e perguntas do admin passaram a compartilhar os componentes de lista e detalhe.

- 2026-12-08 — Eventos das telas clínicas foram desativados e o lint passou a verificar o uso de dados sensíveis em logs. [Contrato e validação](telemetria.md)
- 2026-12-07 — A telemetria do PostHog passou a aceitar somente eventos de produto cadastrados e propriedades de uma lista explícita. [Contrato e validação](telemetria.md)
- 2026-10-26 — Tema, menu e legibilidade foram revistos para os dois painéis. [Contexto técnico](../../../.claude/context/painel/_index.md)
