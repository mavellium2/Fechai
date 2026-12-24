# SDD — Custo de disparos e campanhas

24/12/2026 · Mavellium

## 1. Resumo

O cliente passa a ver, dentro do sistema, quanto gastou em cada disparo e em cada campanha, e o total do período que escolher. Hoje ele precisa abrir a plataforma da Meta.

O custo é calculado aqui, mensagem por mensagem. A Meta avisa se cada mensagem é cobrada e em qual categoria, mas não envia o valor. O sistema aplica a tabela de preços da Meta e guarda o resultado.

Três pontos do código atual:
- O vínculo entre disparo e campanha já existe (`BroadcastCampaign.campaignId`).
- A campanha já calcula um custo de disparos, mas com um valor por mensagem digitado à mão e multiplicado pelas **enviadas**, não pelas entregues.
- O aviso de cobrança da Meta já chega e é descartado em `parseMetaStatuses`. É a peça que falta.

## 2. Escopo

**Entra:** custo gravado em cada mensagem de disparo; tela Disparos (custo no card, total no topo, seletor de período); tela Campanhas (custo em cada campanha, total no topo, mesmo seletor); detalhe do disparo e da campanha com o mesmo valor da lista.

**Fica de fora:** gasto com anúncios; mensagens que não são disparo (lembretes, follow-ups, respostas do agente), logo o total não é a fatura inteira da Meta; previsão de custo antes do envio, custo por resposta e custo em Relatórios; tela de administração de preços (a tabela é carregada por script).

## 3. Telas

### Seletor de período

Opções nas duas telas: **Este mês** (padrão), Mês passado, Últimos 7 dias, Últimos 30 dias, Todo o período e datas livres. Dias no horário de Brasília. O período escolhido fica sempre visível ao lado do total.

### Disparos

- Topo: "Custo dos disparos", o valor do período e o rótulo "Estimado pela tabela de preços da Meta".
- Card: uma linha de custo junto de Enviados, Entregues, Lidos e Responderam.
- Total: soma todos os disparos do filtro, não só os 20 da página. Busca e situação também valem para o total.
- Data que conta: o horário agendado ou, sem agendamento, o da confirmação. Rascunho usa a data de criação. Um disparo criado em dezembro e agendado para janeiro conta em janeiro.

### Campanhas

- Topo: "Custo das campanhas", soma dos disparos ligados a campanhas no período.
- Lista: coluna "Custo dos disparos" na tabela e uma linha no cartão do celular, com o total da campanha.
- "Gasto no período" aparece abaixo do total quando os dois valores são diferentes.
- Aviso: "Não inclui o gasto com anúncios".
- Quem aparece: campanhas cujas datas cruzam o período, as que tiveram disparo nele e rascunhos criados nele.
- Arquivadas: a aba "Todas" não as lista. O gasto delas entra no total, com a linha "Inclui R$ X de campanhas arquivadas".

### Texto do custo em cada situação

| Situação | Texto |
| --- | --- |
| Todas as entregas com custo | R$ 64,34 |
| Envio em andamento | R$ 12,87 até agora |
| Enviado, sem confirmação de entrega | Aguardando entrega |
| Nenhuma mensagem entregue | R$ 0,00 |
| Disparo anterior a esta entrega | Sem custo registrado |
| Só parte das entregas com custo | R$ 40,00 · 12 entregas sem custo registrado |
| Rascunho sem teste enviado | Não mostra custo |

Se algum disparo do período não tiver custo, o topo avisa: "3 disparos sem custo registrado não entram na soma".

## 4. Regras de cálculo

Custo do disparo = soma do preço de cada mensagem entregue e cobrada.

1. Só conta mensagem entregue. Uma mensagem lida também conta como entregue, mesmo sem o aviso de entrega.
2. A Meta decide se cobra. `pricing.type` igual a `regular` é cobrada. Tipos gratuitos, como `free_customer_service`, custam R$ 0,00.
3. O preço vem da categoria informada pela Meta, na tabela em vigor na data da entrega.
4. O custo é gravado uma vez. Avisos repetidos e mudanças de tabela não alteram o valor.
5. Categoria, tipo ou país sem preço cadastrado fica **sem custo**, nunca com R$ 0,00. O sistema registra o caso e recalcula quando o preço for cadastrado.
6. Mensagem de teste entra no custo, porque a Meta cobra. O detalhe mostra "Inclui R$ X de testes". Continua fora de Enviados e Entregues.
7. Reenvio de falhas é outro disparo, com custo próprio.

### Preços do Brasil (em vigor desde 01/10/2026)

| Categoria | Preço por mensagem |
| --- | --- |
| Marketing | R$ 0,3217 |
| Utilidade | R$ 0,0350 |
| Autenticação | R$ 0,0350 |

Conferidos em fonte secundária. **Antes de carregar a tabela em produção, conferir no arquivo oficial da Meta.**

### Precisão e arredondamento

O preço é guardado em **milionésimos de real**: R$ 0,3217 = 321.700. Em centavos inteiros, R$ 0,035 viraria R$ 0,04 (erro de 14%).

O arredondamento acontece **uma vez, no total de cada disparo**. O topo e as campanhas somam esses valores já arredondados, para a soma dos cards bater com o total até o último centavo.

### Custo digitado à mão na campanha

O campo "custo por mensagem" sai do formulário; a coluna `messageCostCents` continua no banco. Campanha antiga com esse campo preenchido e nenhum custo gravado mantém o cálculo atual no detalhe, com o rótulo "Valor informado manualmente", fora do total do topo. "Investimento em mídia" não muda.

## 5. Dados e integração com a Meta

Schema (já em `prisma/schema.prisma`, SQL prévio em `prisma/manual/011-custo-disparos.sql`):
- `BroadcastReceipt`: `pricingCategory`, `pricingType`.
- `BroadcastRecipient`: `pricingCategory`, `pricingType`, `costMicros` (null = sem custo; 0 = gratuita), `costedAt`.
- `MessagePrice` (sem `tenantId`): `country`, `category`, `priceMicros`, `validFrom`, único por `(country, category, validFrom)`. Vale o registro com maior `validFrom` anterior ou igual à entrega. Mudança de preço é linha nova.

### Leitura do aviso

A Meta envia `pricing` em `sent` e em um de `delivered` ou `read`, e pode omitir um deles. O sistema aceita a cobrança de qualquer um dos três.
- `parseMetaStatuses` devolve `pricingCategory` e `pricingType`.
- `billable` será descontinuado: só vale quando `type` não vier.
- `reconcileBroadcastReceipts` grava o custo quando existem os dois dados (entrega e cobrança), em qualquer ordem.
- A gravação usa `updateMany` com `costMicros: null` no `where`: dois avisos simultâneos não gravam duas vezes.
- Falha ao calcular o custo **não** impede o registro da entrega; o recálculo resolve depois.

### Recálculo

Um script busca mensagens entregues, com cobrança informada e sem custo, e aplica a tabela. Roda depois de cadastrar um preço que faltava e é idempotente. Disparos anteriores a esta entrega não têm a cobrança guardada e não são alcançados.

### Consultas (`src/modules/broadcasts/cost.ts`)

Toda soma de custo sai deste arquivo. Nenhuma tela faz conta própria.

| Função | O que faz |
| --- | --- |
| `priceFor(category, type, country, at)` | Preço em milionésimos; 0 se gratuito; null se não houver preço |
| `settleRecipientCost(tenantId, recipientId)` | Grava o custo uma vez, quando há entrega e cobrança |
| `loadBroadcastCosts(tenantId, where)` | Agrupa por disparo e devolve centavos, parte de testes e entregas sem custo |
| `sumBroadcastCosts(costs)` | Soma os disparos já arredondados |

### Arquivos que mudam

| Arquivo | Mudança |
| --- | --- |
| `whatsapp/meta-events.ts` | Ler `pricing` em `parseMetaStatuses` |
| `broadcasts/receipts.ts` | Guardar a cobrança e chamar `settleRecipientCost` |
| `broadcasts/queries.ts` | Filtrar pela data do disparo; devolver `cost` por item e `costTotal` do filtro |
| `disparos/BroadcastList.tsx` | Total no topo e período padrão |
| `disparos/CampaignStats.tsx` | Linha de custo no card e no detalhe |
| `campaigns/queries.ts` | Nova regra de quais campanhas aparecem no período |
| `campaigns/results.ts` | Trocar `sent × messageCostCents` pelo custo gravado |
| `campanhas/page.tsx`, `CampaignList.tsx` | Total no topo, coluna de custo, novas opções de período |
| `campanhas/CampaignForm.tsx` | Remover o campo de custo por mensagem |

### Cuidados

- Toda consulta filtra por `tenantId`; `MessagePrice` é a única tabela comum.
- O total usa agrupamento no banco, sem carregar destinatários. A lista de Disparos atualiza a cada 5 segundos durante um envio.
- Permissão não muda (`disparos:gerenciar`; Campanhas segue o acesso atual).
- Valores passam por `formatBRL()`.

## 6. Critérios de aceite

**Cálculo**
1. 200 mensagens de marketing entregues e cobradas a R$ 0,3217 mostram R$ 64,34.
2. Mensagem que falhou ou foi só enviada não soma.
3. `free_customer_service` custa R$ 0,00.
4. O mesmo aviso duas vezes, ou `read` antes de `delivered`, grava um único custo.
5. Um preço novo na tabela não altera mensagens já calculadas.
6. Categoria sem preço mostra "sem custo registrado"; depois de cadastrar o preço e rodar o recálculo, o valor aparece.
7. Falha no cálculo não impede marcar a mensagem como entregue.

**Telas**
8. Três disparos com uma mensagem de utilidade cada mostram R$ 0,04 por card e R$ 0,12 no total.
9. Com mais de 20 disparos no período, o total inclui todas as páginas.
10. Trocar o período atualiza a lista e o total juntos.
11. Um disparo criado em dezembro e agendado para janeiro conta em janeiro.
12. Uma campanha com disparos em dois meses mostra o total dela e, abaixo, o gasto do mês escolhido.
13. Um rascunho de campanha sem data aparece logo após ser criado, com "Este mês" ativo.
14. O custo de um disparo é igual na lista, no detalhe e na campanha.
15. Uma conta nunca vê o custo de outra.

**Conferência com a Meta**
16. Depois do primeiro disparo real, comparar com o painel da Meta na mesma conta. Diferença acima de 2% deve ser explicada antes de liberar para os clientes.

## 7. Plano de entrega

1. **Gravar o custo:** banco, tabela de preços, leitura do aviso e recálculo. Nada muda na tela.
2. **Tela Disparos:** custo no card e no detalhe, total e período.
3. **Tela Campanhas:** coluna de custo, total, período e troca do cálculo manual.

A etapa 1 deve ir para produção o quanto antes: todo disparo feito antes dela fica sem custo para sempre. Na publicação: `prisma db push`, gerar o cliente no web e no worker e carregar a tabela de preços antes do primeiro disparo.

## 8. Riscos e limites

- **Conta cobrada em dólar:** a tabela é a de reais; o valor difere da fatura pelo câmbio e impostos.
- **Impostos:** o valor mostrado é o da tabela, sem impostos.
- **Desconto por volume:** a Meta reduz o preço de utilidade a partir de 250 mil mensagens por mês. O cálculo ignora essa faixa.
- **Reajuste de tabela:** a Meta muda preços em janeiro, abril, julho e outubro. Alguém precisa conferir a tabela nessas datas.
- **Rascunho descartado com teste enviado:** não aparece na lista; o custo dos testes fica fora do total (no máximo cinco mensagens por rascunho).

## 9. Decisões

- [x] Instituto do Sorriso e Ademicon: cobradas em **real**.
- [ ] Quem confere a tabela da Meta a cada trimestre: **ninguém** (risco aberto: preço desatualizado sem aviso).
- [ ] O texto "Estimado pela tabela de preços da Meta" está claro para o cliente? Ainda não se sabe.
