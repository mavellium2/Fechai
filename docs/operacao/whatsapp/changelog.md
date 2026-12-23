# WhatsApp — Histórico

## 2026-12-22 — Vários números por QR code

- `WhatsappInstance` ganhou `slot` (posição do número na unidade) e `label` (nome opcional). A unicidade passou a `[tenantId, provider, unitId, slot]`; a Meta fica sempre no `slot` 0. O índice novo nasce em `prisma/manual/010-whatsapp-numeros.sql`, antes do `db push`.
- A instância na Evolution do `slot` > 0 se chama `<instância da unidade>_n<slot>`; o número de sempre mantém o nome e não pede QR novo.
- `/integracoes/whatsapp` mostra um cartão por número (QR, estado, Trocar, Desconectar) e o botão "Adicionar número", sujeito ao limite do plano (`maxWhatsappNumbers`). As conversas continuam saindo pelo número em que o cliente escreveu (`whatsappInstanceId`).
- A ação "Trocar número" saiu (`replaceWhatsappNumber`): era Desconectar + conectar de novo e a única que derrubava uma sessão aberta. A tela ficou com Verificar e Desconectar.
- "Grupos ignorados" passou a ser regra do número (`WhatsappInstance.ignoreGroups`, vazio herda `Tenant.whatsappIgnoreGroups`); o filtro em `incoming-gate.ts` lê primeiro o número. O cartão lateral virou "Regras do número", com seletor quando há vários. O interruptor geral do agente saiu dessas telas (continua em Agentes); a pausa por número é o ícone de cada linha.
- Avisos internos da conta (grupo de transbordo, comandos da equipe) seguem usando o primeiro número conectado (`slot` mais baixo).

## 2026-12-22 — QR code e API oficial em páginas separadas

`/integracoes/whatsapp` trata só do QR code; a API oficial da Meta passou para `/integracoes/whatsapp-oficial`, cada uma com guia próprio, resumo e as regras da conta. As páginas de integração terminam com "Integrações relacionadas". Links de Disparos e de lembretes de aniversário apontam para a página oficial.

### 2026-12-22 — Regras da conta e interruptor do agente

- O bloco "Atendimento" virou "Regras da conta": cada regra tem título, uma linha com o efeito concreto e interruptor com resposta imediata (volta ao valor anterior se falhar), e o resultado aparece como aviso na tela. Com as duas conexões, diz que vale para todos os números.
- Novo `AgentStatusToggle` ("Agente respondendo" / "Agente pausado") usa a mesma ação e a mesma permissão de pausar o agente.

### 2026-12-22 — Tela do WhatsApp mais clara

- `/integracoes/whatsapp` ganhou uma faixa de resumo no topo: o estado em uma frase (quantos números respondem e as mensagens dos últimos 7 dias), o interruptor do agente e, quando algo caiu, um botão que leva ao cartão certo (`#whatsapp-qr`, `#whatsapp-meta`). A decisão da frase é função pura em `src/modules/integrations/whatsapp-summary.ts`.
- Cada cartão diz para que serve antes de qualquer ação, leva o nome da unidade no título quando a conta tem mais de uma e pesa menos quando está conectado. O título genérico "Conexão" saiu. Sem a Evolution configurada, o aviso orienta falar com o suporte, sem botão.

### 2026-12-22 — Integrações vira catálogo

- `/integracoes` passou a ser um catálogo de cartões (Mensagens, Agenda, Sistemas externos) com o estado de cada integração e uma faixa de alerta quando o QR que já conectou caiu ou a Meta está sem conexão. O WhatsApp (QR, Meta e regras da conta) fica em `/integracoes/whatsapp`.
- Os links `?aba=canais`, `?aba=calendarios`, `?aba=crm` e `?unidade=` redirecionam. A entrada duplicada em Configurações → Conexões saiu; sobra o item da barra lateral.

### 2026-12-22 — Cartão do QR: conectado recolhido e passos claros

- Conectado, o cartão mostra só o status e "conectado desde"; verificar, trocar de número e desconectar ficam em "Gerenciar" (a confirmação continua a mesma).
- Desconectado: passos curtos, aviso de que o código muda sozinho, indicação de carregamento ao gerar e botão "Tentar de novo" se falhar. Se o número caiu depois de conectado, o cartão explica e "Reconectar" é a ação principal. Só a apresentação mudou: geração e atualização do código seguem como antes.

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
