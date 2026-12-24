# Provedores e modelos de IA — Consultas

- `getLLMProvider()` resolve o provedor configurado. `getUsableChain()` resolve a cadeia disponível para fluxos que aplicam fallback.
- `getUsageOverview()` devolve o uso por provedor e por dia (UTC). Os serviços cadastrados no painel somam juntos em `custom`.
- `usageByTenant()` e `usageOfTenant(tenantId)` (`src/modules/ai/tenant-usage.ts`) somam 30 dias de `AiTenantUsageDaily`, a mesma janela de `getUsageOverview()`. `usageCountedFrom()` diz quando a separação por cliente começou, só enquanto ela não cobre os 30 dias. `costMicros` nulo é uso sem preço conhecido.
- `loadAiCosts()` (`src/modules/admin/ai-cost.ts`) junta o gasto ao nome e ao valor que o cliente paga hoje.
- `getDeepSeekBalance()` consulta o saldo do momento na DeepSeek, sem gravar. A API não informa gasto por dia.
- O gasto por dia é calculado em cada chamada (`deepSeekCallCost`, com os preços de `src/modules/ai/deepseek-price.ts`) e somado em `AiUsageDaily.costMicros`. Tokens anteriores a esse registro recebem uma estimativa na leitura, só quando a DeepSeek é o único serviço cadastrado. Quando a tabela de preços da DeepSeek mudar, atualize esse arquivo.
- Na consulta de saldo, o endereço é fixo em `src/modules/ai/balance.ts` para a chave não ir a outro destino.
- `AI_MODELS` fornece o catálogo. O assistente de relatório lê a mesma cadeia e registra tokens sem consumir a cota de mensagens do cliente.
