# WhatsApp — Histórico

### 2026-12-11 — Preferências após eliminação

- A eliminação preserva o pedido de não receber contato com uma marca por conta. O webhook, a importação de histórico e os envios verificam também as variantes com e sem o nono dígito. [Regras da lista de bloqueio](../../../src/modules/whatsapp/README.md)

### 2026-11-24 — Remetente do grupo e `#vincular`

- O parser da Evolution informa quem escreveu no grupo (`groupSender`, número e LID) e o LID de conversas privadas (`contactLid`).
- O webhook trata `#vincular CÓDIGO` antes de "ignorar grupos", sem abrir conversa, e aprende o LID de quem é da equipe (CRM-05).

### 2026-11-23 — Guia por funcionalidade

- Organizada a referência de conexão, roteamento de conversas, incidentes e ações administrativas.

### 2026-10-26 — Histórico e mensagens temporárias

- Adicionada recuperação administrativa dos últimos 30 dias disponíveis na Evolution.

### 2026-09-29 — Evolution e Meta simultâneas

- Separadas as conexões por provedor. O canal registrado na conversa passou a orientar os envios.

[Histórico do projeto](../../projeto/CHANGELOG.md) · [Operação da coexistência Meta](META_COEXISTENCIA.md) · [Incidente Evolution](../../incidentes/2026-09-21-indisponibilidade-whatsapp-evolution.md)
