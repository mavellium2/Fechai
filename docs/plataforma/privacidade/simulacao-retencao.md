# Simulação e execução da retenção por clínica

Em **Configurações → Retenção de dados**, o Dono de uma clínica ativa informa em dias as faixas que quer simular. Campos vazios deixam a categoria fora da contagem. O Fechai aceita inteiros de 1 a 36.500 dias como limite técnico da simulação. Os valores são configurações de teste da clínica. A SEG-18 registra os prazos efetivos e as exceções aprovadas. [Inventário](inventario.md)

| Categoria | Critério da prévia |
| --- | --- |
| Conversas | A última atualização e a última entrada, quando presente, precedem a data de corte. Conversas com mensagens desde o corte ficam fora da contagem. |
| Referências de áudio | Mensagens e comentários de satisfação com referência armazenada e data comprovada anterior ao corte. Duas referências podem apontar para o mesmo arquivo. |
| Eventos de auditoria | Eventos da própria clínica anteriores ao corte, preservados na trilha imutável. [Integridade da trilha](../../administracao/logs/integridade.md) |
| Relatórios mensais | Versões fechadas da clínica, apresentadas como contexto para revisão do impacto. [Relatório mensal](../../resultados/relatorio-mensal/_index.md) |

O corte é o horário da simulação menos a quantidade informada de períodos de 24 horas. Conversas e áudios de teste ficam fora. A idade da referência usa a data da mensagem ou do comentário. A data de transcrição e a origem de cópias externas exigem evidência separada. `LoginAttempt` entra na decisão de retenção da plataforma, pois a tabela não tem campo de conta.

**Simular agora** calcula as contagens com os valores salvos. O worker calcula um resumo diário às 06:00 UTC para as clínicas com pelo menos um prazo preenchido. O registro da revisão usada, dos prazos e das contagens é feito na mesma transação que a marca de conclusão diária. O histórico e o CSV da clínica mostram o resumo a quem tem permissão de auditoria.

## Ativação no worker

O padrão é simular. O Dono salva os prazos e confere o número da revisão no painel. A aprovação da SEG-18 deve registrar a clínica, os prazos, o gatilho de cada prazo, as exceções e a decisão sobre cópias, relatórios e guarda obrigatória. Registre os responsáveis e a evidência da decisão em local restrito. [Solicitação de eliminação e matriz de decisão](eliminacao-titular.md)

Configure `PRIVACY_RETENTION_APPROVALS` no worker com as decisões vigentes. O exemplo abaixo usa dados fictícios para apresentar o formato do JSON.

```json
{
  "clinics": [
    {
      "tenantId": "clinica-de-teste",
      "revision": 3,
      "conversationDays": 365,
      "audioDays": 60,
      "auditDays": null,
      "decision": "PRIV-123",
      "exceptLeadIds": ["contato-em-revisao"]
    }
  ],
  "loginAttempts": { "days": 90, "decision": "PLAT-456" }
}
```

Use um código da decisão em maiúsculas com hífen e número. Inclua cada clínica uma única vez. Informe os três prazos da revisão salva, incluindo os campos nulos. Use `exceptLeadIds` para excluir fichas da rotina e omita `loginAttempts` quando houver somente decisões de clínicas. A decisão da plataforma sobre login vale para o banco inteiro.

Para aplicar a configuração aprovada, defina `PRIVACY_RETENTION_EXECUTE=true` e recrie o worker. Após a simulação das 06:00 UTC, o worker confere a clínica ativa, a revisão, cada prazo e a simulação do dia. Repete a conferência antes de cada lote. Uma mudança dos prazos pelo Dono suspende a autorização anterior. Para suspender todas as execuções, defina `PRIVACY_RETENTION_EXECUTE=false` e recrie o worker. Uma configuração inválida interrompe o expurgo.

## Alcance e comprovação

- **Conversas.** A rotina trata até 50 conversas por lote. Preserva testes, fichas com protocolo de eliminação, exceções, conversas aguardando atendimento e registros com atividade recente. Substitui os textos das mensagens vencidas, limpa resumo, variáveis e dados de entrada do WhatsApp e remove textos vencidos de análises e comentários. Preserva o cadastro, o opt-out, as categorias de indicadores, os vínculos técnicos e as versões fechadas dos relatórios.
- **Áudio.** O prazo começa na data da mensagem ou comentário. Ative esta categoria somente quando esse gatilho corresponder à decisão. A rotina agrupa referências ao mesmo arquivo, conserva arquivos compartilhados com referências recentes, sem data, em migração ou em revisão e confere as origens e o cache pela rotina da Bunny. A falha mantém a referência para nova tentativa. [Áudio privado](../../atendimento/conversas/audio-privado.md)
- **Auditoria.** `auditDays` sinaliza os eventos que exigem revisão na prévia. A trilha selada exige uma decisão própria de guarda e arquivamento. O papel de execução preserva a cadeia. [Integridade](../../administracao/logs/integridade.md)
- **Tentativas de login.** Uma autorização da plataforma remove em lotes de 50 as tentativas anteriores ao corte. Os bloqueios explícitos de IP permanecem em tabela própria.

Confira o histórico de auditoria da clínica ou seu CSV. O evento `privacy.retention_purged` registra as contagens do lote. `privacy.retention_audio_started` registra o início da conferência de mídia antes da operação externa. A auditoria administrativa recebe `privacy.login_attempts_purged`. Uma falha de auditoria reverte as alterações locais do lote. A remoção de um objeto externo pode já ter ocorrido e a nova tentativa confere a ausência dele antes de liberar as referências.
