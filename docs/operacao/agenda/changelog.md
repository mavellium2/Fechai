# Agenda — Histórico

### 2026-12-08 — Confirmação pela Meta para quem nunca respondeu no QR

- Paciente com conversa no QR que nunca respondeu (só disparos ou histórico recuperado) recebia o aviso "Conecte o canal do paciente" e ficava sem confirmação. Agora recebe o template da Meta, como paciente novo. Quem já respondeu pelo QR continua no QR, e o QR segue sem fazer primeiro contato. [Contrato de envio](../../../src/modules/scheduling/README.md#lembretes-das-consultas-do-clinicorp)

### 2026-12-04 — Lembrete por profissional do Clinicorp

- Em **Agentes › Agendar horário › Lembretes**, configure o dia da consulta, a hora de envio na véspera, os tipos incluídos ou excluídos e os profissionais. A regra começa desligada.
- Para o WhatsApp oficial, selecione um modelo aprovado e associe as variáveis ao profissional da consulta e ao horário. O vínculo vem do Clinicorp, inclusive em agendamentos espelhados. [Contrato de envio](../../../src/modules/scheduling/README.md#lembretes-das-consultas-do-clinicorp)

### 2026-12-02 — Escopo da confirmação manual

- A confirmação lê os lembretes da conta da sessão e mantém o horário e o recorte de unidades até a conferência que precede o envio. Templates da Meta saem pelo número da conversa.

### 2026-11-23 — Guia por funcionalidade

- Organizada a referência da agenda local, das telas e dos lembretes por consulta.

### 2026-10-24 — Simulação no chat de teste

- Marcar, remarcar e cancelar no chat de teste passaram a simular a escrita com `dryRun`.

### 2026-10-09 — Confirmações no Clinicorp

- Confirmações com controle por horário, recibos, registro manual e aceite para a modalidade QR.

### 2026-09-28 — Agenda ao vivo com Clinicorp

- Consultas externas passaram a aparecer no calendário, com deduplicação, pulso mensal e lembretes próprios.

[Histórico do projeto](../../projeto/CHANGELOG.md) · [ADR da agenda Clinicorp](../../decisions/ADR-005-agenda-clinicorp.md)
