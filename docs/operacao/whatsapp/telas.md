# WhatsApp — Telas

| Entrada | Comportamento |
|---|---|
| `/integracoes` | Catálogo de cartões por grupo (Mensagens, Agenda, Sistemas externos), com estado (Conectado, Desconectado, Atenção, Desativado) e botão Configurar ou Conectar. Faixa de alerta no topo quando o QR que já conectou caiu ou a Meta está configurada sem conexão. A visão geral olha a unidade principal. Os links antigos `?aba=canais` e `?unidade=` redirecionam a `/integracoes/whatsapp`. |
| `/integracoes/whatsapp` | Faixa de resumo no topo (`WhatsappSummary`, regra em `whatsapp-summary.ts`): estado em uma frase, interruptor do agente e botões para os cartões com problema (`#whatsapp-qr`, `#whatsapp-meta`). Os cartões trazem o nome da unidade quando há mais de uma. `WhatsappConnect` gerencia QR e status. `MetaWhatsappConnect` e `MetaEmbeddedSignup` gerenciam a API oficial quando liberada. Cada conexão tem seu próprio desligamento. |
| Controles da conta | `AttendanceControls` gerencia atendimento e grupos. Os números bloqueados ficam em `/configuracoes` (`WhatsappBlocklist`), porque valem para a conta inteira: todos os agentes, QR e Meta. A Meta oferece a opção de manter o número só para Disparos. |
| QR desativado | A conta com conexão anterior recebe o aviso de desativação, sem QR nem botão. Conta que nunca conectou fica sem o card correspondente. |
| Recuperação do histórico | `WhatsappHistoryRecovery` aparece na conta ativa personificada pelo superadmin quando há QR liberado e instância. |
| `/admin/clientes` | O superadmin libera cada provedor e vê as quedas de QR abertas, inclusive quando outra linha atende. **Assumir incidente** registra o reconhecimento. |

Links antigos de `/whatsapp` levam às Integrações. [Página de integrações](../../../src/app/(dashboard)/integracoes/page.tsx) · [Cadastro da Meta](META_COEXISTENCIA.md)
