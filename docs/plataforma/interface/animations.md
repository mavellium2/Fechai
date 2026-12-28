# Animações — quem faz o quê

> Regra de ouro: rolagem é **nativa** em todo o app. Animações de UI usam **Motion** (`motion/react`) (GSAP e Lenis foram removidos — o smooth scroll do Lenis travava a rolagem quando a altura da página mudava, ex. accordion do FAQ).

## Bibliotecas instaladas

| Lib | Onde | Uso |
|---|---|---|
| **Motion** (`motion/react`) | Todo o app | FadeIn de páginas, balões de conversa, tambor da página inicial, moldura dos vídeos, useReducedMotion |
| CSS ligado à rolagem (`.chega-rolando` em `globals.css`) | Site público | Balões de `/afiliados` que chegam conforme a página rola |
| WebGL2 sem biblioteca | Página inicial, `/afiliados` e telas de acesso | Objeto 3D da marca, blocos do programa de afiliados e cenas do painel de acesso |
| CSS puro (keyframes em `globals.css`) | Todo o app | Assinatura `TypingToCheck` (pontos + check desenhado) |

## Onde cada coisa vive

- `src/components/ui/TypingToCheck.tsx` — **assinatura da marca** ("digitando → check"). Estados: `typing` (3 pontos) e `done` (check coral/success/branco). É o indicador padrão de carregando/sucesso do produto — não criar spinners paralelos. Keyframes: `globals.css` (`.ttc-*`).
  - Usado em: loading dos botões de login/cadastro, bolha "digitando" do Sandbox (`conversas/Sandbox.tsx`) e passo a passo do onboarding.
- `src/app/(auth)/_components/palco/` — painel ao lado do login e do cadastro: cinco cenas do produto com os mesmos blocos 3D. Elas têm pausa, reagem ao formulário e esperam quem está digitando. [Como funciona](../autenticacao/telas.md#painel-ao-lado-do-formulário)
- `src/components/ui/FadeIn.tsx` — entrada de página/bloco (Motion). Usado em `/planos` e no form do auth.
- `src/app/(marketing)/_home/` — página inicial: objeto 3D (`sinal/`), jornada com tambor girado pela rolagem (`jornada/`), quadro do CRM que se monta ao chegar à tela (`crm/`) e vídeos do painel (`funciona/`). [Como cada peça funciona](../site-publico/telas.md)
- `src/app/(marketing)/afiliados/` — escada de doze meses, simulador e bloco final (`_blocos/`). [Como cada peça funciona](../afiliados/telas.md)
- `src/app/(marketing)/_components/webgl/`, `blocos/` e `filmes/` — laço de desenho, motor dos blocos 3D e passos filmados. [Onde cada peça aparece](../site-publico/telas.md#peças-comuns)
- `src/app/(marketing)/_components/ScrollProgress.tsx` — barra de progresso de leitura no topo de `/termos` e `/privacidade` (Motion `useScroll` + spring; só observa o scroll nativo).
- `Navbar.tsx` — destaque da seção em leitura (`useSecaoAtiva`) e cor conforme a seção de trás (`useTom`).
- Âncoras do menu: `html { scroll-behavior: smooth; scroll-padding-top: 76px }` em `globals.css` — suave e sem cortar o topo da seção sob o header fixo.

## Regras

1. Toda animação respeita `prefers-reduced-motion` (guard global em `globals.css` + checagens por componente).
2. Duração de UI: 150–300ms, `ease-out`. Nada bloqueia a ação do usuário.
3. No site público, siga o guia da [página inicial](../site-publico/telas.md) ou da [de afiliados](../afiliados/telas.md): o movimento conta a história e o texto nunca depende dele. Para um elemento chegar com a rolagem, use a classe `.chega-rolando`: sem JavaScript ou com menos movimento, ele já está no lugar.
4. Para animar algo novo em qualquer lugar: `motion/react` ou CSS. Não reintroduzir smooth-scroll de biblioteca (Lenis & cia.) — já causou travamento de rolagem.
