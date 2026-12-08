# Histórico dos ensaios de recuperação

Registre a etapa efetivamente exercitada e as evidências das metas. Os dados do ensaio sintético podem ficar neste arquivo. Registre resultados operacionais restritos no canal de Operações e referencie o comprovante sem publicar segredos ou dados de clientes.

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
