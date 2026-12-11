# Oportunidades e funis

Etapas 1, 3, 4 e 5 da [spec](../../../docs/SDD/contatos-oportunidades.md), conforme o [plano](../../../docs/SDD/contatos-oportunidades-plano.md). Existem o modelo, os funis padrão, a migração por conta e o **CRM com funis**, ligado pelo SuperAdmin conta a conta.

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
| Atendimento IA | Atendimento com a IA |
| Aguardando humano | Aguardando a equipe |
| Em atendimento humano | Atendimento com a equipe |
| Agendado | Avaliação agendada; **Faltou** se a última consulta passada foi falta e não há outra marcada |
| Compareceu | Compareceu |
| Fechado | Vai iniciar tratamento |
| Perdido | Retomar depois, com o motivo convertido e o rótulo original na observação |
| Personalizada | A coluna de mesmo nome; sem ela, uma coluna extra no fim |

- Entram os leads do quadro (sem teste). Contato marcado como fora do perfil que não chegou a agendar fica de fora.
- Lead, etapa, conversa, trilha e relatórios não mudam. **Desfazer** apaga as oportunidades migradas e os funis que ficarem vazios.
- Cada lead tem no máximo uma oportunidade migrada (`externalProvider = "crm"`, `externalId` = id do lead). Rodar de novo realinha com o CRM anterior, mantendo Orçamento enviado e Faltou. Com o CRM com funis ligado, aplicar e desfazer são recusados.
- A migração não define responsável. Oportunidade migrada para Retomar depois não tem data de próximo contato.
- `Tenant.funnelsMigratedAt` marca a conta migrada.

## CRM com funis

**Ligar CRM com funis** (mesma seção da ficha) exige conta migrada, realinha uma última vez e grava `Tenant.funnelBoardEnabledAt`. `/crm` passa a mostrar o [quadro com funis](../../app/\(dashboard\)/crm/FunnelBoard.tsx); **Desligar** devolve o quadro anterior, que nunca deixou de ser atualizado.

O quadro com funis mostra toda oportunidade de contato real (sem teste e sem `patientSince`), inclusive de importado sem `Lead.stageId`. A ficha, os lembretes e o atendimento do CRM usam o mesmo recorte (`workspaceLeads`).

| Ação | Regra | Onde |
| --- | --- | --- |
| Mover | Só dentro do funil. Etapa `lost` exige motivo e data de hoje em diante, que vira `LeadTask` às 9h para quem moveu. | [`service.ts`](service.ts) |
| Ganhar a avaliação | Ao chegar em Vai iniciar tratamento, a tela oferece abrir a oportunidade de Tratamento, ligada à anterior. | [`FunnelDialogs.tsx`](../../app/\(dashboard\)/crm/FunnelDialogs.tsx) |
| Trocar quem atende | **Assumir** e **Devolver para a IA** no card; não muda a coluna. Exige `conversas:atender`. | [`QueueActions.tsx`](../../app/\(dashboard\)/conversas/fila/QueueActions.tsx) |
| Contato novo | Ganha a primeira avaliação na abertura do quadro ou no primeiro acontecimento do atendimento. | `ensureLeadOpportunities` |
| Atendimento e agenda | Só avançam: a conversa leva o contato a uma das três colunas de atendimento (IA, aguardando a equipe, equipe) e ele muda de coluna quando quem atende muda; agendamento, comparecimento, falta, cancelamento e perda declarada movem a avaliação. | [`follow.ts`](follow.ts), [`followColumn`](migration-map.ts) |
| Relatórios | `Lead.stageId` segue a primeira avaliação mais recente. Outros funis não mexem nele. | `syncLeadStage`, [`leadKindFor`](migration-map.ts) |
| Etapas | `/crm/etapas?funil=<chave>`, com `crm:configurar`. Padrão: renomear e ordenar. Extra: também arquivar, levando quem está nela. | [`stage-settings.ts`](../crm/stage-settings.ts) |

Motivos de parada do quadro novo são fixos ([`labels.ts`](labels.ts)). Atalhos de teclado e refazer do quadro anterior não vieram; há **Desfazer** da última movimentação.

## Invariantes

- O quadro atual do CRM segue no pipeline `default`. Etapas de oportunidade têm `kind: null`, e `setLeadStage` recusa colocá-las em `Lead.stageId`.
- Etapa `lost` ("Retomar depois", "Tratamento pausado") exige motivo e data do próximo contato quando a equipe move. Movimento automático grava o motivo `other`, sem data.
- `externalProvider` + `externalId` são o ponto de entrada do sistema de gestão da clínica; não há integração gravando neles.
- Lead com oportunidade aberta à mão ou por sistema externo não é excluído; a primeira avaliação criada sozinha não impede.

## Ativação automática e sinais do Clinicorp

Liberar o CRM no admin ("CRM do Fechai") já faz tudo (`activation.ts`): migra os funis, liga o quadro com funis e cria as oportunidades que o histórico importado indica (`signals.ts`). Não há passos separados. Conta de nicho sem funis fica só com o CRM.

`signals.ts` cria no máximo uma oportunidade por contato (`externalProvider = "sinal-clinicorp"`, `externalId = leadId`): orçamento parado (Primeira avaliação › Orçamento enviado, valor = soma dos pendentes), falta sem remarcar (› Faltou) e paciente com prova (compareceu ou aprovou) sem voltar há mais de 180 dias e nada marcado (Reativação › A contatar). Cadastro sem consulta não gera nada. Quem já tem negócio aberto no funil é ignorado. O worker repete a varredura a cada hora nas contas com Clinicorp e quadro ligado.

## Colunas de atendimento

A Primeira avaliação tem sempre três colunas que dizem com quem o contato está falando: **Atendimento com a IA**, **Aguardando a equipe** (transbordo sem ninguém assumindo) e **Atendimento com a equipe**. Elas seguem a conversa (`attendance.ts`): o card muda sozinho quando a IA pede ajuda, alguém assume ou devolve. Arrastar um card para uma delas não troca quem atende; ele volta à coluna que a conversa pede (use Assumir/Devolver para a IA no card). Contas que já tinham "Em conversa" ganham as colunas na primeira visita ao quadro ou na varredura do worker (a cada 5 minutos).
