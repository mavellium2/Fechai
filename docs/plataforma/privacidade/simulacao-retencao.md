# Simulação de retenção por clínica

Em **Configurações → Retenção de dados**, o Dono de uma clínica ativa informa em dias as faixas que quer simular. Campos vazios deixam a categoria fora da contagem. O Fechai aceita inteiros de 1 a 36.500 dias como limite técnico da simulação. Os valores são configurações de teste da clínica. A SEG-18 registra os prazos efetivos e as exceções aprovadas. [Inventário](inventario.md)

| Categoria | Critério da prévia |
| --- | --- |
| Conversas | A última atualização e a última entrada, quando presente, precedem a data de corte. Conversas com mensagens desde o corte ficam fora da contagem. |
| Referências de áudio | Mensagens e comentários de satisfação com referência armazenada e data comprovada anterior ao corte. Duas referências podem apontar para o mesmo arquivo. |
| Eventos de auditoria | Eventos da própria clínica anteriores ao corte, preservados na trilha imutável. [Integridade da trilha](../../administracao/logs/integridade.md) |
| Relatórios mensais | Versões fechadas da clínica, apresentadas como contexto para revisão do impacto. [Relatório mensal](../../resultados/relatorio-mensal/_index.md) |

O corte é o horário da simulação menos a quantidade informada de períodos de 24 horas. Conversas e áudios de teste ficam fora. A idade da referência usa a data da mensagem ou do comentário. A data de transcrição e a origem de cópias externas exigem evidência separada. `LoginAttempt` entra na decisão de retenção da plataforma, pois a tabela não tem campo de conta.

**Simular agora** calcula as contagens com os valores salvos. O worker calcula um resumo diário às 06:00 UTC para as clínicas com pelo menos um prazo preenchido. O registro da revisão usada, dos prazos e das contagens é feito na mesma transação que a marca de conclusão diária. O histórico e o CSV da clínica mostram o resumo a quem tem permissão de auditoria.

O expurgo efetivo depende da decisão da SEG-18 e da eliminação da SEG-15. Antes de ativá-lo, defina o tratamento de dados compartilhados, referências em relatórios fechados, áudios e cópias mantidas por terceiros. [Solicitação de eliminação e matriz de decisão](eliminacao-titular.md)
