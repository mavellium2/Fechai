# Plano — Contatos, Oportunidades e Régua de Relacionamento

Passo 1 da [spec](contatos-oportunidades.md): o que existe hoje no código, onde a spec conflita com ele e a ordem de entrega. Nada de código desta spec foi alterado nesta etapa. Data: 05/12/2026.

## 1. Respostas às perguntas em aberto (seção 11)

| Pergunta | O que existe hoje |
| --- | --- |
| Leads, contatos e conversas | `Lead` **é** o contato. Cada um tem no máximo uma `Conversation` (`leadId` único). A etapa do CRM fica no próprio `Lead.stageId`, então hoje só cabe **um negócio por contato**. |
| Transbordo IA ↔ humano | O estado se espalha por `Conversation.agentPaused`, `needsHuman` e `assignedUserId`, com `HandoffNotice` (`waiting`, `assumed`, `returned`, `expired`) para a espera e os prazos. Não há estado "encerrado": **Resolver** só tira o `needsHuman` e fecha a espera. |
| Comparecimento e falta | `Appointment.attendance` (`unknown`, `attended`, `no_show`), marcado à mão na Agenda. Só o comparecimento move etapa; **a falta não dispara nada**. Não encontrei gravação automática vinda de integração. |
| Jobs agendados | Sim: worker com BullMQ e Redis (`workers/follow-up-worker`), com filas para follow-up, lembretes, prazo do transbordo, disparos e outras. A régua entra como mais uma fila. |
| Templates aprovados | São consultados ao vivo na Meta; o banco só guarda registro de criação. Quais cada conta tem **precisa ser visto em produção**. |

## 2. O que já existe e pode ser aproveitado

- Perfil e histórico do contato em `/contatos/[id]`, com informações pessoais, pessoas atendidas e anotações. **Ainda sem commit.**
- `Pipeline` e `PipelineStage` já aceitam mais de um funil por conta (`key`), mas o código usa só `default` (cerca de dez arquivos).
- `LeadTransition` guarda o histórico de etapas; `LeadTask` já é uma tarefa com data e responsável.
- Disparos: envio de template, bloqueio de números, "pediu para parar" (`followUpReason = "stop"`), janela de horário, recibos e custos.
- Follow-up em esteira, lembretes de consulta e pesquisa de satisfação já enviam mensagens sozinhos.
- Permissão `crm:configurar` (Dono e Admin) serve para configurar funis.
- Nichos e especialidades em `src/modules/client-profile/niches.ts`.

## 3. Conflitos entre a spec e o código

A spec pede para parar e perguntar. Cada item traz a minha recomendação.

| # | Conflito | Recomendação |
| --- | --- | --- |
| 1 | A spec fala em tabela `contato`; no código o contato é `Lead`, ligado a quase tudo. | **Decidido (05/12/2026):** evoluir `Lead`. "Contato" ou "Paciente" fica só na interface. |
| 2 | Régua envia sozinha. A regra atual do projeto exige revisão e confirmação antes de disparo. | **Decidido (05/12/2026):** os dois modos, escolhidos pelo cliente em cada regra. Ver seção 3.1. |
| 3 | A janela de 24h e o template valem para a Meta. Conta no QR não tem essa trava, e envio automático pelo QR arrisca o bloqueio do número. | **Decidido (05/12/2026):** Meta com template fora da janela; QR liberado com travas. Ver seção 3.2. |
| 4 | "Situação do atendimento" como coluna nova duplicaria quatro campos atuais, que podem discordar. | Calcular a partir deles e criar só o que falta: `Conversation.closedAt` (encerrado; reabre quando o contato escreve). |
| 5 | `proximo_contato` repete o `LeadTask` (lembretes do CRM). | Evoluir `LeadTask` com canal, executor, regra e situação. Uma lista só. |
| 6 | `evento_contato` repete mensagens, agenda, trilha, etapas e anotações. | Manter a linha do tempo montada na leitura e gravar tabela nova só para o que não tem registro (execução de regra, eventos externos). Evita copiar o passado. |
| 7 | Origem: a spec lista valores diferentes dos atuais (`whatsapp_qr`, `whatsapp_meta`, `widget`, `broadcast`, `ad`, `manual`). | Manter os atuais e somar `referral`, `instagram`, `site` e `other`. |
| 8 | O nicho está no perfil do cliente, que é interno da Mavellium. | Usar só o nicho, no servidor, para o rótulo e os funis padrão. Nenhum outro campo do perfil vai para a clínica. |
| 9 | Etapa e status do lead alimentam relatórios (inclusive o mensal), campanhas, qualidade dos leads e o espelho do Bitrix24. | **Decidido (05/12/2026):** seguem como hoje, atualizados pelo funil de primeira avaliação, e mudam por último. |
| 10 | Telefone não é único no banco; quem impede duplicar é uma trava na aplicação (com e sem o nono dígito). | Manter a trava. Índice único só depois de conferir produção. |
| 11 | O deploy aplica o schema sem aceitar perda de dados. | Só acrescentar. Etapas antigas são arquivadas, nunca apagadas. |

### 3.1 Modo de envio da régua (decidido)

Cada regra tem um **modo de envio**, escolhido pelo cliente:

| Modo | Como funciona |
| --- | --- |
| **Com aprovação** (padrão) | Os envios do dia ficam numa lista. Alguém confere, pode tirar contatos e clica em **Enviar**. |
| **Automático** | Ativar a regra é a confirmação: a tela mostra prévia, texto e custo. Daí em diante envia sozinha. |

Nos dois modos: ativar, trocar o modo e aprovar envios exigem Dono ou Admin; há limite diário por conta; opt-out e bloqueio são respeitados; cada envio fica no log; resultado desconhecido nunca reenvia. As condições são conferidas de novo na hora do envio.

A confirmar: um envio sem aprovação vence em 7 dias e vira tarefa humana, para não sair atrasado nem sumir.

### 3.2 Régua pelo QR (decidido)

- Só para contato que **já mandou mensagem** para a conta.
- Só no modo **com aprovação**; o automático não existe no QR.
- Poucos envios por dia, espaçados entre si.
- Nunca para quem pediu para parar ou está bloqueado.
- A clínica aceita um **aviso de risco** antes de ligar, com registro de quem aceitou.
- O envio sai pelo número exato da conversa; indisponível, aguarda.

Contato sem conversa fica só pela Meta ou vira tarefa humana. As travas reduzem o risco de banimento, sem eliminá-lo. A definir na etapa 7: o limite diário e o intervalo.

## 4. Pontos que a spec não define

1. **Decidido (05/12/2026):** `ex_paciente` é quem **concluiu o tratamento**. Continua no relacionamento: entra na régua e no alerta "sem próximo passo" (isso muda a seção 4.6 da spec, que o excluía). Só opt-out e bloqueio tiram alguém.
2. `paciente_inativo`: proposta é quem estava em tratamento e sumiu pelo prazo configurado.
3. Ganhar em "Novo paciente" abre sozinho uma oportunidade em "Tratamento"? Sugestão: perguntar na hora, já preenchida.
4. Migração: **Fechado → Vai iniciar tratamento** e **Perdido → Retomar depois** (com o motivo atual).
5. Migração: lead em "Agendado" cuja última consulta foi falta vai para **Faltou**?
6. Migração: todos os "Novo lead" parados viram oportunidade aberta? Eles vão todos cair em "Sem próximo passo". Sugestão: criar, e o alerta contar só quem teve interação nos últimos 90 dias.
7. Resgate de falta e "sem interação" podem somar com o follow-up atual. Sugestão: a régua não envia a quem está numa esteira ativa, com no máximo uma mensagem automática por contato por dia.
8. Aniversário em 29/02 e contato sem data de nascimento: enviar em 28/02; sem data, fica fora.

Na etapa 3 os itens 5 e 6 seguiram as sugestões: Agendado com falta vai para **Faltou**, e todos os "Novo lead" viram oportunidade aberta. A simulação mostra as contagens antes de aplicar.

## 4.1 Colunas em linguagem de clínica (aprovadas em 05/12/2026)

Quem demonstrou interesse fica na base e é trabalhado sem prazo para acabar. Nada de "Fechado" nem "Perdido".

| Funil | Colunas |
| --- | --- |
| Primeira avaliação | Novo interesse → Em conversa → Avaliação agendada → Faltou → Compareceu → Orçamento enviado → Vai iniciar tratamento · Retomar depois |
| Tratamento | Em tratamento → Tratamento concluído · Tratamento pausado |
| Retorno | A contatar → Contatado → Agendado → Retornou · Retomar depois |
| Reativação | A contatar → Respondeu → Agendado → Voltou · Retomar depois |

- **Retomar depois** (e Tratamento pausado) exige motivo (preço, medo, tempo, escolheu outra clínica, sem resposta, outro) e **data do próximo contato**.
- Quem não demonstrou interesse (engano, fornecedor: "fora do perfil") não entra nos funis.
- Internamente os tipos continuam aberta, ganha e perdida, para relatórios; a clínica não vê esses termos.

- **Em conversa mostra quem atende** (IA, aguardando a equipe ou pessoa, com o nome) e troca no próprio card, sem abrir o contato: **Assumir** e **Devolver para a IA**, em um clique. Vale também na Fila de atendimento e usa as ações atuais do transbordo, com a trilha e o aviso no grupo. Trocar o atendimento não muda a coluna.

## 4.2 Dados de tratamento vêm do sistema da clínica (decidido)

Qual tratamento a pessoa faz e se concluiu virá do Clinicorp ou outro sistema de gestão, como leitura. Hoje a integração lê agenda, situações, profissionais e categorias; **não lê tratamento**. É preciso verificar se a API do Clinicorp oferece isso. Até lá, a equipe move a pessoa à mão e o modelo deixa o ponto de entrada (origem `integracao`, identificador externo) pronto.

## 5. Ordem de entrega

Um PR por etapa. Merge na `main` publica em produção.

| PR | Entrega | Banco | Risco |
| --- | --- | --- | --- |
| 0 | Publicar o que está pendente (perfil do contato e as mudanças do admin) | `LeadNote`, colunas em `Lead` | Baixo |
| 1 | Modelo e funis padrão por nicho, sem mudar telas | `Opportunity`, tipo de funil e de etapa, `Conversation.closedAt` | Baixo |
| 2 | **Fila de atendimento** em Conversas ("Lista \| Fila"), com Assumir e Devolver para a IA no card, indicadores e prazos do transbordo | — | Médio |
| 3 | Oportunidades e migração: simulação com contagem por etapa, aplicar e desfazer, por conta | — | Alto |
| 4 | CRM com vários funis, etiqueta do atendimento, perda com motivo, etapas por funil | — | Alto |
| 5 | Ficha do contato: visão geral, linha do tempo, oportunidades, perfil e ligações | `ContactLink`, opt-out, indicação, responsável | Médio |
| 6 | Próximo contato e "Sem próximo passo" na lista | campos em `LeadTask` | Médio |
| 7 | Régua: regras, modo de envio, lista de aprovação, prévia, job, log e regras de odontologia inativas | `RelationshipRule` e execuções, com chave única contra repetição | Alto |
| 8 | Revisão dos critérios de aceite; relatórios e Bitrix24 passam a ler oportunidades | — | Médio |

Os PRs 3 e 4 ficam atrás de uma chave por conta: liga primeiro numa conta de teste, depois no Instituto.

A simulação da migração precisa rodar **contra produção** para as contagens valerem; a base local do Instituto tem um lead só.
