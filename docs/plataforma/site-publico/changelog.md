# Site público: histórico

### 2026-12-28 — Blocos 3D também nas telas de acesso

- O motor dos blocos saiu da pasta de afiliados para as [peças comuns](telas.md#peças-comuns), porque o [painel do login e do cadastro](../autenticacao/telas.md#painel-ao-lado-do-formulário) passou a usá-lo. A página de afiliados continua com a mesma aparência.
- No topo da página inicial, a resposta anterior sai junto com a pergunta anterior. Antes ela ficava mais de meio segundo junto da conversa nova.

### 2026-12-28 — Página de afiliados refeita

- `/afiliados` ganhou cenas 3D, simulador e vídeos próprios. [O que mudou no programa e na página](../afiliados/changelog.md)
- Seção, perguntas, vídeos e laço de desenho da página inicial viraram peças comuns às duas páginas.
- `/afiliados` entrou no `sitemap.xml` e no `/llms.txt`, e ganhou imagem de compartilhamento própria. As perguntas dela tinham o mesmo identificador das da página inicial no JSON-LD.
- Saíram `LandingMotion` e a classe `.reveal`, que só essa página usava.
- Correção nas duas páginas: com o aparelho ocupado, uma cena 3D ou um vídeo podia ficar parado para sempre, porque o código lia o aviso mais antigo de "está na tela".

### 2026-12-24 — Seção de CRM e relacionamento

- A página citava o quadro de vendas só como uma linha embaixo da jornada, e não mostrava o que acontece depois da venda. A seção nova mostra o quadro, a ficha e o próximo contato de seis pessoas de exemplo, com link no menu e no rodapé.
- A lista de recursos trocou "Vendas" por "CRM" e ganhou "Relacionamento". Campanhas e Resultados viraram um grupo só. O JSON-LD e o `/llms.txt` acompanham.

### 2026-12-24 — Página inicial refeita

- A página passou a contar o produto de hoje como uma história única, da mensagem das 21h47 ao relatório do mês. Antes ela descrevia só atendimento, agenda e retomada.
- Entraram o objeto 3D da marca, a jornada em seis momentos e os vídeos do painel. Saíram o telefone animado do topo, o parallax e as seções Problema, O que é, Prova social e Afiliados. O programa de afiliados virou uma linha nos planos.
- Menu e rodapé acompanham o tom da página e servem também a `/afiliados`, `/privacidade` e `/termos`.
- JSON-LD, `/llms.txt`, descrição e imagem de compartilhamento usam os mesmos textos da página. O `/llms.txt` citava um plano gratuito permanente. O correto é o teste de 7 dias.

[Página inicial](telas.md)
