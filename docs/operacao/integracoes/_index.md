# Integrações — sub-rotas

`/integracoes` é o catálogo; cada integração tem a própria tela em `/integracoes/<nome>`. Toda sub-rota tem o link "← Integrações", cabeçalho próprio e herda a proteção do `layout.tsx` (`requireProductAccess` + `requirePagePermission("integracoes:gerenciar")`). O `proxy.ts` já cobre `/integracoes/:path*`.

| Rota | O que carrega | Guia |
|---|---|---|
| `/integracoes/whatsapp-oficial` | API oficial da Meta (22/12/2026): cartão de conexão, resumo e regras da conta; sem a liberação do administrador mostra só um aviso. |
| `/integracoes/whatsapp` (somente QR code desde 22/12/2026) | Instâncias, unidades, mensagens dos últimos 7 dias, agente e flags da conta. QR code, API oficial da Meta e, no fim, "Regras da conta" | [WhatsApp](../whatsapp/_index.md) |
| `/integracoes/widget` | Aparência do widget; publica o `widget.js` do tenant (`ensureTenantWidgetDeployed`) | [Widget](../widget/_index.md) |
| `/integracoes/instagram` | Só o status do Instagram (`getInstagramStatus`) e a configuração do servidor; unidade em `?unidade=` | [Instagram](../instagram/telas.md) |
| `/integracoes/google-agenda` | Só `CalendarFeatures` e `CalendarIntegration` | [Calendários](../calendarios/_index.md) |
| `/integracoes/apple` | Só `CalendarFeatures` e o iCloud (lista de calendários só com conexão e senha válidas) | [Calendários](../calendarios/_index.md) |
| `/integracoes/clinicorp` | Só `CalendarFeatures` e o Clinicorp (clínicas só com conexão) | [Calendários](../calendarios/_index.md) |
| `/integracoes/bitrix24` | Só o status do Bitrix24 | [Bitrix24](../bitrix24/_index.md) |

## Regras

1. **Unidade só no WhatsApp e no Instagram.** `?unidade=<id>` vale apenas em `/integracoes/whatsapp` e `/integracoes/instagram`, e o seletor só aparece com mais de uma unidade. Id desconhecido cai na principal. Lógica em `_lib/unit.ts`.
2. **Cada tela carrega só os dados dela.** Nada de consultar calendário na tela do WhatsApp, nem o contrário.
3. **Calendário desligado** não vira 404: a tela mostra o interruptor e, se a leitura das configurações falhar, "Não disponível na sua conta". Falta de credencial no servidor aparece como "indisponível" no cartão.
4. **Mutações** (`actions.ts`, `bitrix-actions.ts`, `history-recovery-actions.ts`) chamam `revalidatePath("/integracoes", "layout")`, que atualiza o catálogo e todas as sub-rotas.
5. Estrutura compartilhada: `_components/IntegrationShell.tsx` (voltar, cabeçalho, aviso de e-mail) e `_components/CalendarIntegrationScreen.tsx` (as três telas de calendário).
