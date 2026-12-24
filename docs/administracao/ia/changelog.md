# Provedores e modelos de IA — Histórico

## 2026-12-24 — Gasto por cliente

O consumo era somado por provedor e dia, sem dizer de qual conta era, e não dava para comparar o custo com o que o cliente paga. Cada resposta passou a somar também em `AiTenantUsageDaily`.

A aba **Uso** ganhou **Gasto por cliente**, e a ficha mostra **Custo de IA** em [Plano e limites](../contas/telas.md). A separação vale a partir da publicação: os dias anteriores não têm como ser atribuídos, e a tela informa a data de início até completar 30 dias.

Tabela nova: `db push` e `generate` no web e no worker.

## 2026-12-22 — Modelos de IA em Configurações

A tela saiu do menu principal e virou a seção **Modelos de IA** de [Configurações](../configuracoes/_index.md). `/admin/ia` redireciona para `/admin/configuracoes/modelos-de-ia`.

A aba inicial destaca quem responde e quem assume. O catálogo ganhou aba própria, e remover uma chave passou a pedir confirmação.

A aba **Uso** passou a mostrar o saldo da DeepSeek e o consumo por dia, e a somar os serviços cadastrados no painel, que eram gravados mas ficavam fora do total.

O gasto na DeepSeek, em dólar, passou a ser registrado por dia. Os dias anteriores aparecem como estimativa.

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
