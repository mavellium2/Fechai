# Instagram Direct — telas

Rota: `/integracoes/instagram` (permissão `integracoes:gerenciar`, herdada do layout). Código em `src/app/(dashboard)/integracoes/instagram/`. Contrato e regras: [_index.md](_index.md).

## Estados da tela

| Estado | Quando | O que mostra |
| --- | --- | --- |
| Indisponível | `instagramAppConfig()` devolve `null` (faltam variáveis do servidor) | Uma frase explicando que falta configuração; sem botão |
| Não conectado | Sem conexão na unidade | O que a integração faz, três passos (conta profissional, "Permitir acesso às mensagens", autorizar), regra das 24 horas e **Conectar Instagram** |
| Conectado | `connected` e acesso válido | `@usuário`, "Conectado desde", "Acesso válido até", interruptor **O agente responde no Instagram** e **Desconectar** (com confirmação; as conversas ficam salvas) |
| Atenção | Status `error` ou acesso vencendo em até 10 dias (`INSTAGRAM_TOKEN_WARN_DAYS`) | Aviso com **Reconectar** como ação principal, acima dos controles |

**Conectar/Reconectar** é um link comum (`<a>`) para `GET /api/integrations/instagram/connect`; fora da unidade principal leva `?unidade=<id>`. A volta usa `?conectado=1` (aviso de sucesso) ou `?erro=<código>` (texto em `messages.ts`; código desconhecido cai numa mensagem genérica).

Seletor de unidade só com mais de uma unidade (`?unidade=`), como no WhatsApp. Interruptor e desconexão são Server Actions (`actions.ts`) com `requirePermission("integracoes:gerenciar")` e `revalidatePath("/integracoes", "layout")`, com retorno em toast (`useSaveFeedback`).

## Cartão no catálogo (`/integracoes`)

Estados via `buildOverview` (`modules/integrations/overview.ts`): Conectado, Desconectado, Atenção (status `error` ou acesso vencendo/vencido) e Indisponível nesta instalação (sem botão). O catálogo lê só `getInstagramStatus` (banco, sem rede). Instagram em atenção entra na faixa de alertas com **Resolver**, apontando para `INTEGRATION_ROUTES.instagram`.

## Histórico

- 2026-12-22 — Tela do Instagram e cartão com estado real no catálogo (antes "em breve").
