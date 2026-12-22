# Módulo: whatsapp

## O que faz

Conecta o número de WhatsApp do tenant e troca mensagens atrás de uma interface
que isola o provedor. Cada unidade da conta tem até **uma conexão por provedor**:
**Evolution API self-hosted** (QR code) e **WhatsApp Cloud API oficial da Meta**,
e com a Meta liberada as duas ficam de pé **ao mesmo tempo**. No mesmo número,
o QR recebe o atendimento e a Meta deve ficar **somente para Disparos**
(`agentReplies: false`). Contas antigas continuam só com a Evolution.

## Arquivos

- `provider.ts` — interface `WhatsAppProvider` (`createInstance`, `getQrCode`, `sendMessage`, `parseWebhook`) e tipos (`IncomingMessage`, `WhatsAppStatus`).
- `evolution.ts` — `EvolutionProvider`: chama a Evolution API v2 (`/instance/create`, `/instance/connect`, `/message/sendText`) e faz parse do evento `messages.upsert`. `isConfigured()` = tem URL+key.
- `ad-origin.ts` — puro. Anúncio (Click-to-WhatsApp) que trouxe o contato: `extractEvolutionAdOrigin` (`contextInfo.externalAdReply`) e `extractMetaAdOrigin` (`referral`) alimentam `IncomingMessage.adOrigin`; quem grava e relata é `modules/campaign-reports/` (ver o README de lá).
- `meta.ts` — `MetaCloudProvider`: Graph API oficial (texto, upload/download de
  áudio, perfil do número, inscrição do app no WABA e parse de webhook).
- `meta-config.ts` — resolve o adapter pela linha `WhatsappInstance`, decifra
  credenciais e valida `X-Hub-Signature-256` sem vazar segredo.
- `instances.ts` — as conexões da conta e **por qual delas se fala com cada
  contato** (`listWhatsappChannels`, `pickWhatsappChannel`,
  `setConversationChannel`, `summarizeWhatsappStatus`). Ver "Duas conexões ao
  mesmo tempo".
- `inbound/process-incoming.ts` — fluxo comum depois que cada webhook foi autenticado e
  normalizado. Só coordena três etapas: `inbound/incoming-gate.ts` (bloqueio, comandos da
  equipe, grupos, repetidas e limite de taxa, nesta ordem), `inbound/incoming-team-message.ts`
  (o que saiu do número da clínica: ecos, reação e resposta pelo celular) e
  `inbound/incoming-contact-message.ts` (mensagem do contato, até a resposta do agente).
  Quem para na primeira etapa não abre conversa nem baixa mídia. A conversa anota
  em `Conversation.whatsappProvider` por qual número o contato falou.
- `index.ts` — factory dos adapters e nomes aceitos (`evolution | meta`).
- `blocklist.ts` — números que o agente ignora (`isPhoneBlocked`,
  `canonicalPhone`, `listBlockedNumbers`). Ver abaixo.
- `health.ts` — detecta número fora do ar (`checkTenantWhatsapp`, `scanWhatsappHealth`, `diagnose`), sincroniza `WhatsappInstance.status` com a realidade e garante periodicamente o webhook da Evolution.
- `incidents.ts` — registro das quedas (`WhatsappIncident`), a base da
  "disponibilidade do agente" do relatório mensal. `trackWhatsappIncident(health)`
  é chamada pelo monitor a cada checagem e **nunca lança**: abre incidente só com
  queda **confirmada pelo provedor** (`reachable` e conexão não aberta, com o
  banco achando que estava conectada), fecha quando a conexão volta, e marca
  `Tenant.uptimeTrackedSince` na primeira varredura. `silencioso` (suspeita) e
  `indeterminado` (não deu para perguntar) não abrem nem fecham nada.
  `closeWhatsappIncidents` também roda quando a pessoa desconecta pelo painel:
  desligado por decisão não é queda. Mudança de schema: `db push` + `generate`
  na web e no worker.

## Contratos expostos

```ts
getWhatsAppProvider(name, credentials?): WhatsAppProvider
getWhatsAppProviderForInstance(instance): WhatsAppProvider
createInstance(tenantId) -> { externalId, status, qrCode? }
getQrCode(externalId) -> { status, qrCode? }        // GERA um QR (gasta QRCODE_LIMIT)
getConnectionState(externalId) -> { status, exists, reachable }  // só LÊ, nunca gera
sendMessage(externalId, toPhone, text)
sendGroupMessage(externalId, groupId, text)  // opcional, Evolution; nunca altera participantes
disconnect(externalId)
ensureWebhook(externalId) -> boolean   // false = sem URL/segredo para apontar
parseWebhook(payload) -> IncomingMessage | null
```

## Seleção por conta e credenciais da Meta

Disparos em lote pela Meta vivem em `/disparos`, com importação Excel/JSON,
templates aprovados e fila própria. Consulte
[`modules/broadcasts/README.md`](../broadcasts/README.md) antes de alterar esse fluxo.
O parser `meta-events.ts` percorre o lote inteiro, associa contatos por `wa_id`
e separa mensagens de recibos. A rota autentica a assinatura e filtra cada evento
pelo Phone Number ID. Recibos atualizam a entrega dos disparos sem reabrir envios;
o inbox cobre retornos anteriores ao commit. Textos também persistem o ID de
entrada para deduplicar reentregas; controle de rajada na Meta pede reentrega.

`Tenant.metaWhatsappEnabled` nasce `false` e só o superadmin altera em
`/admin/clientes`. Sem essa liberação o cartão da Meta não aparece em
`/integracoes`, as Server Actions recusam o cadastro/reconexão e o webhook
oficial não aceita a conta. Desabilitar com a Meta conectada **desconecta só a
linha Meta** (a Evolution é outra linha e segue atendendo) e preserva as
credenciais cifradas.

`WhatsappInstance` tem **uma linha por provedor, unidade e posição (`slot`)** — o QR aceita vários números por unidade; a Meta usa só o `slot` 0. (Texto abaixo ainda descreve o desenho anterior, de uma linha por provedor.)
(`@@unique([tenantId, provider])`). `provider` nasce como `evolution`, e conta
antiga tem uma linha só — o `db push` não muda nenhuma delas. Para Meta,
`externalId` é o **Phone Number ID** e os demais dados ficam na linha dela:

- Phone Number ID, WABA ID e telefone de exibição podem ficar legíveis;
- access token, App Secret e verify token são cifrados com AES-256-GCM usando
  `ENCRYPTION_KEY` (`meta*Encrypted`);
- credencial ilegível nunca vai crua/cifrada para um header: o adapter fica
  `isConfigured() === false` e a tela pede nova configuração.

### Números por unidade (SEG-07, 01/12/2026)

A conta pode ter filiais (`Unit`, ADR-006), e cada unidade tem os próprios
números: a chave é `@@unique([tenantId, provider, unitId])`, ou seja, **uma
linha por provedor em cada unidade**. "Uma linha por provedor" continua valendo
dentro da unidade; na conta inteira, não.

- **Unidade principal.** Toda conta tem uma, criada na primeira leitura
  (`ensurePrimaryUnit`, `modules/units/units.ts`, sob trava por conta). Ela
  adota as linhas sem `unitId` (de antes das unidades) e mantém o **nome de
  instância de sempre** na Evolution (`tenant_<tenantId>`); as outras unidades
  ganham `unit_<unitId>` no nome (`createInstance(tenantId, { unitKey })`).
- **Qual linha.** Toda action de `/integracoes` recebe a unidade
  (`?unidade=` na tela, `resolveUnitId` no servidor) e devolve a principal para
  id ausente, inativo ou de outra conta. Sem unidade escolhida, é a principal:
  conta com uma unidade não vê seletor nenhum.
- **Conversa.** O webhook grava também a linha exata
  (`Conversation.whatsappInstanceId`) e, em conversa nova, o agente da unidade
  (`unitAgentId`; vazio = o principal). Envio usa `pickWhatsappChannel` com a
  linha da conversa (`preferredInstanceId`): o contato continua falando pelo
  **número** em que escreveu, e com ele fora do ar o envio espera.
- **Monitor de saúde** checa e grava cada linha pelo `id` (`checkTenantWhatsapp`
  com `instanceId`), nunca pelo provedor só.
- **Limite do plano** (`maxWhatsappNumbers`, SEG-22): conectar um número novo
  pelo QR confere `teamLimitProblem(tenantId, "whatsappNumbers")`.
- **Atendente com unidade** (`UserUnit`) vê e age só nas conversas dos números
  da unidade dele (`conversationUnitWhere`); conversa sem número registrado
  conta como da principal.
- **Disparos** saem pelo número em que foram preparados
  (`getBroadcastConnection(tenantId, campaign.phoneNumberId)`), e a conversa
  aberta pelo disparo fica nessa linha. Sem número pedido, vale o da unidade
  principal: com mais de um número da Meta a escolha nunca é ao acaso. Preparar
  um disparo pelo número de outra unidade ainda não tem tela.
- **Lembrete das consultas marcadas direto no Clinicorp**: o paciente que já
  conversa por um número recebe por aquela linha (`whatsappInstanceId`); fora
  do ar, espera. O QR de outra unidade seria primeiro contato.

### Duas conexões ao mesmo tempo

Antes a conta tinha uma linha só, e trocar de provedor exigia desconectar a
outra — para não terem Evolution e Meta processando o mesmo número. Agora as
duas convivem. Para atender pelas duas, use **números diferentes**. No mesmo
número, deixe a **Meta somente para Disparos**: seu webhook não importa textos,
áudios, reações nem ecos da equipe; o atendimento entra só pelo QR. Isso evita
duplicação pelos ids diferentes de cada provedor e impede a Meta de tomar o
canal da conversa ou pausar o agente. QR indisponível não libera entrada pela
Meta: é preciso restabelecer o QR.

Como a mensagem sai depende de **por onde o contato fala**, e isso é decidido em
um lugar só (`instances.ts`):

- **Registro.** `Conversation.whatsappProvider` (`evolution` | `meta` | null) é
  gravado por `processIncomingWhatsapp` a cada mensagem do contato — a última
  vence — e também quando o atendente escreve pelo próprio celular. Eco da
  própria resposta não conta, nem o eco de um **lembrete** cujo histórico o
  worker ainda não gravou: `isOwnReminderEcho` (`automated-echo.ts`) reconhece
  o id em `ReminderDispatch.messageId`, gravado logo após o envio, e o eco é
  ignorado — sem isso ele virava "a equipe escreveu pelo celular", pausava o
  agente para a resposta do paciente e o worker não conseguia gravar a mensagem
  (id único já usado). Nunca lança; na falha o eco segue o caminho antigo.
  Disparos e o lembrete do Clinicorp criam a
  conversa como da Meta (`onlyIfUnset`: quem já fala pelo QR não é tomado, porque
  o template não abre a janela de 24h). A primeira resposta manual a um contato
  cadastrado à mão também fixa o número por onde saiu.
- **Escolha.** `pickWhatsappChannel(canais, conversa.whatsappProvider)`: com o
  provedor do contato, só a conexão **dele**; sem registro (conversa antiga, do
  site, contato novo), a única de pé ou, com as duas, a Evolution — o padrão de
  antes da Meta existir.
- **Nunca cruzar.** Com o número do contato fora do ar o envio **espera**, não
  vai pelo outro: pelo QR seria primeiro contato (o que mais leva ao bloqueio do
  número da clínica) e pela Meta o texto livre fora da janela é recusado. O
  follow-up e o lembrete não consomem a etapa; a resposta manual mostra qual
  conexão reconectar; a retomada de perguntas deixa o contato pendente
  (`waiting`).
- **Conversas anteriores à coluna.** Quando a segunda linha vai nascer,
  `stampLegacyConversations` marca as conversas sem canal com o provedor da linha
  que já existe (só ela existia). Cai no padrão (Evolution) se isso nunca rodou.
- **O que é sempre de uma conexão só.** Grupos (aviso da transferência, aviso das
  perguntas sem resposta, lista de grupos) são do QR: a Meta não os tem. Disparos
  são da Meta (`getBroadcastConnection`). Pausar o agente, ignorar grupos e a
  lista de bloqueados são da **conta**, não de um número.
- **Lembretes do Clinicorp** escolhem por paciente: quem já conversou pelo QR
  recebe o texto por lá; quem nunca falou, ou fala pela Meta, recebe o template
  aprovado pela Meta. Nunca primeiro contato pelo QR.
- **Meta somente para Disparos** (`WhatsappInstance.agentReplies`, nasce `true`):
  desligado em `/integracoes`, ignora mensagens e ecos da Meta antes de abrir
  conversa, baixar mídia, transcrever ou mudar canal/pausa. Não chama agente,
  follow-up nem "responder pendente". Recibos de entrega/leitura continuam no
  webhook Meta; resultados das campanhas vêm da resposta registrada pelo QR,
  com a mesma atribuição de sete dias. A exceção é o botão explícito de parar:
  registra o pedido e a confirmação sem trocar o canal da conversa. Desligar a
  resposta automática no QR mantém o recebimento para a equipe.
- **Estado em uma palavra** (início, onboarding, admin): conectada se **qualquer**
  conexão atende (`summarizeWhatsappStatus`).
- **Abrir `/integracoes` não cria instância na Evolution** de conta que só usa a
  Meta: com a Meta liberada e sem instância do QR, o código só é gerado no clique.

### Resposta manual na ficha do CRM

A ficha verifica a última entrada privada autenticada registrada em
[`inbound-proof.ts`](inbound-proof.ts). Essa prova vem da mensagem do contato,
com remetente, instância, aparelho receptor e data. Recuperação de histórico,
mensagem da equipe, reação, grupo e widget ficam fora da prova. Uma entrada
anterior que chega atrasada preserva a prova da entrada mais recente.

No envio pelo CRM, o servidor confere bloqueio, pedido de parar e o canal
habilitado. Na Evolution, a sessão ativa precisa estar pareada ao aparelho
que recebeu o evento. Na Meta, o Phone Number ID precisa ser o mesmo e o envio
em texto exige janela de 24 horas aberta. Para iniciar o contato ou reabrir a
janela da Meta, use modelos aprovados em Disparos. Leia
[as regras da ficha](../../../docs/painel/crm/actions.md#assumir-e-responder).

## Webhook oficial da Meta

### Conexão pelo botão da Meta (coexistência)

`MetaEmbeddedSignup` em `/integracoes` abre o Cadastro Incorporado v4 com
`featureType: whatsapp_business_app_onboarding`. O código OAuth é trocado
imediatamente no servidor; IDs do evento são conferidos na Graph API. A conta
só fica conectada com `CLOUD_API`, `is_on_biz_app=true` e `CONNECTED`. O app do
celular permanece ativo; nunca chamar register/deregister nesse fluxo.

Configuração, deploy e links do app estão em
[`docs/operacao/whatsapp/META_COEXISTENCIA.md`](../../../docs/operacao/whatsapp/META_COEXISTENCIA.md). Arquivos:
`embedded-signup*.ts`, `/api/integrations/meta/signup`, callback compartilhado
`/api/webhooks/whatsapp/meta` e `inbound/meta-webhook-handler.ts`. O callback antigo por
tenant permanece disponível. No compartilhado, assinatura + WABA + telefone
delimitam a conta; o segredo do app salvo precisa corresponder ao parceiro.

`metaCoexistenceSync` registra pedidos únicos de sincronização (db push +
generate na web/worker). Resultado `unknown` nunca é repetido. O histórico e
contatos antigos são reconhecidos, sem importação nem turno de IA. Ecos novos
do celular entram como humano, pausam o agente e não atribuem resposta a
campanha. Eventos de remoção desconectam só a Meta, preservando credenciais.
Consulta de perfil 200 não prova conexão: o adapter também verifica plataforma
e status ao salvar/reconectar e na checagem de saúde.

Cada tenant recebe uma Callback URL própria:

`/api/webhooks/whatsapp/meta/{tenantId}`

O `GET` responde ao handshake somente se `hub.verify_token` bater, em tempo
constante, com o token aleatório cifrado da conta. O `POST` lê o corpo bruto e
valida `X-Hub-Signature-256` (HMAC-SHA256 com o App Secret) **antes** de fazer
parse ou chamar o motor. O `phone_number_id` do payload ainda precisa bater com
o salvo no tenant. Eventos de status (`sent`, `delivered`, `read`) são ignorados;
somente `messages` entra no atendimento.

No painel da Meta é obrigatório assinar o campo `messages`. A action também
tenta `POST /{WABA-ID}/subscribed_apps`, mas mantém as credenciais válidas e
mostra um aviso se o token não tiver permissão para fazer essa inscrição.

### Diferenças funcionais da API oficial

- Não existe QR nem sessão de aparelho. Conectar valida Phone Number ID + token.
- A Cloud API oficial não oferece o envio ao grupo interno. A transferência
  para humano continua marcando a conversa, mas o extra "avisar a equipe no grupo"
  só funciona com Evolution — com as duas conexões, o aviso sai pelo grupo do
  QR mesmo quando o contato falou pela Meta.
- Texto livre obedece à janela de atendimento aberta pelo cliente. Fora dela a
  Meta exige template aprovado; follow-ups e lembretes em texto livre podem ser
  recusados. A tela avisa isso sem fingir paridade que a própria Meta não oferece.
  Para consultas diretas do Clinicorp, Meta usa template aprovado. QR sem
  histórico só pela opção específica da conta, com categoria por ID e
  declaração da clínica (revisão de 09/10 abaixo). Nenhum desses caminhos
  troca o canal conhecido do paciente. Ver
  [ADR-005](../../../docs/decisions/ADR-005-agenda-clinicorp.md).
- Desconectar no fechai é local: não desregistra o telefone do WABA. O webhook
  passa a ignorar a linha e as credenciais ficam preservadas para reconexão.

## Webhook Evolution: por instância, nunca global

O webhook do fechai (`api/webhooks/whatsapp`) **recusa com 401 tudo que não trouxer
o header `x-webhook-secret`** — identificador de instância é identificador, não
credencial. O webhook **global** da Evolution (`WEBHOOK_GLOBAL_*` no compose)
**não sabe mandar header nenhum**: o tipo dela só tem URL, ENABLED e
WEBHOOK_BY_EVENTS; `headers` existe apenas na configuração **por instância**.

Ligar o global, portanto, é o pior dos mundos: o número aparece conectado na
tela e **nenhuma mensagem entra**, porque cada evento toma 401 — e 401 está na
lista de status que a Evolution considera definitivos (`400, 401, 403, 404,
422`), então ela **descarta** em vez de reentregar. Não há fila para recuperar
depois. Foi exatamente esse o sintoma de "0 mensagens recebidas nos últimos 7
dias" com o WhatsApp conectado.

Por isso o compose mantém `WEBHOOK_GLOBAL_ENABLED: "false"` fixo e **quem
configura o webhook é o app**:

- `createInstance()` manda o bloco `webhook` no próprio `/instance/create` —
  instância nasce entregando.
- `ensureWebhook(externalId)` (`POST /webhook/set/{instance}`) reaponta uma
  instância existente. `connectWhatsapp()` a chama a cada conexão (idempotente,
  e **não derruba a conexão se falhar** — o número conectado é o que o cliente
  veio buscar).
- `npm run whatsapp:webhooks` conserta em lote quem já está conectado e não tem
  motivo para clicar em "Conectar" de novo.
- O worker faz a mesma garantia continuamente: a cada minuto lê
  `/webhook/find/{instance}` e só reaplica com `/webhook/set/{instance}` quando
  URL, eventos ou header secreto divergirem. Isso cobre inclusive restart do
  container que preserve a sessão, mas perca a configuração de entrega.

Precisa de `EVOLUTION_WEBHOOK_URL` (a URL pública do `/api/webhooks/whatsapp`) e
`WHATSAPP_WEBHOOK_SECRET` no `.env` do **app**. Sem um dos dois,
`webhookConfig()` devolve `null` e a instância é criada **sem** webhook — o
produto funciona, só não recebe — em vez de entregar sem o header e tomar 401 em
silêncio.

## Quem escreveu no grupo e o `#vincular` da equipe (CRM-05)

Em grupo, `fromPhone` é o id do grupo, não uma pessoa. O parser da Evolution
põe quem escreveu em `groupSender`: `phone` quando `key.participant`,
`key.participantAlt` ou `key.participantPn` trazem `@s.whatsapp.net`, e `lid`
quando o WhatsApp endereça a pessoa por `@lid`. Num chat privado endereçado
por `@lid`, o telefone continua vindo do JID alternativo e o LID vai em
`contactLid`. Telefone nunca é inventado a partir de um LID.

`processIncomingWhatsapp` trata a mensagem `#vincular CÓDIGO` (só QR, nunca
`fromMe`) **antes** de "ignorar grupos" e antes de abrir conversa:
`handleTeamLinkCommand` confirma o WhatsApp de quem é da equipe e devolve
`handled`, e o comando nunca vira lead nem turno do agente. A regra de ignorar
grupos é sobre o agente responder em grupo, não sobre ler um comando da
equipe. A resposta sai só no grupo; no privado o Fechai fica calado, porque o
eco `fromMe` de uma resposta privada abriria cadastro e conversa para o número
da pessoa. Qualquer mensagem de grupo que traga número e LID juntos ensina o
LID (`learnTeamMemberLid`, uma consulta por chave única, nunca lança). Regras
em [`crm/team-whatsapp.ts`](../crm/team-whatsapp.ts).

Logo depois, ainda antes de "ignorar grupos", vem o **grupo de transbordo**
(CRM-08, [`agent-engine/handoff-group.ts`](../agent-engine/handoff-group.ts)): se o grupo é o
escolhido na ação de transbordo de algum agente, ou já recebeu um aviso,
`handleHandoffGroupEvent` devolve `handled` e **nada** dele vira conversa,
cadastro, mensagem ou turno, nem com "ignorar grupos" desligado. Só são lidos
"assumo" (e variações) e 👍 ligados a um aviso, e "#ia". Para isso o parser da
Evolution entrega, só em grupo, `quotedMessageId`
(`extendedTextMessage.contextInfo.stanzaId`, ou `data.contextInfo` em algumas
versões) e `reactionTargetId` (`reactionMessage.key.id`). `sendGroupMessage`
aceita a mensagem citada (`quoted` da Evolution) para as respostas.

A **equipe respondendo pelo celular** da clínica (o `fromMe` privado que não é
eco da IA, de lembrete nem da pesquisa) é gravada com `Message.sentVia =
"phone"` e com o responsável da conversa em `sentByUserId` (null = humano não
identificado). Ela pausa a IA, leva o card para Em atendimento humano e fecha a
espera; se havia espera aberta, o grupo é perguntado "quem foi?" citando o
aviso (CRM-09, [`crm/phone-reply.ts`](../crm/phone-reply.ts)).

## O QR gira — e a sessão tem contador

Dois detalhes que, juntos, produzem "não foi possível conectar o dispositivo,
tente novamente mais tarde" **no celular**, com a tela do painel mostrando um
código de aparência perfeita:

1. **O WhatsApp troca o QR a cada ~20s** e invalida o anterior na hora. A
   Evolution não devolve a expiração, então `WhatsappConnect.tsx` conta sozinho
   (`QR_TTL_S`) — e, a cada poll, **substitui a imagem** pelo código que veio na
   resposta de `refreshWhatsappStatus()`. Ignorar esse `qrCode` (o que a tela
   fazia) é reexibir um código morto com o contador ainda correndo.
2. **A Evolution corta a sessão em `QRCODE_LIMIT` QRs gerados** (30 por padrão):
   manda `state: "refused"` e passa a recusar toda leitura. O contador só zera
   quando a própria Evolution encerra a sessão ao bater o limite (`no.connection`
   → `qrcode = { count: 0 }`); o pedido seguinte recebe código novo. Por isso
   `connectWhatsapp()` pede o código sem logout antes (logout de sessão fechada
   dá 400) e, se o código não vier, tenta mais uma vez (`qrWithRetry`).
   **Não apague a instância para zerar o contador:** `/instance/delete` apaga em
   cascata mensagens, conversas e contatos guardados na Evolution, de que
   dependem a recuperação de histórico e a origem do anúncio.
3. **Sessão aberta não é tocada (18/12/2026).** `connectWhatsapp()` lê o estado
   vivo (`getConnectionState`); aberta, devolve `connected` sem logout e sem
   `/instance/connect`. Sem resposta do provedor vale o banco, e conectado no
   banco vira "não gerei código novo". Um clique em "Conectar" com a sessão
   aberta já derrubou um número recém-conectado (401). Não há ação
   de "trocar": para mudar de número, desconecta-se o atual (`disconnectWhatsapp`)
   e conecta-se de novo. Nenhum caminho de gerar código faz logout.
4. **Erros em português.** A tela recebe frases (`QR_UNREACHABLE`,
   `QR_UNCONFIRMED`) e, quando a sessão anterior caiu por logout ou bloqueio,
   um aviso (`notice`). O detalhe técnico vai para o log.

## Bloqueio de número: comparar é o problema, não a lista

Guardar uma lista de telefones é fácil; **casar duas escritas do mesmo número**
é onde isso quebra. O dono digita `(11) 98765-4321` na tela e o WhatsApp
entrega `5511987654321` no `remoteJid` — e o mesmo aparelho ainda chega como
`551187654321` quando a origem não traz o nono dígito. Comparar string com
string daria o pior resultado possível: a tela listando "bloqueado" com o
agente respondendo normalmente, e ninguém desconfiando de um bloqueio que a
própria tela confirma.

Por isso tudo passa por `canonicalPhone()`: só dígitos, sem o `55` e **sem o
nono dígito** — DDD + 8 últimos. As três formas colidem de propósito. Número
estrangeiro passa inteiro: sem saber o país não dá para cortar sem risco de
bloquear outra pessoa. É a forma canônica que vai para a coluna
`WhatsappBlockedNumber.phone` (única por tenant), então a consulta do webhook é
um lookup por chave.

O campo da lista preserva todos os dígitos digitados, inclusive quando alguém
cola `+55 11 ...` ou `5511...`. A máscara de telefone do cadastro corta em 11
dígitos e não serve para esta entrada: ela já fez a tela confirmar bloqueios
com o número truncado. Linhas antigas truncadas não podem ser reparadas sem o
dígito perdido; precisam ser removidas e cadastradas outra vez. A lista avisa
quando encontra a forma brasileira truncada mais comum.

Na Evolution, `remoteJid` pode ser um identificador `@lid`, que **não é o
telefone**. O parser usa `remoteJidAlt` e, em mensagem recebida, `senderPn`
quando carregam um JID telefônico. Sem telefone confiável, descarta o evento; extrair os
dígitos do LID faria o bloqueio falhar e ainda criaria um contato incorreto.

Tabela e não coluna Json no Tenant porque isso roda **a cada mensagem que
entra**; e não uma flag no `Lead` porque o caso comum é bloquear quem ainda
**não** escreveu (o ex-fornecedor, o número de spam que já incomodou o
vizinho) — esperar virar lead chegaria sempre tarde.

No webhook a checagem vem **antes** de tudo que custa ou grava: download e
transcrição de áudio, lead, conversa, turno de LLM. Um bloqueado que
continuasse aparecendo em Conversas e queimando cota seria um bloqueio de
mentira. Vale também para `isFromMe` — o dono respondendo à mão num chat
bloqueado não pode ressuscitar a conversa que o bloqueio existe para não ter.
Grupo não passa por aqui: tem dono próprio (`whatsappIgnoreGroups`) e JID de
grupo não é telefone.

As duas saídas automáticas do worker (follow-up e lembretes) também consultam
a lista. Respostas enviadas manualmente por um atendente seguem sob controle
dele em Conversas.

Duas regras que os testes travam:

- **Ignorar é silêncio total.** Nada é respondido — nem um "não posso falar".
  Um aviso automático transformaria o bloqueio num convite a insistir.
- **Falha na consulta.** Com `LGPD_SUPPRESSION_KEY` configurada, uma falha de
  leitura suspende o contato. Sem a chave, a consulta de bloqueio manual mantém
  o comportamento anterior em caso de indisponibilidade. Se a verificação da
  marca de supressão falhar, o contato fica bloqueado também nesse caso.

Depois da eliminação, a preferência de não receber contato e os bloqueios
anteriores ficam em `WhatsappBlockedNumber` como HMAC do número canônico
por conta, com prefixo reservado `lgpd:v1:`. A marca de controle da conta
detecta a troca da chave. Essas linhas ficam fora da listagem, do limite de
200 números, do desbloqueio manual e da exportação administrativa. A conferência
também cobre criação de contatos, disparos e recuperação de histórico.
[Eliminação do titular](../../../docs/plataforma/privacidade/eliminacao-titular.md)
· [Chaves e restauração](../../../docs/ROTACAO_DE_CHAVES.md)


## Verbos HTTP da Evolution v2

Cada rota tem o seu, e errar o verbo devolve um **404 genérico do Express** que
parece "instância não existe" — foi o que produzia `Evolution logout falhou
(404)` na tela. As que usamos:

| rota | verbo |
| --- | --- |
| `/instance/create` | POST |
| `/instance/connect/{id}` | GET |
| `/instance/logout/{id}` | **DELETE** |
| `/message/sendText/{id}`, `/message/sendWhatsAppAudio/{id}` | POST |
| `/chat/getBase64FromMediaMessage/{id}` | POST |
| `/group/fetchAllGroups/{id}?getParticipants=false` | GET |
| `/webhook/set/{id}` | POST |
| `/instance/connectionState/{id}` | GET |

## Status conectado é uma PERGUNTA, não uma lembrança

`WhatsappInstance.status` era gravado no momento da conexão e nunca mais
revisitado. Quando a sessão morria, ninguém reescrevia o campo: o painel seguia
mostrando "Seu número está atendendo · conectado" por dias, o cliente achava que
estava sendo atendido e os leads caíam no vácuo. Um incidente real só foi
descoberto porque um humano estranhou o silêncio — **horas** depois, com
mensagens perdidas (a Evolution nem chegou a recebê-las: não há o que
reprocessar).

`health.ts` conserta isso em duas frentes, e **as duas são necessárias**:

1. **Estado no provedor** (`getConnectionState`) — pega a sessão derrubada, que
   é o caso comum, e sincroniza o campo do banco.
2. **Silêncio** (`Conversation.lastInboundAt`) — pega o caso que o estado não
   pega. No incidente, a Evolution respondeu `state: "open"` enquanto o
   `logout` da mesma instância, no mesmo segundo, devolvia `"Connection
   Closed"`. **O provedor mente**; o fluxo de mensagens, não. Número
   "conectado" mudo há 6h+ em horário comercial é suspeito até prova em
   contrário.

Três cuidados que o código protege (e os testes travam):

- **`reachable: false` nunca vira alerta.** Evolution fora do ar é problema
  nosso — avisar "seu número caiu" nesse caso é mentir para o cliente e ainda
  provocar uma reconexão desnecessária.
- **Alarme falso corrói o alerta verdadeiro.** Por isso o silêncio só conta em
  horário comercial, com folga de 6h, e há cooldown de 12h por conta
  (`Tenant.whatsappHealthAlertAt`) — sem ele, cada varredura do worker mandaria
  outro e-mail até alguém reconectar.
- **`getConnectionState` nunca gera QR.** `getQrCode` chama
  `/instance/connect`, que **cria um QR a cada chamada** e gasta o
  `QRCODE_LIMIT` (30); usá-lo para monitorar em laço deixaria a instância
  `refused`, recusando a leitura justamente quando alguém fosse religar.

A varredura roda no worker (`workers/follow-up-worker`), junto com follow-up e
lembretes: precisa acontecer mesmo quando **ninguém abre o painel** — o modo de
falha que ela existe para pegar é exatamente o silêncio que ninguém vê.

Com as duas conexões, cada **linha** é checada com o próprio provedor
(`checkTenantWhatsapp(tenantId, now, provider)`), e três regras evitam alarme
falso ou desfazer decisão de gente:

- **O silêncio é sinal só da Evolution.** O "aberto que não recebe" é falha da
  sessão dela; a Cloud API não tem sessão para morrer em silêncio, e a Meta
  costuma servir aos Disparos e passar dias sem receber. E o silêncio do QR é
  medido só entre as conversas que **não** falam pela Meta.
- **Meta desconectada não é religada pelo monitor.** Desconectar é local e o token
  segue válido; perguntar à Meta e sincronizar colocaria de volta no ar o que
  alguém desligou. A Meta só desce para `disconnected` aqui, nunca sobe.
- **Meta de conta sem a liberação do admin não é consultada.**
- **QR desligado pelo admin não é consultado, religado nem avisado.** Ver a seção
  abaixo.

## Contingência do QR

O [plano do plantão](../../../docs/CONTINGENCIA-WHATSAPP.md) reúne preparação, prazos, variáveis e ensaio.

- `qr-disconnect.ts` normaliza os sinais de sessão. O webhook autenticado `connection.update` grava o motivo e a hora em `WhatsappInstance`. O monitor confirma a queda em `connectionState`, usa o sinal recente ou os detalhes de `fetchInstances` da mesma linha e preserva o telefone conhecido quando a instância desaparece. O motivo de uma sessão fechada há mais de cinco minutos perde validade. HTTP 401/403 da API deixa o diagnóstico indeterminado.
- `WhatsappIncident.kind` distingue `banido` (403 da sessão ou sinal explícito, conferir no aparelho), `logout` (401 ou sessão removida), `sumiu` (404 sem motivo específico) e `desconectado`. Na transição do QR, a atualização condicional de `connected` e a abertura do incidente compartilham uma transação. A volta de outra unidade não encerra essa queda.
- `qr-alerts.ts` reserva o aviso por um minuto e registra o aceite de cada destino separadamente. A fila repete o que falhou enquanto a queda continua sem reconhecimento. Após 30 minutos passa aos destinos de escalonamento. O cooldown do cliente não interfere. O aceite externo e a gravação local são operações distintas. Uma falha entre elas pode repetir um aviso.
- `qr-limit.ts` reserva uma tentativa por telefone pareado antes do POST da Evolution. O script Lua usa o relógio do Redis, chave derivada do telefone e janelas móveis. Não identificar o aparelho ou perder o Redis bloqueia a iniciativa. Lembretes barrados antes do POST ficam `blocked`. Falhas ambíguas após o POST mantêm a regra de `unknown`.
- Os métodos normais do adapter incluem a cota para follow-up, lembrete, convite de satisfação, avisos, documentos e envio manual sem prova de entrada. Use `provider.reply` somente para responder a uma entrada do contato, inclusive áudio, mídia da resposta, pesquisa, pedido de parada ou pergunta pendente. A resposta manual exige prova do remetente e da instância para a isenção. A Meta mantém seu próprio fluxo.

### QR desligado pelo admin (`Tenant.evolutionWhatsappEnabled`)

O superadmin liga/desliga o WhatsApp por QR de cada conta em `/admin/clientes`
(`setTenantEvolutionWhatsappEnabled`). Ao contrário da Meta, **nasce ligado**.

- **Só bloqueia: a sessão do aparelho e a linha `WhatsappInstance` ficam como
  estão** (sem logout, sem apagar nada). Reativar volta na hora, sem novo QR. A
  linha segue `connected` no banco, então o bloqueio mora na **leitura**:
  `listWhatsappChannels` e `getWhatsappStatus` excluem a linha Evolution da conta
  desligada (`EVOLUTION_DISABLED_ROW`). Tudo que envia passa por elas, e a regra de
  sempre vale: **sem canal, o envio espera e nunca cai para a Meta**.
- **Entrada:** `processIncomingWhatsapp` devolve 200 `ignored` para a Evolution
  desligada (a sessão ainda entrega eventos; erro faria o provedor reentregar). A
  mensagem recebida nesse intervalo se perde — não há fila.
- **Monitor:** `scanWhatsappHealth` pula a linha, então não religa webhook, não
  sincroniza status, não manda e-mail e não abre `WhatsappIncident`. Ao desligar,
  a queda em aberto do QR é fechada (decisão do admin não é falha de
  disponibilidade do relatório mensal).
- **Cliente:** `connectWhatsapp`, `refreshWhatsappStatus` (gasta `QRCODE_LIMIT`) e
  `setWhatsappAgentReplies("evolution")` recusam; `disconnectWhatsapp` continua
  permitido. Em `/integracoes` só aparece o aviso "Desativado pelo administrador"
  (sem QR nem botão) para quem **já conectou** o QR; quem nunca conectou não vê o
  cartão. Sem Meta e com o QR desligado a tela não mostra os controles do
  atendimento (não há número).
- Ligar `clinicorpQrEnabled` é recusado com o QR desligado; o bloqueio do admin
  vence a exceção das confirmações.

`connectWhatsapp()` também consulta o estado vivo antes de decidir: instância
apagada no provedor (`exists: false`) é **recriada** em vez de receber um pedido
de QR que devolveria 404 — antes, o botão "Conectar" falhava justamente quando
era a única coisa que resolveria.

### Mensagens interativas e a pesquisa de satisfação

`IncomingMessage.replyId` carrega o id da opção escolhida numa lista/botão da Meta
(`interactive.list_reply` / `button_reply`, em `meta-events.ts`); o `text` leva o
título da opção, então o resto do fluxo a trata como mensagem comum. A Meta também
tem `sendRatingPrompt` (lista interativa de até 10 linhas, título ≤ 24 caracteres)
— opcional no contrato, só a Cloud API implementa; no QR (Evolution) não há botões
nem lista e a pergunta vai como texto numerado. Em `inbound/process-incoming.ts` o que a
pesquisa envia é reconhecido no ramo `fromMe` (`satisfaction/echo.ts`) para **não
pausar o agente**, e a resposta do contato é capturada antes do turno
(`satisfaction/capture.ts`). Ver `src/modules/satisfaction/README.md`.

## O que NÃO faz

- Não decide a resposta — isso é do `agent-engine` (orquestrador).
- Não persiste conversas/leads — quem grava é o orquestrador.
- `onMessageReceived` é feito via webhook (`api/webhooks/whatsapp`), não por polling.

### Mensagens temporárias na Evolution

O texto e o áudio podem chegar dentro de `ephemeralMessage.message`. O parser
abre esse envelope antes de ler o conteúdo, preservando a chave, o telefone e
`fromMe` do evento original. Não lê mensagens citadas nem transforma eventos de
configuração em conversa; envelopes vazios ou profundos demais são ignorados.
Isso vale também para conversas pausadas: a pausa impede a resposta da IA,
mas não o registro da mensagem recebida. Corrigir o parser não recupera eventos
antigos: a recuperação exige o registro original no provedor, com id e data,
sem recriar uma mensagem a partir de print ou disparar um novo turno de IA.

### Recuperação dos últimos 30 dias

`inbound/history-recovery.ts` agenda uma reconciliação da instância inteira, inclusive
contatos ausentes no painel. Só SUPERADMIN personificando uma conta ativa pode
iniciá-la em Integrações; cada leitura/action confere conta e liberação do QR.
`inbound/history-recovery-worker.ts` roda na fila independente `whatsapp-history-recovery`:
lotes pequenos, janela congelada de 30 × 24 h, cursor e lease no banco, retomada
após reinício. `evolution-history.ts` consulta `POST /chat/findMessages/{instance}`
com as duas bordas ISO, `page` e `offset`. Nunca requisita reenvio de mensagens.

Somente ids ausentes são inseridos, com `createdAt` original e `recoveredAt`.
Saídas de autoria desconhecida usam `sentBy: history` (nunca IA/humano presumido).
A recuperação não chama o webhook, IA, transcrição, pesquisa, aviso ou envio,
nem altera pausa, prioridade, etapa de follow-up, `lastInboundAt` ou canal já
definido. Conversa nova fica pausada, para revisão humana antes de automatizar.
Contatos novos nascem com a data mais antiga encontrada. Conversas existentes
mantêm seus dados operacionais; só o histórico é completado. Bloqueados, testes,
grupos e mensagens de pesquisa já identificadas ficam fora. Telefone ambíguo não
é unido por palpite. Criação compartilha lock por conta/telefone com a entrada
ao vivo. O banco único de ids de WhatsApp resolve a disputa com o webhook.

O resultado distingue já existentes, recuperadas, fora da janela, sem telefone,
conteúdo não suportado e mídia sem arquivo. Áudio vira `[Áudio]` sem transcrição
fabricada; anexos reconhecidos têm legenda/marcador, sem prometer arquivo salvo.
Mudança de total ou páginas incompletas não vira sucesso. Cada registro da origem
é contado uma vez em `WhatsappHistoryRecoveryItem`; no fim, o total único precisa
fechar com o anunciado pela Evolution. A fonte pode já ter apagado mensagens:
concluir a varredura comprova apenas o que ela ainda conserva, não o WhatsApp todo.
Schema novo exige `db push` + `generate` em web e worker.


## Confirmações QR autorizadas e recibos (09/10/2026)

A exceção de primeiro contato é somente confirmação de consulta do Clinicorp,
com `clinicorpQrEnabled` explícito, categorias por ID e declaração da clínica
salva. Regras e limites em `scheduling/README.md`. Não troca canal Meta → QR,
não inventa entrada do paciente e não inicia follow-up comercial.

Evolution agora assina `MESSAGES_UPDATE`; o monitor `ensureWebhook` repara essa
inscrição. `reminder-receipts.ts` normaliza ACKs; a rota autentica o segredo e
resolve tenant pela instância Evolution. Meta usa assinatura HMAC e phone ID.
`ReminderReceipt` guarda callback antecipado; `ReminderDispatch` só mostra
entregue/lido com recibo. Timeout ou ausência de ID = desconhecido, sem repetição.

### Termos antes de ativar confirmações pela Evolution

A opção específica de confirmações QR exige modal com riscos, checkbox e nome
do responsável. A prova (`clinicorpQrRiskAcceptance`) guarda usuário/data do
servidor e texto/versão; o parser desliga flags sem prova válida. Cancelar não
ativa; reativar pede novo aceite. Não muda as regras de canal e não libera
Disparos/follow-up. Consentimento e deduplicação não eliminam bloqueio: Evolution
por QR não utiliza a API oficial da Meta. API oficial também exige suas políticas.
