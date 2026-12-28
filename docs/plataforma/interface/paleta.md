# Paleta por papéis

Cada cor do painel tem um papel, como "superfície do cartão" ou "texto secundário". A tela usa o nome do papel e o tema decide o valor. Os valores ficam em [`src/app/paleta.css`](../../../src/app/paleta.css) e não se repetem aqui.

**Situação em 24/12/2026:** todas as telas da clínica e do admin usam os papéis. O escuro antigo saiu do código.

## Papéis

| Papel | Classe | Uso |
| --- | --- | --- |
| `surface` | `bg-surface` | Cartão e bloco de conteúdo |
| `soft` | `bg-soft` | Bloco suave: linha de lista, campo e trecho dentro de um cartão |
| `raised` | `bg-raised` | Controle, aba inativa e hover sobre a superfície |
| `overlay` | `bg-overlay` | O que flutua: diálogo, dica e menu |
| `line` | `border-line` | Contorno de cartão e divisória |
| `line-strong` | `border-line-strong` | Contorno de botão, campo e peça que flutua |
| `fg` | `text-fg` | Título, número e nome |
| `fg-soft` | `text-fg-soft` | Texto corrido, rótulo de botão e item inativo do menu |
| `muted` | `text-muted` | Descrição e texto de apoio |
| `subtle` | `text-subtle` | Horário, legenda e metadado pequeno |
| `iris`, `success`, `warn`, `danger` | `text-*` | Texto, ícone, ponto e contorno com significado |
| `iris-solid`, `danger-solid` | `bg-*` | Fundo cheio com texto branco |

No escuro, quanto mais perto da pessoa, mais clara a superfície: fundo, área da página, cartão, peça que flutua, controle. Os neutros têm o matiz violeta da marca, e a área da página tem o mesmo brilho do tema claro, com iris no topo e laranja no canto. Um `bg-surface` ou `bg-soft` dentro de cartão ou de peça que flutua aparece como `raised`, sem contorno.

## Menu

No escuro, só o item da página aberta tem cor: fundo, ícone e barra em iris. Os outros ícones são neutros, e o laranja não aparece no menu. A mesma regra vale para o menu recolhido, a gaveta do celular, o menu da conta e o interruptor do tema.

Os tokens ficam em `tenant-shell.css`, um valor para cada tema:

| Token | Uso |
| --- | --- |
| `--tenant-rail` | Fundo do menu e da gaveta |
| `--tenant-nav-text`, `--tenant-nav-icon` | Texto e ícone dos itens e dos controles do menu |
| `--tenant-nav-active`, `--tenant-nav-accent` | Fundo, ícone e barra do item ativo |
| `--tenant-switch-icon` | Ícone dentro do interruptor do tema |

## Regras

- Use o papel, sem hex e sem opacidade de branco (`text-white/60`, `bg-white/5`).
- Não use `bg-iris` nem `bg-danger` com texto branco. No escuro esses tons são claros, próprios para texto. O fundo cheio é `iris-solid` ou `danger-solid`.
- Sobre `success` e `warn` cheios, o texto e o ícone são `ink`.
- Fora do menu, o laranja `signal` não mudou e segue a regra da [cor de ação](cores-acao.md).
- Todo papel de texto tem contraste mínimo de 4,5:1 sobre todas as superfícies, sobre os brilhos da área e sobre o item ativo do menu. [`tests/paleta-escura.test.ts`](../../../tests/paleta-escura.test.ts) verifica os valores do CSS.
- Um componente que aceita `className` com cor mantém a variante `panel:` no que pode ser substituído. `Button` e `Card` fazem isso. Sem a variante, um `className="text-danger"` passa a valer também no escuro e perde a cor no hover.

## Exceções

- A folha do relatório mensal (`MonthlyReportDocument`) é branca nos dois temas, porque também é impressa.
- O mapa do agente no admin desenha em canvas e repete os valores do escuro em `neural-map/`. Se um neutro mudar em `paleta.css`, atualize lá.

## Ao criar ou alterar uma tela

O teste da paleta falha quando uma tela do painel volta a usar branco com opacidade, `text-neutral` ou `bg-iris` com texto branco. Confira a tela nos dois temas, com diálogos, carregamento, erro, estado vazio, foco e celular.
