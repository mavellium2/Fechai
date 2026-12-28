# Afiliados — Telas

## Página pública `/afiliados`

Pública e estática. Uma imagem conta o programa inteiro: **um bloco é um cliente pagando**. O bloco laranja é a primeira indicação, e ele volta em todos os meses.

| Ordem | Âncora | Arquivo | O que mostra |
| --- | --- | --- | --- |
| 1 | | [Hero](../../../src/app/(marketing)/afiliados/_components/Hero.tsx) e [EscadaPalco](../../../src/app/(marketing)/afiliados/_components/EscadaPalco.tsx) | Promessa, convite e doze meses em blocos, com o valor de cada mês |
| 2 | `#ganhos` | [Ganhos](../../../src/app/(marketing)/afiliados/_components/Ganhos.tsx) | Simulador: plano, quantidade de clientes e os quatro níveis na mesma régua |
| 3 | `#como-funciona` | [PassosFilmados](../../../src/app/(marketing)/_components/filmes/PassosFilmados.tsx) | Três passos com vídeos curtos do painel `/afiliado` |
| 4 | `#quando-indicar` | [Deixas](../../../src/app/(marketing)/afiliados/_components/Deixas.tsx) | Frases de quem precisa do produto e a resposta com o link |
| 5 | `#faq` | [Faq](../../../src/app/(marketing)/_components/Faq.tsx) | Perguntas do programa. É o mesmo componente da página inicial |
| 6 | | [Final](../../../src/app/(marketing)/afiliados/_components/Final.tsx) | Um bloco só, o da primeira indicação, e o convite |

- **Textos:** ficam em [conteudo.ts](../../../src/app/(marketing)/afiliados/conteudo.ts), que também alimenta o JSON-LD e o `/llms.txt`. Percentuais, prazos e valor mínimo saem de [config.ts](../../../src/modules/affiliates/config.ts), e preços, de `PLANS`. Mudou a regra, mudou a página.
- **Cadastro:** os botões usam `CADASTRO_AFILIADO` (`/cadastro?tipo=afiliado`). O `/cadastro` comum cria a conta só como cliente. O menu também troca de links e de botão nesta rota. [Navbar](../../../src/app/(marketing)/_components/Navbar.tsx)
- **Peças comuns:** seção, perguntas, vídeos e laço de desenho são os da página inicial. [O que as duas páginas dividem](../site-publico/telas.md#peças-comuns)

### Blocos 3D

A escada, o simulador e o bloco do fim são a mesma cena, em WebGL2 sem biblioteca, em [_blocos/](../../../src/app/(marketing)/afiliados/_blocos).

| Arquivo | Papel |
| --- | --- |
| `escada.ts` | Em que lugar está cada bloco em cada segundo da simulação do topo |
| `carteira.ts` e `mostruario.ts` | Os lugares do simulador e o movimento de quem entra, sai ou sobe de nível |
| `camera.ts` | Enquadra: recebe o que precisa caber e onde, e calcula a câmera |
| `cena.ts`, `shader.ts`, `recursos.ts` e `malha.ts` | Desenho, luz, sombra e reflexo. "noite" reflete no chão, e "dia" só faz sombra |
| `useBlocos.ts` | Liga a cena ao canvas quando ela chega perto da tela |

- **Escada:** simula um cliente novo por mês no plano recomendado, sem cancelamentos. A legenda da página diz isso. A altura do bloco é a comissão, então ela dobra no quinto mês, quando o nível muda.
- **Simulador:** abre com os doze clientes em que a escada termina. Cada nível tem um tabuleiro, e o próximo nível começa quando ele enche. O volume dos blocos é o ganho do mês.
- **Bordas:** a câmera abre antes de a coluna chegar e, no simulador, só se aproxima depois que os blocos saem. O shader apaga o que cai de fora e o reflexo antes da borda do canvas. No computador, o valor do mês fica sempre à direita do texto.
- **Régua:** o ponteiro usa uma escala em que cada nível tem a mesma largura. O teclado e o leitor de tela usam um `range` nativo, de um em um.
- **Imagem parada:** cada cena tem a sua, que vem no HTML e fica no lugar sem JavaScript ou sem WebGL2. Mudou forma, luz ou cor? Rode `npx tsx scripts/landing-imagens.ts` com `escada`, `carteira` ou `bloco` para refazê-la. O `escada-pronta.png` é usado na [imagem de compartilhamento](../../../src/app/(marketing)/afiliados/opengraph-image.tsx).
- **Menos movimento:** a escada aparece pronta, os blocos do simulador trocam sem voar e os vídeos esperam o clique.

### Vídeos

Um clipe por passo, na ordem de `FILMES_AFILIADO`, com os [tamanhos da página inicial](../site-publico/telas.md#vídeos). Foram gravados no painel de verdade, com uma agência e indicações fictícias em base local. Os valores seguem as regras do programa.

### O que a página não promete

Confira antes de acrescentar um texto. Em 28/12/2026, o painel:

- não conta cliques nem mostra a conversão de cada link;
- não tem botão para pedir o saque. O pagamento é feito por fora, na chave Pix cadastrada;
- só abre depois da configuração inicial da conta, mesmo para quem se cadastrou como afiliado. O passo 1 e a primeira pergunta avisam.

As frases de "Quando indicar" são exemplos, e não depoimentos. Não coloque nome nem empresa nelas.

### O que conferir ao mudar

- `npx vitest run tests/landing-afiliados.test.ts` cobre os textos que vêm das regras, os valores da simulação, os níveis na régua, os lugares do simulador, o enquadramento e os arquivos de mídia.
- Larguras de 320, 360, 390, 768, 1024, 1440 e 1920 px, sem rolagem lateral e com o valor da escada dentro da tela.

## Painel `/afiliado`

- A área autenticada mostra o link e o funil de indicação, com cadastro de pagamento.
- Uma conta só afiliada entra no painel enxuto e abre Relatórios na visão Afiliados.
