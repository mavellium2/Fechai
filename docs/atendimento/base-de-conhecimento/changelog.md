# Base de conhecimento — Histórico

### 2026-12-18 — Motivo de cada arquivo recusado

- **Arquivos** `src/modules/knowledge-base/file-messages.ts`, `addDocument`, `upload-batch.ts`, `next.config.ts`.
- **Razão** Um PDF com mais de 10 MB falhou no passo a passo do onboarding e a tela disse só "Não foi possível enviar. Tente novamente.". O arquivo chegava cortado por causa do limite de 10 MB do proxy.
- **Impacto** O envio aceita até 50 MB por arquivo. A tela diz o motivo de cada recusa: arquivo grande demais, PDF com senha, PDF corrompido, PDF escaneado, arquivo sem texto, falha ao salvar ou conexão que caiu. O detalhe técnico vai só para o log.

### 2026-11-23 — Documentação por funcionalidade

- **Arquivos** Esta pasta.
- **Razão** Reunir o editor de documentos e o repositório de busca.
- **Impacto** Ingestão, busca, edição e publicação têm entradas específicas.

### 2026-10-27 — Rascunho aplicado ao sandbox

- **Arquivos** `KnowledgeWorkspace`, sandbox e `publishDocumentDraft`.
- **Impacto** Permite refazer a última pergunta com a revisão local e publicar de forma condicional. [Registro da versão](../../../src/app/(dashboard)/agentes/README.md)
