# Relatórios Operacional e Financeiro — Domínio

## Operacional

- `ReportRange` representa a janela atual, a anterior e a granularidade da série. Uma competência completa compara com o mês civil anterior. Intervalos parciais usam uma janela anterior da mesma duração.
- `PeriodReport` agrega mensagens, entrada e resposta, agendamentos, contexto do contato e reconciliação dos leads. Leads quentes e a fila “Precisam de você” mostram o estado atual.
- `contactActivity` conta contatos que escreveram na janela e receberam resposta posterior da IA ou da equipe dentro dela. Campanha, lembrete e follow-up enviados automaticamente ficam fora das respostas.
- `contexts.autonomy` divide só IA por só IA + IA e humano + só humano, dentro de `PATIENT_CONTEXTS`. Transferência tira a conversa de só IA mesmo se a equipe ainda não respondeu.
- `leadReconciliation` fecha tanto os leads criados na janela (atendidos, sem resposta da equipe, sem resposta do contato e sem mensagens) quanto os contatos atendidos (novos e antigos).
- Agendamentos gerais usam `Appointment.createdAt`, com exclusão de cancelados e testes. O recorte de avaliações pelo agente aplica as premissas do mês. `attendanceOf` preserva a distinção entre compareceu, faltou e presença desconhecida.

### Recuperação de faltas

O Operacional agrupa as faltas pela data original e unidade. Acompanha até hoje os envios aceitos sem falha registrada, respostas reais em até sete dias antes do próximo envio de recuperação e novos horários vinculados por `recoveredFromId`. Uma falta conta uma vez, mesmo com novas tentativas. A taxa é a parcela das faltas com presença registrada na nova consulta. Cancelamentos não entram.

### Naturalidade das conversas

Leitura automática do texto, sem IA. A porcentagem é a parcela das respostas do agente sem nenhum destes sinais:

- menu numerado;
- mais de uma pergunta, sem contar "tudo bem?";
- mais de 600 caracteres;
- frase de 30 caracteres ou mais já dita pelo agente na mesma conversa, dentro do período.

Uma resposta pode ter mais de um sinal. À parte, o cartão conta as conversas em que o contato, depois de uma resposta do agente, disse que não foi entendido ou perguntou se era um robô. Testes, mensagens recuperadas e respostas da equipe ficam fora. O período usa no máximo as 5.000 mensagens mais recentes e avisa quando atinge o teto. O indicador não mede se a resposta estava certa.

## Financeiro

- `TenantLeadValue` e `TenantAttendanceCost` guardam premissas com vigência. A primeira estima valor por lead. A segunda usa minutos por contato e custo por hora para estimar economia da triagem.
- `FinancialSummary` estima retorno e custo por lead. O valor investido usa, em cada mês, o valor combinado em vigor (`TenantPrice`) e, antes dele, `Tenant.priceCentsOverride` ou o preço do plano. Ausência de uma premissa deixa a métrica derivada indisponível.

### Mensagens de aniversário

Com o CRM ativo e ao menos um agente ativo, habilitado e com a automação ligada, o Financeiro mostra o funil de felicitações. Cada envio conta uma vez. A primeira resposta na conversa e o primeiro agendamento válido criado depois dela precisam ocorrer em até sete dias do envio, antes da próxima felicitação e dentro do período. A presença depende do horário da consulta no período e do comparecimento registrado.

O retorno estimado multiplica esses agendamentos pelo valor por lead do Financeiro. Ele já integra o total do período. Sem valor definido, a clínica vê as quantidades. Os números indicam associação temporal e não comprovam receita recebida.

[Contratos do módulo](../../../src/modules/reports/README.md)
