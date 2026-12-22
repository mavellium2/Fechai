# WhatsApp — Histórico

### 2026-12-22 — Cartão da API oficial da Meta mais simples

- A conexão guiada pela Meta ganhou destaque como caminho principal. Token, Phone Number ID, WABA ID e App Secret ficam em "Prefiro configurar manualmente", que abre sozinho se a conexão guiada não estiver habilitada ou se já existem credenciais manuais com a conta desconectada.
- Webhook e verify token foram para "Dados técnicos", recolhido. Conectado, o cartão mostra só o número, desde quando (se informado) e se o agente responde; reconectar, dados técnicos, chave do agente e desconectar ficam em "Gerenciar". Desconectar mantém a confirmação.
- A regra da API oficial virou nota compacta, com o mesmo conteúdo. Decisões em `src/modules/whatsapp/meta-connect-view.ts`.

### 2026-12-18 — QR não derruba sessão aberta

- Gerar o código com o número conectado não desloga nem reinicia a sessão. Trocar o número virou ação própria, com confirmação.
- O código é pedido sem desconectar antes. Se a Evolution acabou de bater o limite de 30 códigos, o pedido é repetido uma vez. A instância não é apagada, porque isso apagaria o histórico guardado na Evolution. Os erros da tela dizem o que aconteceu, sem código técnico. [Contrato](../../../src/modules/whatsapp/README.md#o-qr-gira--e-a-sessão-tem-contador)

### 2026-12-17 — Contingência do QR

- O monitor identifica a causa por linha, avisa o plantão por canal interno e e-mail e escalona após 30 minutos sem reconhecimento. O superadmin assume em Clientes. [Plano e ensaio](../../CONTINGENCIA-WHATSAPP.md)
- A Evolution passou a limitar as iniciativas por aparelho em janelas de 60 segundos e 24 horas. As respostas ao contato usam um caminho separado. [Contrato](../../../src/modules/whatsapp/README.md#contingência-do-qr)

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
