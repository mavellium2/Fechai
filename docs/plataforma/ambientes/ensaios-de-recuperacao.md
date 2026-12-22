# Histórico dos ensaios de recuperação

Registre a etapa efetivamente exercitada e as evidências das metas. Os dados do ensaio sintético podem ficar neste arquivo. Registre resultados operacionais restritos no canal de Operações e referencie o comprovante sem publicar segredos ou dados de clientes.

## 09/12/2026 — Upload, alertas e restauração via S3 em laboratório

| Conferência | Resultado |
| --- | --- |
| Ambiente | PostgreSQL 17, AWS CLI v2 e um S3 compatível emulado por Moto, com HTTPS em loopback. O ciclo diário usou dois bancos de origem sintéticos e dois destinos vazios. |
| Backup e monitor | **2,48 s** para enviar os dois dumps cifrados e o manifesto, publicado por último, e receber a confirmação do monitor local. |
| Download e recuperação | **3,60 s** com `backup:drill -- --latest-s3`. O ensaio leu o manifesto antes dos dumps, conferiu a integridade e restaurou os dois bancos. A cópia tinha **2,93 s** no início da restauração. |
| Registros | Fechai com 3 tabelas, 1 conta, 1 usuário e a mensagem esperada. Evolution com 1 tabela e a instância esperada. O comando recusou destinos preenchidos na repetição. |
| Falha de envio | Um bucket de teste indisponível gerou aviso ao monitor em `/fail`, ao webhook e ao receptor local que simula e-mail. Em outro cenário, a falha do e-mail preservou o aviso ao monitor e ao webhook. |

O ensaio cobre o ciclo cifrado, a recuperação dos bancos e o disparo de alertas em simulação. A validação operacional ainda exige a cópia do bucket contratado, credenciais separadas de envio e recuperação, configuração de retenção, entrega real dos alertas e exercício completo do runbook por outra pessoa. [Operação dos backups](../../../deploy/BACKUP_SERVICE.md) · [Runbook de recuperação](../../RECUPERACAO.md)

### Login no painel após a recuperação

Em um segundo conjunto sintético, o comando de restauração conferiu 95 tabelas, 2 contas e 1 usuário no Fechai, e 1 instância no banco de teste da Evolution. O PostgreSQL local usou colunas substitutas para os vetores. O ensaio exercitou autenticação e consulta de Contatos.

O painel subiu com Redis vazio, saída de rede restrita ao loopback e `TENANT_SCOPE_GUARD=throw`. O primeiro login revelou que módulos separados do Next podiam usar um contexto assíncrono diferente daquele do client Prisma compartilhado. Após a correção, `/api/health` respondeu com sucesso e `backup:drill -- --check-login` confirmou a sessão da conta recuperada.

A ficha da própria conta abriu e a consulta à ficha da outra conta mostrou a página de inexistente. O cenário levou **40,87 s** da restauração até a última conferência, incluindo a compilação local do painel. A etapa dos bancos levou **1,23 s**. Esses tempos medem o cenário sintético. O RTO e o RPO operacionais ainda dependem do exercício com o bucket contratado, o cofre, o painel e uma sessão de WhatsApp de teste.

## 08/12/2026 — Restauração sintética dos dois bancos

| Conferência | Resultado |
| --- | --- |
| Ambiente | PostgreSQL 17 temporário em loopback. Dois bancos de origem com tabelas e registros sintéticos e dois destinos vazios separados. |
| Conjunto | Cópia local gerada, comprimida e cifrada com o fluxo do SEG-20. Manifesto autenticado e hashes conferidos antes da restauração. |
| Fechai | 3 tabelas, 1 conta, 1 usuário. Última mensagem sintética no horário esperado do cenário. |
| Evolution | 1 tabela, 1 instância. Última atualização sintética no horário esperado do cenário. |
| Duração | **0,51 s** para validar o conjunto, restaurar os dois bancos e conferir as tabelas e os registros. |
| Idade da cópia | **0,82 s** no início do ensaio, dentro da janela de 24 horas neste cenário sintético. |
| Repetição | O comando recusou os destinos preenchidos na segunda tentativa. |

Uma nova execução do comando final em bancos vazios levou **1,26 s**. O conjunto tinha **2,25 s** no início e as contagens coincidiam com o primeiro ensaio.

O tempo mede a recuperação dos bancos criados para o teste. O RTO de 4 horas e o RPO operacional ainda precisam ser verificados em exercício completo com download externo, inicialização do painel e conferência do WhatsApp. O login automatizado foi exercitado com respostas HTTP simuladas. O procedimento ainda precisa ser seguido por outra pessoa em homologação. [Runbook de recuperação](../../RECUPERACAO.md)
