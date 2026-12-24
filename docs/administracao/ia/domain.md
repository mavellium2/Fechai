# Provedores e modelos de IA — Domínio

- `LLMProvider`, `LlmMessage`, `LlmToolSchema` e `LlmResult` são os contratos do módulo. `AiError` distingue falha de provedor, autenticação e limites.
- `AiSetting` guarda configuração global. O catálogo associa modelos a provedor, limites e custo.
- `AiUsageDaily` soma tokens e custo de toda a plataforma, por provedor e dia (UTC). `AiTenantUsageDaily` guarda a parte que tem cliente, com os mesmos contadores. A soma dos clientes pode ser menor que o total: o teste de modelo do admin não tem cliente, e excluir uma conta apaga só a parte dela.
- O gasto cobre as respostas de texto: atendimento, simulações, resumos, follow-up, pesquisa de satisfação, onboarding, assistente, montagem do prompt e relatório mensal. Voz, transcrição de áudio e vetores da base de conhecimento não são medidos.
