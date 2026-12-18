# WhatsApp — Ações

| Entrada | Efeito |
|---|---|
| `connectWhatsapp`, `refreshWhatsappStatus` | Criam ou atualizam o QR após validar a liberação da Evolution. `connectWhatsapp` não toca em sessão aberta e não desloga sessão fechada antes do código. Se o código não vier, tenta de novo uma vez. |
| `replaceWhatsappNumber` | "Conectar outro número": derruba a sessão aberta e gera código novo. A tela pede confirmação antes. |
| `saveMetaWhatsapp`, `reconnectMetaWhatsapp` | Validam e atualizam a conexão Meta. O Cadastro Incorporado usa `/api/integrations/meta/signup`. |
| `disconnectWhatsapp` | Desconecta a linha da unidade solicitada e fecha o incidente aberto dela. |
| `assumeQrIncident(tenantId, id)` | Exige superadmin e TOTP. Registra o primeiro responsável pelo incidente QR aberto e interrompe o escalonamento. |
| `notifyQrIncident` | O worker envia pelo webhook interno e e-mail. Após 30 minutos sem reconhecimento, aciona os destinos de escalonamento. [Plano de ação](../../CONTINGENCIA-WHATSAPP.md) |
| `setWhatsappAgentEnabled`, `setWhatsappIgnoreGroups`, `setWhatsappAgentReplies` | Controlam pausa da conta, grupos e respostas automáticas por provedor. |
| `blockWhatsappNumber`, `unblockWhatsappNumber` | Alteram os bloqueios da conta autenticada. |
| `setTenantEvolutionWhatsappEnabled` | Altera a liberação administrativa sem descartar a sessão do aparelho. |
| `recoverWhatsappHistory` | Inicia uma varredura persistente dos últimos 30 dias retidos pela Evolution, com autorização do superadmin e escopo da conta personificada. |

O webhook Evolution entra em `/api/webhooks/whatsapp`. A Meta usa `/api/webhooks/whatsapp/meta`, com callback por conta ainda disponível. [Ações de integrações](../../../src/app/(dashboard)/integracoes/actions.ts) · [Ações administrativas](../../../src/app/(admin)/actions.ts) · [Webhook Meta](../../../src/modules/whatsapp/meta-webhook-handler.ts)
