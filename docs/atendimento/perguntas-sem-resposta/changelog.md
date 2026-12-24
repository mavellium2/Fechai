# Perguntas sem resposta — Histórico

### 2026-12-24 — Tela da Mavellium por empresa

- **Arquivos** `/admin/perguntas`, `knowledge-gaps/accounts.ts`, `GapCard` e `components/ui/disclosure.tsx`.
- **Razão** A tela era uma tabela de configuração, com as filas vazias na frente e as perguntas escondidas.
- **Impacto** A tela segue o mesmo padrão de lista e detalhe dos agentes. A fila mascarada aparece para toda conta, como o contrato já previa. Quem pode responder não mudou.

### 2026-11-23 — Documentação por funcionalidade

- **Arquivos** Esta pasta.
- **Razão** Documentar em conjunto a operação em cada rota, a autorização e a máscara.
- **Impacto** Fila da conta e configuração administrativa ficam no mesmo guia de referência.

### 2026-09-28 — Fila de conhecimento

- **Arquivos** `knowledge-gaps`, `/perguntas`, `/admin/perguntas` e varredura de avisos.
- **Impacto** Perguntas registradas entram na fila. Respostas aprovadas alimentam a base e permitem uma retomada opcional. [Contrato do módulo](../../../src/modules/knowledge-gaps/README.md)
