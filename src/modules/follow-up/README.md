# follow-up

Configuração e texto das retomadas automáticas. O envio é do [worker](../../../workers/follow-up-worker/README.md#follow-up-em-esteira-scants).

- `config.ts`: as duas esteiras (parou de responder e disse que não), limites, janela de envio (horas e dias da semana; padrão 8h às 18h, segunda a sexta, e janela já salva sem dias vale todo dia), leitura e validação. Puro, usado também pela tela.
- `compose.ts`: `composeFollowUp` reescreve a etapa com IA, na voz do agente. Conta na cota do plano.

A configuração é por agente, em `TenantAction.config` com a chave `follow_up`.
