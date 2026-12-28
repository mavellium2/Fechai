# Página inicial

Rota `/`, pública e estática. Conta uma história só: uma mensagem chega às 21h47, é respondida, vira compromisso, lembrete, atendimento da equipe, retomada e, no fim do mês, resultado. A página começa de noite, amanhece no meio e volta à noite no convite final.

## Seções

| Ordem | Âncora | Arquivo | O que mostra |
| --- | --- | --- | --- |
| 1 | | [Hero](../../../src/app/(marketing)/_home/hero/Hero.tsx) | Promessa, convite e a conversa de exemplo com o objeto 3D |
| 2 | `#acoes` | [Jornada](../../../src/app/(marketing)/_home/jornada/Jornada.tsx) | Um contato em seis momentos, com seletor de tipo de negócio |
| 3 | `#crm` | [Crm](../../../src/app/(marketing)/_home/crm/Crm.tsx) | O quadro de vendas e a ficha de cada pessoa, da primeira mensagem ao retorno |
| 4 | `#como-funciona` | [Funciona](../../../src/app/(marketing)/_home/funciona/Funciona.tsx) | Quatro passos com vídeos curtos do painel |
| 5 | `#recursos` | [Recursos](../../../src/app/(marketing)/_home/Recursos.tsx) | Definição do produto e lista completa de recursos |
| 6 | `#planos` | [Planos](../../../src/app/(marketing)/_home/Planos.tsx) | Preços e limites lidos de `PLANS`, e o convite para afiliados |
| 7 | `#faq` | [Faq](../../../src/app/(marketing)/_components/Faq.tsx) | Perguntas em `<details>`, com a resposta no HTML mesmo fechada |
| 8 | | [Final](../../../src/app/(marketing)/_home/Final.tsx) | Convite final. Diz "Amanhã" depois das 21h47 de quem lê |

Os textos ficam em [content.ts](../../../src/app/(marketing)/_components/content.ts), que também alimenta o JSON-LD e o `/llms.txt`. As conversas de exemplo ficam em [segmentos.ts](../../../src/app/(marketing)/_home/jornada/segmentos.ts), com nomes e números fictícios.

## Cores e menu

- Cada seção informa o próprio tom em `data-tom` (`noite` ou `dia`). O menu lê o tom da seção que está atrás dele e troca de cor. Página sem `data-tom` é escura.
- A jornada muda o próprio tom no momento `AMANHECE` de [momentos.ts](../../../src/app/(marketing)/_home/jornada/momentos.ts). As cores dela são variáveis em [jornada.css](../../../src/app/(marketing)/_home/jornada/jornada.css).
- Existe um CTA laranja preenchido por seção, no máximo. [Cor de ação](../interface/cores-acao.md)

## Objeto 3D

As três bolas do "digitando" e o check são a mesma forma, desenhada em WebGL2 sem biblioteca, em [sinal/](../../../src/app/(marketing)/_home/sinal).

| Arquivo | Papel |
| --- | --- |
| `shader.ts` | Forma, luz e cores |
| `pose.ts` | Onde fica cada bola entre "digitando" e "check" |
| `motor.ts` | O que muda a cada quadro. Para quando o check está pronto |
| `Sinal3D.tsx` | Imagem parada do servidor com o canvas por cima |

A imagem parada continua valendo sem JavaScript, sem WebGL2 e com menos movimento. Mudou a forma ou a luz? Rode `npx tsx scripts/landing-imagens.ts sinal` para refazer `sinal-pontos.webp`, `sinal-check.webp` e `sinal-check.png` com o mesmo shader. O PNG é usado na [imagem de compartilhamento](../../../src/app/opengraph-image.tsx).

## Jornada

- São seis momentos, um por face do tambor. Ao acrescentar ou tirar um momento, ajuste `MOMENTOS`, `FACES` e `GRAUS_POR_FACE` juntos.
- A rolagem é a nativa. `usePosicao` só observa em que ponto da lista a pessoa está.
- No computador o palco fica ao lado do texto. No celular ele fica preso embaixo do menu, e o texto da vez, embaixo dele. Com o celular deitado nada fica preso.
- O tambor é ilustração, com `aria-hidden`. O texto conta a história inteira sozinho.

## CRM e relacionamento

A jornada termina na linha "No quadro de vendas", e a seção seguinte abre esse quadro. As pessoas, datas e histórias ficam em [pessoas.ts](../../../src/app/(marketing)/_home/crm/pessoas.ts) e são fictícias. Cada história só usa o que o produto faz: recuperação de faltas, pesquisa de satisfação, aniversário, indicação, anotação da equipe e próximo contato com dia, canal e responsável.

- **Abertura:** seis mensagens soltas viram cartões, e a Duda anda até "Fechado" enquanto a ficha dela é escrita. Acontece uma vez, quando o quadro chega à tela, e termina em menos de cinco segundos. Acrescentou acontecimentos à história dela? O teste avisa se passar desse tempo.
- **Uso:** clicar em alguém abre a ficha. As seis fichas dividem o mesmo lugar, então a altura do quadro não muda. Clicar durante a abertura a encerra.
- **Um cartão, três arrumações:** colunas com a ficha ao lado no computador, linhas com a ficha ao lado no tablet e linhas com a ficha embaixo no celular. O elemento é o mesmo, e por isso o foco do teclado acompanha o cartão que anda.
- **Só a equipe fecha:** no CRM, a conversa e a agenda mudam a etapa sozinhas até "Compareceu". Não escreva que "Fechado" é automático. [Movimento automático](../../painel/crm/domain.md#movimento-automático)

## Vídeos

Um clipe por passo, na ordem de `FILMES`, em `public/landing/`:

| Versão | Tamanho | Arquivos |
| --- | --- | --- |
| Tela larga | 1440×900 | `<nome>.mp4` e `<nome>.webp` |
| Celular | 720×900 | `<nome>-m.mp4` e `<nome>-m.webp` |

São MP4 (H.264) sem áudio, de 5 a 10 segundos e até cerca de 550 KB. O vídeo só é baixado quando chega a vez dele e só na versão da tela da pessoa. As gravações usam uma clínica fictícia em base local. Ao trocar uma, grave de novo com dados inventados, nunca de um cliente. O WebP é um quadro do próprio clipe, o que melhor resume o passo.

## Peças comuns

A página inicial, a [de afiliados](../afiliados/telas.md) e o [painel das telas de acesso](../autenticacao/telas.md#painel-ao-lado-do-formulário) dividem estas peças, em [_components/](../../../src/app/(marketing)/_components). Mudou uma delas, confira onde ela aparece.

| Peça | Onde aparece | Papel |
| --- | --- | --- |
| `Secao.tsx` | Início e afiliados | Largura, respiro e linha de separação das seções claras |
| `Faq.tsx` | Início e afiliados | Perguntas em `<details>`. Recebe a lista de cada página |
| `filmes/` | Início e afiliados | Passos com um vídeo cada, que tocam em sequência e param no fim |
| `Bolha.tsx` | Início e acesso | Balão de conversa. O do agente espera a pergunta ser lida. `quem` diz quem escreveu, quando não é óbvio |
| `blocos/` | Afiliados e acesso | Motor dos blocos 3D: enquadramento, desenho, luz, sombra e reflexo |
| `webgl/` | Os três | Compila sem travar a página, desenha só o que está na tela e reduz a resolução se o aparelho não acompanhar |
| `observaTela.ts` | Os três | Avisa quando algo entra na tela. Use no lugar de `IntersectionObserver`: ele lê o último aviso, e não o primeiro, quando chegam vários juntos |

### Motor dos blocos

| Arquivo de [blocos/](../../../src/app/(marketing)/_components/blocos) | Papel |
| --- | --- |
| `blocos.ts` | O que uma cena entrega a cada quadro: lugar, tamanho, cor e impresso de cada bloco, brilho do chão e o que a câmera enquadra |
| `camera.ts` | Enquadra: recebe o que precisa caber e onde, e calcula a câmera |
| `cena.ts`, `shader.ts`, `recursos.ts` e `malha.ts` | Desenho, luz, sombra e reflexo. "noite" reflete no chão, e "dia" só faz sombra |
| `useBlocos.ts` | Liga a cena ao canvas quando ela chega perto da tela. Recebe os impressos, em uma lista que não pode mudar |

- **Impressos:** textos e desenhos em branco na frente dos blocos, como os dias da agenda no acesso. Cada um é uma função que desenha em um canvas 2D, e o bloco diz qual usa em `rotulo`.
- **Blocos no ar:** a sombra suave supõe que cada pilha vai até o chão. Quando há blocos soltos, `flutua` diz quanto, de 0 a 1. Sem isso aparecem manchas embaixo deles.

## Menos movimento e sem JavaScript

- Com `prefers-reduced-motion`, o check aparece pronto, as faces trocam sem girar, o quadro do CRM já vem montado e os vídeos esperam o clique.
- Use [`useCalmo`](../../../src/app/(marketing)/_components/useCalmo.ts) em vez de `useReducedMotion` quando a preferência mudar o HTML. O segundo responde já na primeira renderização e quebra a hidratação. Para outro pedido de CSS, como a largura da tela, use `useMidia`.
- Sem JavaScript, os textos, planos e perguntas continuam na página.

## O que conferir ao mudar

- `npx vitest run tests/landing-home.test.ts` cobre preços no FAQ, arquivos dos vídeos, ordem da jornada, o quadro do CRM e a pose do check.
- Larguras de 360, 390, 768, 1024, 1440 e 1920 px, sem rolagem lateral.
- `/afiliados`, `/privacidade` e `/termos`, que usam o mesmo menu e rodapé.
- `/login` e `/cadastro`, se a mudança for em `Bolha.tsx`, `blocos/`, `webgl/`, nas etapas de `_home/crm/pessoas.ts` ou nas conversas de `segmentos.ts`.
