# Conversas — Histórico

### 2026-12-16 — Motivo da espera na fila

A fila destaca a conversa que o agente passou adiante por uma pergunta sem resposta. [Regra do prazo no CRM](../../painel/crm/domain.md#devolução-automática-para-a-ia)

### 2026-12-11 — Reprodução assinada e finalização da migração de áudio

Os novos áudios usam pastas com identificadores opacos. O painel e o suporte conferem a sessão em cada reprodução e assinam o acesso por cinco minutos. A migração verifica os domínios públicos e permite retomar a retirada dos originais e o purge até concluir as referências de mensagens e pesquisas. [Procedimento de migração](audio-privado.md#migrar-o-acervo-público-existente)

### 2026-12-09 — Cópia de áudios legados para a origem privada

O comando `audio:migrar-legado` inventaria referências de mensagens e pesquisas por conta. Nos modos de verificação e cópia, compara o SHA-256 nas origens autenticadas e registra contagens de pendências. [Procedimento de migração](audio-privado.md#migrar-o-acervo-público-existente)

### 2026-12-07 — Acesso privado aos áudios

O histórico de Conversas, os cards do CRM e a pesquisa de satisfação servem áudios pela rota autenticada do painel. O áudio novo usa uma Storage Zone sem Pull Zone. A leitura de formatos legados passa pela origem autenticada durante a migração. [Procedimento de publicação e migração](audio-privado.md)

### 2026-12-05 — Fila de atendimento

- **Arquivos** `conversas/fila/`, `conversas/ViewSwitch.tsx`, `conversas/actions.ts`, `modules/service-queue/`, `agent-engine/conversation.ts`, `crm/assignments.ts`, `crm/handoff-panel.ts`, `workers/follow-up-worker/scan.ts`.
- **Razão** Etapa 2 da [spec de contatos e oportunidades](../../SDD/contatos-oportunidades.md): quem atende é assunto da conversa, separado das etapas do CRM, e a equipe troca entre IA e pessoa em um clique.
- **Impacto** Nova visão **Fila** em Conversas, com **Assumir**, **Devolver para a IA** e **Encerrar** no card. Os botões de indicadores e prazos do transbordo saíram do topo do CRM e foram para a fila. `Conversation.closedAt` passa a ser usado; o evento `handoff.closed` entra na trilha. O worker precisa ser publicado junto.

### 2026-12-02 — Canal do envio manual por unidade

O envio de texto ou áudio pelo painel valida a unidade da conversa e limita a seleção do número ao recorte do membro.

### 2026-11-25 — Responsável, transferência e aviso no grupo

- **Arquivos** `actions.ts`, `ConversationThread.tsx`, `ConversationTransfer.tsx`, `page.tsx`, `crm/assignments.ts`, `crm/handoff-panel.ts`, `agent-engine/conversation.ts`.
- **Razão** O CRM-07 pede assumir, transferir e devolver também em Conversas, com o grupo sabendo de cada passo.
- **Impacto** Assumir define a responsável com ou sem CRM, responder pelo painel assume quando ninguém estava com a conversa, a faixa do topo mostra quem atende e permite transferir, e Resolver e Reativar agente avisam o grupo quando encerram um atendimento em curso.

### 2026-11-23 — Documentação por funcionalidade

- **Arquivos** Esta pasta.
- **Razão** Facilitar a consulta às ações da caixa de entrada.
- **Impacto** Lista, histórico, envio humano e contato ganham um ponto de entrada comum.

### 2026-10-27 — Conversas v1

- **Arquivos** `ConversationsWorkspace`, `ConversationThread` e `ContactPanel`.
- **Impacto** Layout contínuo com lista, histórico e contato, filtros na URL e busca local. [Registro da versão](../../../src/app/(dashboard)/conversas/README.md)
