# Instagram: guardas contra `ig:` tratado como telefone

`Lead.phone = "ig:<IGSID>"` não é número de WhatsApp. Helpers: `NOT_INSTAGRAM_PHONE`, `canSendWhatsApp` e `instagramHandleLabel` em `src/lib/contact-channel.ts`; `isInstagramPhone` em `src/modules/instagram/identity.ts`. Testes: `tests/instagram-guardas.test.ts`.

## Seleções e envios (arquivo → o que foi feito)

| Arquivo | Decisão |
| --- | --- |
| `workers/follow-up-worker/scan.ts` | Follow-up em esteira: `lead.phone: NOT_INSTAGRAM_PHONE` no `where`. |
| `workers/follow-up-worker/reminders.ts` | Lembretes: filtro no `where` da busca e na releitura antes do envio. |
| `workers/follow-up-worker/clinicorp-reminders.ts` | Sem mudança: o telefone vem do Clinicorp (só dígitos), nunca de `Lead.phone`. |
| `workers/follow-up-worker/satisfaction.ts` | Filtro no `where` e `viaInstagram` no candidato. |
| `src/modules/satisfaction/eligibility.ts` | `viaInstagram` → `no_channel`. Instagram fica fora da satisfação. |
| `src/modules/satisfaction/send.ts` | Barra `ig:` (inclusive envio de teste) com `skipped`. |
| `src/modules/satisfaction/capture.ts` | Sem mudança: só responde a pesquisa já enviada por WhatsApp. |
| `src/modules/crm/birthday-delivery.ts` | `normalizeBroadcastPhone` rejeita `ig:` e o contato é ignorado. Origem `instagram` não conta como histórico de WhatsApp. |
| `src/modules/broadcasts/contact-search.ts` | Seleção de contatos do Disparo exclui `ig:`. |
| `src/modules/broadcasts/{contacts,phone,send,retry}.ts` | Sem mudança: planilha, colagem e envio passam por `normalizeBroadcastPhone`, que só aceita número com DDI. |
| `src/modules/knowledge-gaps/resume.ts` | Retomada pula `ig:` (nota "só vale para o WhatsApp") e não escolhe canal. |
| `src/modules/knowledge-gaps/group.ts` | Sem mudança: só números internos da equipe. |
| `src/modules/knowledge-gaps/mask.ts` | `maskPhone(ig:)` → "contato do Instagram". |
| `src/modules/signup/follow-up.ts` | Sem mudança: rascunho de cadastro, não é `Lead`. |
| `src/modules/whatsapp/button-reply.ts`, `send-agent-reply.ts`, `process-incoming.ts` | Sem mudança: só no caminho de entrada do WhatsApp. |
| `src/modules/whatsapp/instances.ts`, `embedded-signup.ts` | Marcação das conversas antigas com o canal de WhatsApp exclui `web:` e `ig:`. |
| `src/modules/crm/whatsapp-reply.ts` | Sem mudança: exige prova de mensagem recebida por WhatsApp; `ig:` cai em `no_inbound`. |
| `src/modules/agent-engine/recover-pending.ts` | `ig:` → `none`, como `web:` e `sandbox:`. |
| `src/modules/agent-engine/handoff.ts` | Aviso do grupo mostra "Instagram (Direct, sem telefone)". |
| `src/modules/bitrix/{worker,mirror}.ts` | Varredura exclui `ig:`; `phoneOf` recusa com mensagem clara. |
| `src/modules/crm/trail.ts` | `maskPhone(ig:)` → `null`. |
| `src/modules/crm/board.ts`, `src/modules/opportunities/board.ts` | Cartão mostra "Instagram" no lugar de "•••• 1234". |
| `src/app/(dashboard)/contatos/actions.ts` | `sendMessageToContact`: para `ig:` não resolve número de WhatsApp; usa a conversa do lead, confere a janela de 24 h e chama `sendManualReply`. |

## Exibição

- `phoneLabel(phone, name?)`: `ig:` → "@usuario" (se o nome do lead tem formato de usuário) ou "Instagram". `waLink` devolve `null`. `isSyntheticPhone(ig:)` é verdadeiro, então `{{numero}}` não entra no prompt.
- Telas: Contatos (lista, ficha, dados), Conversas (cabeçalho, painéis), CRM, Campanhas. Ficha sem botão de copiar telefone e com o rótulo "Canal".
- `SendMessageDialog`: não exige WhatsApp conectado para `ig:`, mostra o aviso da janela e desabilita o envio fora dela.
- Origem: `instagram` já tem o rótulo "Instagram" em `src/modules/crm/lead-origin.ts`.

## Pendências e dúvidas

- Busca por dígitos no CRM e em Contatos ainda pode achar um `ig:` pelo número do IGSID (inofensivo: só aparece como "Instagram").
- `Conversation.whatsappProvider` deve ficar `null` nas conversas do Instagram (o motor decide); a satisfação depende disso e do filtro por telefone.
