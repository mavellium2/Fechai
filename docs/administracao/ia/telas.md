# Provedores e modelos de IA — Telas

- `/admin/configuracoes/modelos-de-ia` administra modelos, cadeia e credenciais e inclui teste de modelo e indicadores de uso.
- **Quem responde**: `FallbackChain` lista quem responde primeiro e quem assume, e inclui o teste (`ModelTest`), que usa a ordem salva. A ordem muda arrastando pela alça ou pelas setas. `ChainStep` mostra os campos só em **Editar**. As mudanças (`useChainDraft`) valem depois de salvar. `CooldownSetting` define a espera quando a cota acaba.
- **Chaves**: `CredentialsManager` separa as chaves cadastradas das chaves do servidor. A página informa só se a chave do servidor existe, nunca o valor. A remoção pede confirmação e avisa quando não há outra chave para assumir.
- **Uso**: `UsagePanel` mostra o saldo da DeepSeek, o gasto e os tokens por dia (`DailyUsageChart`), o gasto por cliente (`ClientCosts`) e os provedores ordenados pelo consumo de 30 dias. `ClientCosts` lista quem usou a IA em 30 dias, do maior gasto para o menor, ao lado do que paga hoje, e abre **Plano e limites** do cliente. O custo fica em dólar e o valor pago em real, sem conversão. O saldo aparece quando há uma chave cadastrada com endereço `api.deepseek.com`.
- **Catálogo**: `ModelPicker` define o modelo usado enquanto não há ordem salva.
