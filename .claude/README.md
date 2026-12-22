# .claude

## Contexto de manutenção

Comece pelo [índice de funcionalidades do Fechai](../docs/README.md). Os cadernos abaixo apoiam a manutenção com detalhes técnicos e histórico.

- [painel](context/painel/_index.md) — navegação tenant/admin, temas e switch, tipografia e interface de Agentes v5

- [bitrix](context/bitrix/_index.md) — integração por conta: contatos, leads/negócios, reuniões e fila (`src/modules/bitrix/`)

- [toast](context/toast/_index.md) — notificações de salvamento (`src/components/ui/toast/`)
- [scheduling](context/scheduling/_index.md) — agenda, integrações (Google, Clinicorp, Calendário da Apple/iCloud por CalDAV) e público dinâmico dos lembretes
- [agent-engine](context/agent-engine/_index.md) — turno da IA, montagem do prompt, tools, datas relativas (`src/modules/agent-engine/`)
- [lead-insights](context/lead-insights/_index.md) — qualidade dos leads do tráfego: cidade, raio, dúvidas, motivos de perda (`src/modules/lead-insights/`)
- [satisfaction](context/satisfaction/_index.md) — pesquisa de satisfação pós-conversa: nota 1–5, comentário, painel, alerta de notas baixas e bloco no relatório mensal (`src/modules/satisfaction/`)
- [campaign-reports](context/campaign-reports/_index.md) — de qual anúncio cada lead veio, aba Campanhas e relatório semanal enviado ao grupo do WhatsApp (`src/modules/campaign-reports/`)
- [reports](context/reports/_index.md) — relatório mensal de ROI (P-79): assistente de fechamento em 5 etapas, fechamento com cobertura parcial, análise por IA, PDF, central de pendências e origem + selo de qualidade de cada número (`src/modules/reports/`)
