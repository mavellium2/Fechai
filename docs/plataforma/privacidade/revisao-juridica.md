# Fechai | Decisões de privacidade para revisão

Minuta 1 · SEG-14 a SEG-18 · Pendente de aprovação

Esta proposta serve para revisar o contrato com a clínica, o aviso ao paciente e as regras de guarda. Nenhum prazo abaixo foi aplicado. Use o [inventário](inventario.md) e a [planilha de decisões](inventario-seg-18.xlsx) como anexos. Mantenha contratos, evidências de identidade e assinaturas em local restrito.

## Quem decide e para quê

| Fluxo | Proposta a validar | Questão para decisão |
| --- | --- | --- |
| Atendimento, transcrição e agenda | A clínica define a finalidade e o Fechai executa instruções documentadas | Distinguir conversa administrativa, dado de saúde e conteúdo que integra o prontuário. Qual hipótese legal se aplica a cada finalidade? |
| IA e voz | Limitar o envio ao necessário para responder ou transcrever | Aprovar fornecedores, uso secundário, retenção e tratamento da voz. Há autorização documentada para clonar a voz da equipe? |
| Campanhas | Separar comunicação comercial de lembretes de atendimento | Como registrar a origem da autorização quando necessária, a recusa e a revogação? |
| Cadastro, cobrança e segurança da plataforma | Avaliar o papel próprio do Fechai em cada fluxo | Identificar dados mínimos, justificativa de guarda, responsáveis e canal de direitos |
| Telemetria | Manter desligada em homologação | Antes de ativar em outro ambiente, aprovar eventos, região e descarte do histórico. Excluir conteúdo clínico e gravações de sessão |

Referência para análise do Jurídico — [LGPD, arts. 5º, 6º, 7º, 11, 16, 18, 19, 33, 37 a 41 e 46 a 48](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm). Registrar por finalidade a hipótese escolhida, a justificativa e a decisão sobre relatório de impacto. Se houver consentimento, definir como demonstrar a escolha e processar sua retirada.

## Proposta inicial de guarda

Valores para simular e medir impacto. Não representam prazos legais. Excluir da execução registros sujeitos a guarda clínica, obrigação específica, disputa ou investigação até revisão individual. Se o sistema não conseguir separar esses registros, manter o expurgo bloqueado.

| Grupo | Prazo proposto e marco inicial | Tratamento a avaliar |
| --- | --- | --- |
| R01 Conversas administrativas | 365 dias de inatividade | Revisar mensagens recentes e vínculos antes de limpar conteúdo. Comparar o volume com uma simulação de 180 dias |
| R02 Áudios | 60 dias da mensagem ou comentário | Reduzir o tempo de exposição da voz. Conferir compartilhamento, transcrição, origem privada e cache separadamente |
| R03 Auditoria | Revisão aos 365 dias do evento | Somente contar. Preservar a cadeia selada até decisão específica sobre guarda e descarte |
| Backups | Revisar a cada 90 dias a expiração efetiva em cada destino | Conferir cópias manuais e externas. Reaplicar exclusões e bloqueios antes de reabrir o sistema restaurado |
| Recusa de contato | Revisar anualmente enquanto houver risco de reimportação | Preservar apenas a marca pseudonimizada necessária. Não retomar envios por decurso de prazo |

Para cada exceção registrar escopo, justificativa, responsável, data de revisão e condição de liberação. A revisão de backups e recusas é uma proposta de procedimento manual.

## Procedimentos para a equipe

1. **Fornecedores.** Operações identifica as contas realmente usadas por ambiente, inclusive alternativas de IA, Bunny, hospedagem, WhatsApp, calendários, CRM e backups. Anotar país, réplicas, suporte, prazo, exclusão, cópias e evidência contratual. Jurídico revisa acordos de tratamento, transferências, comunicação de incidentes e obrigações ao término do contrato.
2. **Pedidos.** A clínica registra protocolo, data, prazo e responsável, valida a identidade pelo canal oficial e revisa terceiros antes da [entrega segura](atendimento-titular.md). Para [eliminação](eliminacao-titular.md), registrar exceções, decisão por protocolo e pendências de cada fornecedor. Informar ao titular o que foi atendido, o que permaneceu e o motivo.
3. **Incidentes.** Nomear titular e substituto de plantão, definir canal alternativo da clínica e ensaiar o [roteiro de incidentes](incidentes.md). Registrar a decisão sobre notificações e a validação da recuperação.
4. **Ativação.** Operações compara a [simulação](simulacao-retencao.md) com a matriz aprovada. Conferir conta, revisão, exceções e prazos antes de autorizar execução. Suspender se houver divergência ou se uma nova integração mudar o escopo.

## Texto proposto para o aviso ao paciente

> A [clínica] usa o Fechai para responder às suas mensagens e organizar agendamentos. [Se aplicável, explicar a transcrição de áudios e as respostas automatizadas.] Para prestar esse atendimento, compartilhamos os dados necessários com [categorias de fornecedores]. Consulte [link] para conhecer as finalidades, os prazos de guarda e as condições de compartilhamento. Para solicitar acesso, correção ou exclusão, fale com [canal da clínica]. Para deixar de receber comunicações comerciais, use [canal de recusa].

Preencher os campos, retirar funcionalidades inativas e conferir a versão com a política pública antes de publicar.

## Registro de aprovação por clínica

| Campo | Preencher no registro restrito |
| --- | --- |
| Escopo | Clínica, ambiente, versão do inventário, finalidades e fornecedores |
| Parecer | Responsável jurídico, data, referência, ressalvas e decisão sobre relatório de impacto |
| Política | Revisão, prazos, exceções, destino de cópias e evidência da simulação |
| Atendimento | Encarregado ou contato responsável, substituto, canal e prazo por pedido |
| Liberação | Responsáveis da clínica e de Operações, data, próxima revisão e decisão por fluxo — aprovado, condicionado ou bloqueado |
