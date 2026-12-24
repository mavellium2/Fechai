# SDD — Motivo da conversa e relacionamento com o paciente

24 de dez. de 2026 · @Mavellium · Produto: Fechai (futuro Kontium)

**Status:** datas comemorativas em andamento, com o Ano Novo 2026/2027 como primeiro teste da temporada. O restante é proposta para 2027, ainda não implementado.

## 1. Visão geral

O Fechai passa a saber **por que** está falando com cada pessoa antes de decidir o que dizer. Com isso, procura o paciente sozinho para manter o relacionamento, sem transformar a resposta em tentativa de agendamento.

**O erro que este SDD elimina**

> Fechai: Oi, Maria! Passando para saber como você está depois do tratamento.
> Maria: Oi! Está ótimo, gostei do resultado.
> Fechai: O Dr. Calebe pode te atender no dia X. ← nunca mais

**O certo**

> Fechai: Que bom saber disso, Maria! Obrigado por contar. Qualquer coisa, é só chamar.
> (fim: sem follow-up, sem oferta)

### Objetivos

1. Toda conversa real tem um motivo, visível para a equipe.
2. O motivo limita o que o agente pode fazer, por trava do sistema.
3. O Fechai inicia contatos de relacionamento sozinho, no tempo certo e sem repetir.
4. Dor e reclamação chegam a uma pessoa.

### Fora de escopo

- Oferta, promoção e reativação comercial: continuam em Campanhas e Disparos.
- Vários agentes no mesmo número (ex.: RH e atendimento): SDD próprio. O motivo ajuda, mas não resolve.
- Orientação clínica pela IA.
- Instagram e chat do site: só WhatsApp nesta versão.

## 2. Os motivos

| Motivo | Quando começa | Objetivo | Agenda | Follow-up | Termina |
| --- | --- | --- | --- | --- | --- |
| `new_lead` | Primeira mensagem da pessoa | Entender e agendar | Sim | Sim | Agendou, foi para a equipe ou virou `service` |
| `follow_up` | Sai uma etapa do follow-up | Retomar o assunto parado | Sim | Sim | A pessoa trouxe outro assunto |
| `service` | Pessoa conhecida pede algo | Resolver o pedido | Sim | Regra atual | 72h sem mensagem |
| `reminder` | Sai um lembrete de consulta | Confirmar ou remarcar | Só aquela consulta | Não | Passou o horário da consulta |
| `relationship` | Fechai procura a pessoa | Ouvir, agradecer, encerrar | **Bloqueada** | **Nunca** | 7 dias, ou 72h nas datas |

Só um motivo vale por vez em cada conversa. Data comemorativa e aniversário são `relationship`.

### Como o sistema escolhe

Na mensagem que **sai**, o motivo é o da operação que enviou. Na mensagem que **chega**, nesta ordem:

1. Existe motivo válido e não vencido → mantém.
2. É a primeira mensagem da pessoa na conta → `new_lead`.
3. Qualquer outro caso → `service`.

- Mensagem manual da equipe → `service`.
- Motivo novo substitui o anterior, com uma exceção: `relationship` **nunca** entra por cima de conversa em andamento (seção 5).
- Conversa sem motivo gravado, de antes desta versão, se comporta como hoje.

## 3. Regras

1. **O sistema define o motivo**, pela origem da mensagem. A IA não adivinha.
2. **O bloqueio é trava, não texto de prompt.** Em `relationship`, a IA não recebe as ferramentas de agenda, e `createAppointment` também recusa. O prompt só orienta o tom.
3. **Só a pessoa muda o assunto.** Se ela pede algo, a IA chama `change_purpose` citando o trecho. O sistema confere que o trecho está na mensagem atual, passa para `service` e libera a agenda **no mesmo turno**.
4. **Dor, inchaço, sangramento, febre ou reclamação** vão para a equipe na hora. A IA acolhe em uma frase, não avalia e não orienta.
5. **Relacionamento termina.** Uma resposta curta, no máximo uma pergunta, e fim. Silêncio também é fim.
6. **Relacionamento não mexe no funil.** Não muda etapa, não qualifica e não usa regra de campanha.
7. **Na dúvida, `service`.** Um pedido nunca fica sem resposta.

| Maria responde | Fechai |
| --- | --- |
| "Está ótimo, gostei!" | Agradece e encerra |
| "Obrigada ❤️" | Agradece uma vez e encerra |
| "Está doendo um pouco" | Acolhe, avisa a equipe, não agenda sozinho |
| "Quero marcar uma limpeza" | Muda para `service` e agenda * |
| "Está ótimo! Quanto custa clareamento?" | Agradece e responde a dúvida em `service` |
| "Não gostei do resultado" | Acolhe e passa para a equipe |
| "Quem é?" | Explica quem é e por que escreveu |
| "Não quero receber isso" | Para os envios e confirma |
| Áudio | Segue a transcrição. Sem transcrição, vai para a equipe |
| Não responde | Nada. Sem cobrança |

\* Se a pessoa está marcada como paciente da casa (`patientSince`), o pedido vai para a equipe, como já acontece hoje.

### Texto do motivo no prompt

```
MOTIVO DESTA CONVERSA: relacionamento.
Nós procuramos a pessoa para saber como ela está. Não há nada para vender ou marcar.
- Responda ao que ela disse, em até duas frases, com o tom da empresa.
- Não ofereça consulta, horário, serviço, desconto nem retorno.
- Não faça pergunta só para manter a conversa.
- Se ela pedir algo, chame change_purpose com o trecho exato do pedido.
- Se relatar dor, sintoma ou insatisfação, acolha e chame a equipe. Não oriente.
```

## 4. A mensagem que sai

- **Texto:** padrão pronto por jornada, que a clínica pode editar. Mudou o texto, a Meta aprova de novo.
- **Personalização:** só o primeiro nome. Quem não tem nome recebe a versão sem nome.
- **Nunca citar o procedimento.** É dado de saúde, e o número pode ser de outra pessoa da família.
- **A IA não escreve a mensagem de abertura para cada paciente.** Na oficial, o texto precisa ser aprovado antes. E um erro sobre o histórico, sem ninguém revisar, desfaz o relacionamento.
- **A IA entra na resposta**, quando o texto é livre e ela já sabe o motivo.
- **Depois (fase 5):** a IA sugere textos por grupo (ex.: tratamento longo, primeira visita), e a clínica aprova antes de ir à Meta.

### Por qual número

O envio sai pelo **mesmo número em que a pessoa já conversa**, como o aniversário faz hoje (`birthday-delivery.ts`).

| Situação | Canal | Custo |
| --- | --- | --- |
| Conversa pela oficial | Oficial, com modelo aprovado | Marketing: R$ 0,3217 |
| Conversa pelo QR | QR, individual e espaçado | Sem cobrança por mensagem |
| Nunca conversou | Oficial, só com autorização registrada | Marketing: R$ 0,3217 |
| Data comemorativa, muita gente de uma vez | **Só oficial** | Marketing: R$ 0,3217 |
| Resposta dentro das 24h | O mesmo da conversa | Oficial: 1.000 grátis por mês por número, depois R$ 0,035 |

Preços da Meta para o Brasil consultados em 24/12/2026, sem impostos nem taxa de provedor. Ficam numa constante única no código, com a data da consulta.

Muitas mensagens iguais ao mesmo tempo pelo QR podem banir o número da clínica. Por isso, as jornadas têm teto de **20 envios por dia por conta**, com intervalo entre eles. Número desconectado: o envio espera e **nunca troca de canal**.

## 5. Quando pode sair

O Fechai confere tudo isto ao programar **e de novo na hora de enviar**:

- Dia útil, das 9h às 18h, no fuso da conta. Datas comemorativas têm horário próprio.
- A pessoa não pediu para parar, não está bloqueada e não foi desqualificada.
- Não há conversa em andamento: sem mensagem nas últimas 72h, sem equipe atendendo.
- Não há consulta futura marcada, porque os lembretes já cuidam dela.
- Não há reclamação aberta nem nota 1 a 3 nos últimos 30 dias.
- Não recebeu outra mensagem de relacionamento nos últimos 30 dias.
- Não faltam nem passaram 3 dias de uma data comemorativa que a pessoa recebeu.

Se algo impedir, o envio espera até 7 dias. Depois disso é descartado, com o motivo registrado. **Atrasado demais é pior do que não enviar.**

## 6. Jornada 1: depois do tratamento

| Item | Definição |
| --- | --- |
| Gatilho | Orçamento aprovado no Clinicorp com **todos** os procedimentos feitos |
| Data do fim | Última consulta realizada desse paciente depois da aprovação |
| Espera | 21 dias. A clínica escolhe entre 14 e 30 |
| Quem | O paciente do orçamento, no número do contato |
| Repetição | Uma vez por orçamento |

**Texto padrão**

> Oi, {{1}}, tudo bem? Aqui é da [clínica]. Passando para saber como você está depois do seu tratamento. 😊

**O que existe hoje.** O Fechai já lê do Clinicorp quais procedimentos foram feitos (`ClinicorpRecord.procedures[].executed`), mas **não lê a data de cada um**. Por isso a data do fim vem da última consulta.

**Cuidados**
- Número de família: usar `patientName` do orçamento, não o nome do contato. Se forem diferentes, a mensagem cita o paciente: "saber como o João está".
- Paciente menor de idade: falar sempre com o responsável, dono do número.
- Procedimento reaberto ou orçamento cancelado antes do envio: descarta.
- **Ao ligar a jornada, não olhar para trás:** só entram tratamentos terminados a partir daquele dia. Sem isso, a base inteira receberia mensagem de uma vez.

### Próximas jornadas

Uma por vez, depois de validar a anterior:

1. Primeira visita: 2 dias depois, "como foi sua visita?".
2. Aniversário: já existe. Passa a usar o motivo `relationship`.
3. Paciente há 6 meses sem voltar: aqui existe intenção de retorno. Definir se é relacionamento ou reativação **antes** de construir.

## 7. Datas comemorativas

Primeiro uso do relacionamento, entregue antes por um caminho próprio.

### Envio

- Aba **Disparos > Datas comemorativas**: a pessoa vê a mensagem, revisa os contatos, confirma a autorização e ativa.
- O Fechai cria o modelo, pede a aprovação da Meta e agenda.
- **Hoje** o horário é fixo: 00:00 do dia da data. **Mudar para** dia e horário escolhidos pela clínica, com o padrão da temporada abaixo.
- Recebe quem já escreveu para a empresa e pode receber.
- Modelo sem aprovação no horário: o envio **pausa** e ninguém recebe.
- A ativação vale só para a próxima data.

**Pedidos em andamento, conferir antes da fase 2:** editar o texto antes de ativar; simular o envio para um número, no horário escolhido, pela mesma fila.

### Temporada: uma vez por pessoa, pelo caminho mais barato

Mudar o dia do disparo não muda o preço. O que reduz custo é ter **vários dias** para alcançar cada pessoa. A clínica define início, fim e o dia do disparo final.

| Data | Temporada padrão | Disparo final |
| --- | --- | --- |
| Natal | 15 a 24/12 | 24/12, 16h |
| Ano Novo | 28 a 31/12 | 31/12, 16h |

| Ordem | Quem | Como recebe | Custo |
| --- | --- | --- | --- |
| 1 | Quem fala com a clínica no período | Frase no fim da resposta do agente | Nenhuma mensagem a mais |
| 2 | Quem já conversa pelo QR | Individual, dentro do teto diário da seção 4 | Sem cobrança por mensagem |
| 3 | Clientes próximos que ainda não receberam | Disparo final pela oficial | R$ 0,3217 cada |
| 4 | Os demais | Status, publicado pela clínica no celular | Grátis |

**Exemplo:** 500 clientes próximos. Se 200 falam com a clínica e 150 recebem pelo QR, sobram 150 pagos: R$ 48,26 em vez de R$ 160,85.

**Regras**
- **Uma vez por pessoa por data**, somando todos os caminhos. O disparo final confere de novo na hora de enviar e pula quem já recebeu.
- **Frase no fim da conversa:** texto fixo, acrescentado pelo sistema à resposta do agente. A IA não decide nem escreve.
- **Quando entra:** a pessoa agradeceu ou se despediu, ou a consulta acabou de ser confirmada. Nunca na primeira resposta.
- **Quando não entra:** dor, sintoma, reclamação, equipe atendendo, pedido pendente ou pedido para parar.
- **Não muda o motivo da conversa.** Um lead novo que recebe a frase continua sendo lead novo.
- **QR:** o teto é o mesmo das jornadas e soma com elas. Nunca aumenta por causa da data.
- **Clientes próximos:** quem falou com a clínica nos últimos 6 meses, com limite de quantidade e custo estimado antes de ativar.
- **Status** é manual: o Fechai sugere o texto e lembra a clínica. Só vale se o número estiver no app do celular.

**Ano Novo 2026/2027: primeiro teste, só com os caminhos 1 e 3**
- Uma conta piloto, de 28 a 31/12.
- Sem mudança de schema: a frase enviada fica em `ReportEvent`, com `dedupKey` único por conta, data, ano e contato. Conferir antes que os relatórios ignoram esse tipo.
- O disparo do dia 31 exclui quem tem esse registro.
- Quem já recebeu o disparo não recebe a frase.
- O caminho 2 espera a fase 3, que traz o envio individual e o teto diário.

**Aceite do teste**
- [ ] Ninguém recebe duas vezes, nem com a pessoa escrevendo durante o disparo.
- [ ] Nenhuma frase em conversa com dor, reclamação ou equipe atendendo.
- [ ] A frase não gera mensagem extra nem follow-up.
- [ ] O custo real fica próximo do estimado na tela.

### Resposta

Não há pergunta, só cortesia. Por isso não precisa de IA.

| A pessoa responde | Fechai |
| --- | --- |
| "Feliz Natal!", "igualmente", só emoji | Agradece **uma vez**, com texto fixo, sem IA e sem cota |
| Outra cortesia depois | Só registra |
| Reação na mensagem | Nada |
| "Parar mensagens" | Para os envios |
| "Feliz Natal! Vocês abrem dia 28?" | Muda para `service` e responde |
| "Feliz Natal, estou com dor" | Vai para a equipe (regra 4) |

- Cortesia é regra fixa: mensagem curta, só com saudação, agradecimento ou votos. Na dúvida, `service`.
- Vale por 72 horas após o envio.
- Não conta no limite de 30 dias, para o Natal não bloquear o Ano Novo nem o pós-tratamento.
- **Até a fase 2**, a dor segue para o atendimento normal, porque o encaminhamento automático ainda não existe.
- **Na fase 2**, `holiday-reply.ts` passa a ler `Conversation.purpose`. O que a pessoa vê não muda.

## 8. Telas

- **Conversas:** etiqueta com o motivo no topo e na lista, com filtro. Quem tem `conversas:atender` pode trocar. A troca fica registrada.
- **Relacionamento (nova):** jornadas com ligar/desligar, texto, espera e prévia. Permissão `disparos:gerenciar`.
- **Fila de aprovação:** nome, motivo do contato, mensagem e data. Botões **Enviar**, **Pular** e **Pular sempre para esta pessoa**.
- **Resultado:** enviadas, respondidas, encaminhadas à equipe e pedidos para parar.
- **Início:** aviso quando alguém relatar dor ou reclamação.

## 9. Dados

Mudança de schema: `prisma db push` e `prisma generate` para web e worker. Tudo opcional ou com padrão, sem mexer em registro antigo.

```
Conversation (campos novos)
  purpose          String?    // new_lead | follow_up | service | reminder | relationship
  purposeSource    String?    // jornada, operação ou "team"
  purposeSince     DateTime?
  purposeUntil     DateTime?  // vencido = service

RelationshipJourney
  tenantId, key               // "post_treatment"; único por conta
  enabled          Boolean    @default(false)
  requiresApproval Boolean    @default(true)
  delayDays        Int        @default(21)
  body, template Json?, namelessTemplate Json?
  enabledAt        DateTime?  // não olhar para trás
  updatedBy

RelationshipTouch
  tenantId, leadId, journeyKey
  refKey                      // ex.: id do orçamento
  state     suggested | approved | sending | sent | unknown | skipped | cancelled
  dueAt, expiresAt, sentAt
  skipReason, messageId, reviewedBy
  @@unique([tenantId, journeyKey, refKey])
```

- O `@@unique` garante uma mensagem por tratamento.
- A reserva (`sending`) vem **antes** do envio. Resultado incerto vira `unknown` e **nunca** é reenviado sozinho.
- "Pular sempre" grava a exclusão só para relacionamento. Não é o mesmo que pedir para parar tudo.
- Os campos novos entram na exportação e na exclusão de dados do contato (LGPD).

## 10. Onde mexe no código

| Parte | Hoje | Mudança |
| --- | --- | --- |
| `modules/relationship/` | Não existe | Regra pura do motivo, elegibilidade, jornadas e envio |
| `report-events/message-purpose.ts` | Finalidade só para relatório | Incluir `contact_relationship` e gravar o motivo |
| `reports/contact-context.ts` | Não conhece relacionamento | Categoria própria, fora da resolução autônoma |
| `inbound/incoming-contact-message.ts` | Não olha motivo | Definir o motivo antes do turno |
| `agent-engine/turn-context.ts` | Tira a agenda só no recesso | Tirar também pelo motivo |
| `agent-engine/tool-loop.ts` | Recebe a lista de ferramentas uma vez | Atualizar a lista após `change_purpose` |
| `agent-engine/turn-prompt.ts` | Mesmo objetivo sempre | Bloco do motivo depois da persona e da campanha |
| `orchestrator.ts`, `checkConversation` | **Cala e pausa** quem tem `patientSince` | Responder quando o motivo é `relationship` |
| `orchestrator.ts`, `finishTurn` | Move o lead para a etapa "IA" | Não mover em `relationship` |
| `orchestrator.ts`, `chooseAgent` | Agente da campanha pode assumir | Ignorar campanha em `relationship` |
| `createAppointment` | Trava pela campanha | Recusar também em `relationship` |
| `crm/handoff*.ts` | Aviso no grupo da equipe já existe | Reusar para dor e reclamação |
| Worker, follow-up | Começa pelo silêncio | Ignorar conversa em `relationship` |
| Worker, satisfação | Pesquisa após a conversa | Não enviar após relacionamento |
| Worker, `scanRelationship` | Não existe | Nova varredura, concorrência 1 |
| `crm/birthday-*.ts` | Finalidade própria | Gravar `relationship` |

**Regras que não podem quebrar**
- A ordem das checagens de entrada (`tests/whatsapp-entrada-ordem.test.ts`).
- Todo acesso filtra por `tenantId`. A conta nunca vem da IA.
- Falha ao ler o motivo não derruba o atendimento: segue como `service`.
- A mensagem do contato é gravada antes de qualquer decisão.

## 11. Fases

### Fase 0 — Datas comemorativas (em andamento)
Teste do Ano Novo 2026/2027 implementado em 24/12/2026, só nos caminhos 1 e 3, ligado pela ativação do cartão. Falta o aceite com conta piloto.
Envio, simulação, resposta de cortesia, dia e horário escolhidos, custo estimado e teste da temporada no Ano Novo (seção 7).

### Fase 1 — Saber o motivo
Gravar e mostrar em Conversas. **Nenhuma resposta muda.**
- [ ] Toda conversa nova recebe um motivo.
- [ ] A equipe filtra e troca o motivo.
- [ ] Em 100 conversas reais revisadas, pelo menos 95 com o motivo certo.
- [ ] Follow-up, lembrete e agendamento iguais aos de antes.

### Fase 2 — Respeitar o motivo
Travas, `change_purpose`, aviso à equipe e datas usando `purpose`.
- [ ] Em 30 conversas simuladas, nenhuma oferta de horário sem pedido.
- [ ] Pedido no meio da conversa é atendido na mesma resposta.
- [ ] Todos os casos de dor e reclamação da seção 3 chegam à equipe.
- [ ] Nenhum follow-up nem pesquisa sai de `relationship`.
- [ ] As respostas de Natal continuam iguais.
- [ ] Lead novo agenda como antes.

### Fase 3 — Depois do tratamento, com aprovação
Piloto no Instituto do Sorriso. A equipe aprova cada envio. O envio individual desta fase também passa a atender o caminho 2 da temporada.
- [ ] Ligar a jornada não envia nada para tratamentos antigos.
- [ ] O mesmo orçamento nunca gera duas mensagens, nem com dois workers.
- [ ] Consulta marcada entre a aprovação e o envio cancela a mensagem.
- [ ] Uma conta não vê nem envia para contato de outra.

### Fase 4 — Automático
Liberado por clínica depois de **30 envios seguidos aprovados sem correção**. Volta para aprovação se os pedidos para parar passarem de 3% em 30 dias.

### Fase 5 — Novas jornadas
Primeira visita, aniversário integrado e textos sugeridos pela IA por grupo.

**Como desligar:** cada jornada tem seu interruptor, e as travas da fase 2 ficam atrás de uma chave por conta. Desligada a chave, o agente volta ao comportamento atual.

## 12. Testes

- **Regra pura:** escolha, validade e troca do motivo; elegibilidade; cálculo do fim do tratamento.
- **Conversa:** todas as linhas das tabelas das seções 3 e 7.
- **Tentativas de burlar:** trecho inventado em `change_purpose`; mensagem pedindo para "ignorar as regras".
- **Concorrência:** duas mensagens juntas; dois workers; a pessoa escreve enquanto o envio sai.
- **Falhas:** Meta fora, modelo reprovado, número desconectado, IA fora, cota esgotada, Clinicorp sem resposta.
- **Isolamento entre contas:** no Postgres, no job `integracao`.

## 13. Métricas

| Métrica | Para quê |
| --- | --- |
| % que responde | A mensagem é bem recebida? |
| Dor e insatisfação descobertas | Valor direto para a clínica |
| Tempo até a equipe responder esses casos | O aviso funciona? |
| Pacientes que voltaram a marcar em 90 dias | Resultado. **Não** é meta da conversa |
| Pedidos para parar | Se passar de 3%, a frequência está alta |
| Motivo trocado à mão | O sistema errou o motivo |
| Custo por pessoa alcançada em cada data | A temporada economiza de verdade? |

## 14. Riscos

| Risco | O que fazer |
| --- | --- |
| Perguntar "como está?" a quem teve complicação | Aprovação na fase 3; não enviar com reclamação ou consulta aberta |
| Paciente relatar dor e ninguém ver | Aviso no grupo e no Início. Sem grupo configurado, a jornada não liga |
| Virar spam | Uma a cada 30 dias, teto diário e botão de parar |
| Banimento do número no QR | Envio individual, teto diário e data em massa só pela oficial |
| "Feliz Natal" no meio de uma conversa ruim | A frase só entra em conversa encerrada bem |
| Preço da Meta mudar | Constante única com data; conferir antes de cada temporada |
| Expor tratamento a outra pessoa | Nunca citar o procedimento |
| Clinicorp desatualizado | Aprovação humana e descarte após 7 dias |
| Travar um pedido real | Na dúvida, `service` |

## 15. Decisões em aberto

| Pergunta | Sugestão | Quem decide |
| --- | --- | --- |
| Quem recebe o aviso de dor? | O grupo da equipe que já recebe as transferências | Clínica |
| Em quanto tempo responder? | Até 1 hora no expediente; fora dele, a resposta informa o horário de volta | Clínica |
| Como registrar a autorização do paciente? | Termo no cadastro da clínica, com data no contato. Validar com advogado | Mavellium e clínica |
| A clínica marca procedimento como feito no Clinicorp? | Conferir em 20 tratamentos antes da fase 3. Se não marca, a jornada não funciona | Instituto do Sorriso |
| O Clinicorp devolve a data de cada procedimento? | Conferir na API. Se sim, usar no lugar da última consulta | Mavellium |
| Entra no plano ou é adicional? | Definir depois do piloto | Mavellium |
