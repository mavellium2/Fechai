# Provedores e modelos de IA — Padrões

- Implemente provedores com `LLMProvider` e ligue a seleção em `createProvider`. Use `embedTexts` para vetores e preserve a dimensão esperada pela coluna.
- Depois de cada resposta, grave o consumo com `recordUsage(provider, usage, tenantId)`. O cliente é obrigatório na assinatura: passe a conta de quem usou, mesmo quando a ação é do admin (relatório mensal). `null` só para uso da própria plataforma.
- A UI trabalha com metadados seguros de credencial. Resolva o segredo no servidor com `resolveSecret`.
