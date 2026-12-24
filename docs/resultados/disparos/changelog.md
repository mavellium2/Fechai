# Disparos — Histórico

### 2026-12-24 — Tela de datas comemorativas mais clara

- Bloco no topo explica que é disparo pela API oficial (Marketing), não pelo QR; passos, custo por mensagem e o que acontece depois.
- Cartão com "Não agendada" / "Agendada para dd/mm às hh:mm" e situação do modelo; custo total atualiza ao marcar contatos; "Marcar todos" e "Desmarcar todos". Sem mudança de regra de envio nem de schema.

### 2026-12-24 — Custo gravado por mensagem

- Etapa 1 do [SDD de custo](../../SDD/custo-de-disparos.md): leitura da cobrança da Meta, `MessagePrice`, `costMicros` por destinatário e scripts de carga e recálculo. Sem mudança de tela. Regras em [Custo dos disparos](../../../src/modules/broadcasts/README.md#custo-dos-disparos-costts-cost-labelts).

### 2026-11-23 — Guia por funcionalidade

- Organizados o assistente, os modelos, a fila, os recibos e os resultados.

### 2026-11-16 — Reenvio de falhas

- Revisão de elegibilidade, reenvio como novo disparo, vínculo com o original e atalhos para conversas.

### 2026-11-09 a 2026-11-13 — Composição e resultados

- Assistente em etapas, variantes sem nome, mídia no cabeçalho, botões de template e visão consolidada de resultados.

### 2026-09-27 — Disparos pela Meta

- Lançamento com templates aprovados, rascunho, confirmação, fila persistida e acompanhamento.

[Decisão de arquitetura](../../decisions/ADR-003-disparos-meta.md) · [Histórico do projeto](../../projeto/CHANGELOG.md)
