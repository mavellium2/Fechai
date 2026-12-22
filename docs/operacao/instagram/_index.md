# Instagram Direct

Atende as mensagens do Direct da conta profissional do Instagram com o mesmo agente do WhatsApp. Usa a **API do Instagram com login do Instagram** (não exige Página do Facebook).

| Aspecto | Onde |
| --- | --- |
| Menu | Integrações → Mensagens → Instagram (`/integracoes/instagram`) |
| Modelo | `InstagramConnection` (uma por unidade) e `Conversation.instagramConnectionId` |
| Contato | `Lead.phone = "ig:<IGSID>"`, `originChannel: instagram` ([identity.ts](../../../src/modules/instagram/identity.ts)) |
| Webhook | `POST/GET /api/webhooks/instagram` |
| Conexão | `GET /api/integrations/instagram/connect` e `/callback` (OAuth do Instagram) |

## Variáveis de ambiente

`INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` (valida `X-Hub-Signature-256` e troca o código), `INSTAGRAM_WEBHOOK_VERIFY_TOKEN` (≥ 32 caracteres, handshake do webhook), `META_GRAPH_API_VERSION` (já existe). Sem elas, a integração aparece como "Indisponível nesta instalação".

## Regras que valem para todo o código

1. **`ig:` nunca é telefone.** Nenhum envio de WhatsApp, lembrete, follow-up por número, Disparo, satisfação, aniversário ou máscara de telefone pode usar esse valor. Use `isInstagramPhone`.
2. **Janela de 24 horas.** Só se responde até 24 h depois da última mensagem do contato (`withinInstagramWindow(conversation.lastInboundAt)`). Fora da janela, não envia e avisa a equipe. Não há mensagem ativa, Disparo ou follow-up por Instagram.
3. **Segredos cifrados.** Token de acesso só em `accessTokenEncrypted` (`lib/crypto`); nunca sai do servidor nem aparece em log, auditoria ou cliente.
4. **Escopo por conta.** Todo acesso a `InstagramConnection` e conversa leva `tenantId`. O webhook acha a conta por `igUserId` (`entry[].id`), que é único.
5. **Idempotência.** A Meta reenvia: use `mid` da mensagem para não gravar nem responder duas vezes.

## Contrato entre os módulos (`src/modules/instagram/`)

- `identity.ts` — pronto (`instagramPhone`, `isInstagramPhone`, `igsidOf`, `withinInstagramWindow`).
- `config.ts` — `instagramAppConfig(): { appId; appSecret; verifyToken; version } | null`; `verifyInstagramSignature(rawBody: string, header: string | null): boolean`.
- `graph.ts` — cliente Graph (`graph.instagram.com`): `exchangeCode(code, redirectUri)`, `longLivedToken(shortToken)`, `refreshToken(token)`, `getOwnProfile(token) -> { igUserId, username }`, `getUserProfile(token, igsid) -> { name?, username?, profilePic? }`, `subscribeWebhooks(token, igUserId)`, `sendInstagramText(conn: { igUserId; accessToken }, igsid, text) -> { ok: true; messageId } | { ok: false; error; code?: "window" | "token" | "rate" | "other" }`.
- `connection.ts` — serviço: `getInstagramStatus(tenantId, unitId?)`, `buildInstagramAuthUrl({ tenantId, userId, unitId? }) -> string` (state assinado), `completeInstagramConnection({ code, state })`, `disconnectInstagram(tenantId, unitId?)`, `setInstagramAgentReplies(tenantId, unitId, enabled)`, `refreshExpiringTokens()` (chamada por worker/health).
- `src/modules/inbound/instagram-incoming.ts` (fora do módulo, para o Instagram não importar `crm` e `agent-engine` e fechar ciclo com eles) — `processIncomingInstagram(payload)`: recebe o evento já autenticado, resolve a conexão, cria/acha o contato e a conversa, roda o agente e responde.
- `send.ts` — `sendInstagramReply({ tenantId, conversationId, text })`: confere a janela de 24 h e a conexão, envia e grava a mensagem.

## Do webhook à resposta (motor)

- `events.ts` normaliza `entry[]` em `InstagramMessagingEvent`; `inbound/instagram-incoming.ts` processa um evento; `send.ts` entrega e grava (`sendInstagramReply` pelo painel, `deliverInstagramText` para o agente); `channel-rule.ts` é a regra de canal no prompt.
- **Idempotência:** o `mid` fica em `Message.whatsappMessageId` com prefixo `ig:` (campo já único; sem migração). O id da resposta enviada também é gravado ali, o que faz o eco da própria resposta ser reconhecido. Limitação: o nome do campo é do WhatsApp; e o eco que chega antes do id é reconhecido por conteúdo igual nos últimos 15 s.
- **Eco da conta:** resposta da equipe pelo app do Instagram vira mensagem humana (`sentVia: phone`) e pausa o agente, como o `fromMe` do WhatsApp.
- **Anexos:** grava `[anexo]` e avisa uma vez que só lê texto. O agente não recebe telefone, áudio nem arquivos da campanha no Direct.
- **Bloqueio de números** (`WhatsappBlockedNumber`) é por telefone e não vale para `ig:`.
- Resposta manual (`sendManualReply`) roteia por Instagram quando `lead.phone` é `ig:`; fora da janela devolve o erro de 24 h. Conversa do Instagram segue a unidade da conta conectada no recorte por unidade.

## Renovação do acesso (22/12/2026)

O worker (`workers/follow-up-worker/index.ts`) roda `refreshExpiringTokens()` uma vez por dia, às 07:30 UTC, fila `instagram-token-refresh`. Renova o que vence em até 10 dias; token recusado marca a conexão como `error` e a tela pede a reconexão.
