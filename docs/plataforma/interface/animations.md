# Animações — quem faz o quê

> Regra de ouro: rolagem é **nativa** em todo o app. Animações de UI usam **Motion** (`motion/react`); reveals de scroll de `/afiliados` usam **IntersectionObserver + CSS** (GSAP e Lenis foram removidos — o smooth scroll do Lenis travava a rolagem quando a altura da página mudava, ex. accordion do FAQ).

## Bibliotecas instaladas

| Lib | Onde | Uso |
|---|---|---|
| **Motion** (`motion/react`) | Todo o app | HeroChat, FadeIn de páginas, tambor e vídeos da página inicial, useReducedMotion |
| IntersectionObserver + CSS (`[data-animate] .reveal`) | `/afiliados` apenas | Reveals de scroll |
| WebGL2 sem biblioteca | Página inicial | Objeto 3D da marca |
| CSS puro (keyframes em `globals.css`) | Todo o app | Assinatura `TypingToCheck` (pontos + check desenhado) |

## Onde cada coisa vive

- `src/components/ui/TypingToCheck.tsx` — **assinatura da marca** ("digitando → check"). Estados: `typing` (3 pontos) e `done` (check coral/success/branco). É o indicador padrão de carregando/sucesso do produto — não criar spinners paralelos. Keyframes: `globals.css` (`.ttc-*`).
  - Usado em: loading dos botões de login/cadastro, bolha "digitando" do Sandbox (`conversas/Sandbox.tsx`), e (versão estática) painel do auth layout.
- `src/app/(marketing)/_components/HeroChat.tsx` — demonstração do painel lateral de login e cadastro: **conversa sequencial auto-atendida** (máquina de estados + Motion/AnimatePresence, sem cenas absolutas sobrepostas — o antigo `HeroShowcase` GSAP foi removido por bugs de sobreposição). Loop com pausa; reduced-motion → conversa completa estática.
- `src/app/(marketing)/_components/LandingMotion.tsx` — wrapper de `/afiliados`: IntersectionObserver adiciona `.is-revealed` aos elementos `.reveal` (CSS em `globals.css`, seção `[data-animate]`). Sem JS ou com reduced-motion, tudo fica visível e nada é inicializado.
- `src/components/ui/FadeIn.tsx` — entrada de página/bloco (Motion). Usado em `/planos` e no form do auth.
- `src/app/(marketing)/_home/` — página inicial: objeto 3D (`sinal/`), jornada com tambor girado pela rolagem (`jornada/`), quadro do CRM que se monta ao chegar à tela (`crm/`) e vídeos do painel (`funciona/`). [Como cada peça funciona](../site-publico/telas.md)
- `src/app/(marketing)/_components/ScrollProgress.tsx` — barra de progresso de leitura no topo das outras páginas públicas (Motion `useScroll` + spring; só observa o scroll nativo).
- `Navbar.tsx` — destaque da seção em leitura (`useSecaoAtiva`) e cor conforme a seção de trás (`useTom`).
- Âncoras do menu: `html { scroll-behavior: smooth; scroll-padding-top: 76px }` em `globals.css` — suave e sem cortar o topo da seção sob o header fixo.

## Regras

1. Toda animação respeita `prefers-reduced-motion` (guard global em `globals.css` + checagens por componente).
2. Duração de UI: 150–300ms, `ease-out`. Nada bloqueia a ação do usuário.
3. Para animar algo novo em `/afiliados`: adicione a classe `.reveal` (o IntersectionObserver pega sozinho). Na página inicial, siga o [guia dela](../site-publico/telas.md): o movimento conta a história e o texto nunca depende dele.
4. Para animar algo novo em qualquer lugar: `motion/react` ou CSS. Não reintroduzir smooth-scroll de biblioteca (Lenis & cia.) — já causou travamento de rolagem.
