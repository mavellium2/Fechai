# Oportunidades e funis

Etapas 1 e 3 da [spec](../../../docs/SDD/contatos-oportunidades.md), conforme o [plano](../../../docs/SDD/contatos-oportunidades-plano.md). Existem o modelo, os funis padrão e a migração por conta, feita pelo SuperAdmin. **O painel do cliente ainda não mostra oportunidades** (etapa 4).

## Modelo

| Peça | O que guarda |
| --- | --- |
| `Opportunity` | Um negócio com o contato (`Lead`). Um contato pode ter várias. O funil é o da etapa. |
| `Pipeline.kind` | `first_visit`, `treatment`, `follow_up`, `reactivation` ou `custom`. Null é o quadro atual (`default`). |
| `PipelineStage.outcome` | `open`, `won` ou `lost`. Nas telas da clínica esses termos não aparecem. |
| `PipelineStage.systemKey` | Identidade da etapa padrão, que continua valendo se o nome mudar. |
| `PipelineStage.deadlineDays` | Prazo na etapa. Sem valor padrão. |
| `Conversation.closedAt` | Atendimento encerrado, usado pela [Fila de atendimento](../../../docs/atendimento/conversas/telas.md). |

## Funis padrão

[`funnels.ts`](funnels.ts) cria os quatro funis de clínica odontológica (nicho `odontologia` ou não informado). `ensureDefaultFunnels` só cria o funil que falta: etapas renomeadas, reordenadas ou arquivadas pela conta são mantidas.

## Migração do CRM atual

Na ficha do cliente (**Acessos → Funis de oportunidades**), o SuperAdmin usa **Simular** (só lê e mostra a contagem por etapa), **Aplicar migração** e **Desfazer**. Exige CRM liberado e nicho odontologia ou não informado. [`migration.ts`](migration.ts) · [regras](migration-map.ts)

| Etapa no CRM | Coluna em Primeira avaliação |
| --- | --- |
| Novo lead | Novo interesse |
| Atendimento IA, Aguardando humano, Em atendimento humano | Em conversa |
| Agendado | Avaliação agendada; **Faltou** se a última consulta passada foi falta e não há outra marcada |
| Compareceu | Compareceu |
| Fechado | Vai iniciar tratamento |
| Perdido | Retomar depois, com o motivo convertido e o rótulo original na observação |
| Personalizada | A coluna de mesmo nome; sem ela, uma coluna extra no fim |

- Entram os leads do quadro (sem teste). Contato marcado como fora do perfil que não chegou a agendar fica de fora.
- Lead, etapa, conversa, trilha e relatórios não mudam. **Desfazer** apaga as oportunidades migradas e os funis que ficarem vazios.
- Cada lead tem no máximo uma oportunidade migrada (`externalProvider = "crm"`, `externalId` = id do lead). Rodar de novo realinha com o quadro, que continua sendo o usado. **Quando a etapa 4 passar a editar oportunidades, a conta que usar o CRM novo não pode mais ser realinhada.**
- Sem responsável e sem data de próximo contato: entram nas etapas 5 e 6.
- `Tenant.funnelsMigratedAt` marca a conta migrada.

## Invariantes

- O quadro atual do CRM segue no pipeline `default`. Etapas de oportunidade têm `kind: null`, e `setLeadStage` recusa colocá-las em `Lead.stageId`.
- Etapa `lost` ("Retomar depois", "Tratamento pausado") vai exigir motivo e data do próximo contato. A regra entra com o serviço que move oportunidades (etapas 3 e 4).
- `externalProvider` + `externalId` são o ponto de entrada do sistema de gestão da clínica; não há integração gravando neles.
- Lead com oportunidade não é excluído pelo quadro.
