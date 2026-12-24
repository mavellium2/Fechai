# Paleta por papéis

Cada cor do painel tem um papel, como "superfície do cartão" ou "texto secundário". A tela usa o nome do papel e o tema decide o valor. Os valores ficam em [`src/app/paleta.css`](../../../src/app/paleta.css) e não se repetem aqui.

**Situação em 24/12/2026:** piloto na tela Início, com o menu, o carregamento e o erro dela. As outras telas continuam com as cores antigas no escuro até serem migradas.

## Papéis

| Papel | Classe | Uso |
| --- | --- | --- |
| `surface` | `bg-surface` | Cartão e bloco de conteúdo |
| `raised` | `bg-raised` | Controle, aba inativa e hover sobre a superfície |
| `overlay` | `bg-overlay` | O que flutua: diálogo, dica e menu |
| `line` | `border-line` | Contorno de cartão e divisória |
| `line-strong` | `border-line-strong` | Contorno de botão, campo e peça que flutua |
| `fg` | `text-fg` | Título, número e nome |
| `fg-soft` | `text-fg-soft` | Texto corrido, rótulo de botão e item inativo do menu |
| `muted` | `text-muted` | Descrição e texto de apoio |
| `subtle` | `text-subtle` | Horário, legenda e metadado pequeno |
| `iris`, `success`, `warn`, `danger` | `text-*` | Texto, ícone, ponto e contorno com significado |
| `iris-ink` | `text-iris-ink` | O iris como texto em componente compartilhado. No escuro antigo vira branco, porque lá o iris não dá leitura |
| `iris-solid`, `danger-solid` | `bg-*` | Fundo cheio com texto branco |

No escuro, quanto mais perto da pessoa, mais clara a superfície: fundo, área da página, cartão, peça que flutua, controle. Os neutros têm o matiz violeta da marca, e a área da página tem o mesmo brilho do tema claro, com iris no topo e laranja no canto. Um `bg-surface` dentro de outro aparece como `raised`, sem contorno.

## Menu

No escuro novo, só o item da página aberta tem cor: fundo, ícone e barra em iris. Os outros ícones são neutros, e o laranja não aparece no menu. A mesma regra vale para o menu recolhido, a gaveta do celular, o menu da conta e o interruptor do tema.

Os tokens ficam em `tenant-shell.css`, com o valor antigo como padrão, e `paleta.css` troca os do escuro novo:

| Token | Uso |
| --- | --- |
| `--tenant-rail` | Fundo do menu e da gaveta |
| `--tenant-nav-text`, `--tenant-nav-icon` | Texto e ícone dos itens e dos controles do menu |
| `--tenant-nav-active`, `--tenant-nav-accent` | Fundo, ícone e barra do item ativo |
| `--tenant-switch-icon` | Ícone dentro do interruptor do tema |

## Regras

- Use o papel, sem hex e sem opacidade de branco (`text-white/60`, `bg-white/5`).
- Não use `bg-iris` nem `bg-danger` com texto branco. No escuro novo esses tons são claros, próprios para texto. O fundo cheio é `iris-solid` ou `danger-solid`.
- Sobre `success` e `warn` cheios, o texto e o ícone são `ink`.
- Fora do menu, o laranja `signal` não mudou e segue a regra da [cor de ação](cores-acao.md).
- Todo papel de texto tem contraste mínimo de 4,5:1 sobre todas as superfícies, sobre os brilhos da área e sobre o item ativo do menu. [`tests/paleta-escura.test.ts`](../../../tests/paleta-escura.test.ts) verifica os valores do CSS.
- Um componente que aceita `className` com cor mantém a variante `panel:` no que pode ser substituído. `Button` e `Card` fazem isso. Sem a variante, um `className="text-danger"` passa a valer também no escuro e perde a cor no hover.

## Migrar uma tela

1. Inclua a rota em `NEW_PALETTE`, em [`TenantShell.tsx`](../../../src/components/shell/TenantShell.tsx). A moldura marca a tela com `data-paleta="nova"`, e o menu, o carregamento e o erro já abrem com a paleta nova. As rotas abaixo dela entram junto.
2. Troque as cores soltas pelos papéis:

   | Antes | Depois |
   | --- | --- |
   | `text-ink panel:text-white`, `text-white` | `text-fg` |
   | `text-white/85` a `text-white/70` | `text-fg-soft`, ou `text-muted` em descrição |
   | `text-neutral panel:text-white/65` a `/55` | `text-muted` |
   | `text-white/50` a `text-white/35` | `text-subtle` |
   | `bg-white panel:bg-white/5` | `bg-surface` |
   | `bg-ink/5 panel:bg-white/10`, `hover:bg-white/5` | `bg-raised`, `hover:bg-raised` |
   | `bg-white panel:bg-ink` em diálogo e dica | `bg-overlay` |
   | `border-ink/10 panel:border-white/10` | `border-line` |
   | `border-ink/15 panel:border-white/20` | `border-line-strong` |
   | `bg-iris text-white`, `bg-danger text-white` | `bg-iris-solid text-white`, `bg-danger-solid text-white` |
   | `text-iris panel:text-white` | `text-iris`, ou `text-iris-ink` em componente compartilhado |

3. Procure regras de CSS que reconhecem a classe pelo nome (`[class~="…"]`) em `tenant-shell.css` e `agents-workspace.css`. Inclua o nome novo quando a regra ainda for necessária.
4. Confira a tela nos dois temas, com diálogos, carregamento, erro, estado vazio, foco e celular. O claro não deve mudar além dos cinzas do texto secundário, que passam a ser um só.

Quando a última tela migrar, passe os valores novos para `[data-surface="dark"]` e apague:

- o bloco do escuro antigo, `NEW_PALETTE` e o atributo `data-paleta`;
- o papel `iris-ink`, trocando a classe por `text-iris`, e os vermelhos `--color-red-300` e `--color-red-400`;
- as regras de `tenant-shell.css` que adaptam `text-white` e `bg-white` ao tema claro, e as classes com `--tenant-muted` em `PanelError`.
