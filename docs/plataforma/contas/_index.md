# Cadastro e onboarding

Cria a conta, descobre quem é o cliente e o que ele precisa e leva ao primeiro agente.

| Aspecto | Onde |
| --- | --- |
| Entrada | `/cadastro`, `/onboarding` e [configuração por conversa e áudio](telas.md#configuração-por-conversa-e-áudio) em `/onboarding/conversa` |
| Acesso | Cadastro público e onboarding para a pessoa dona da conta que usa o produto. |
| Código | [Provisionamento](../../../src/modules/tenants/provision.ts), [wizard](../../../src/app/onboarding) |

## Arquivos desta pasta

- [Modelos e regras de negócio](domain.md)
- [Rotas, componentes e operação](telas.md)
- [Leituras e filtros](queries.md)
- [Escritas e validação](actions.md)
- [Padrões de implementação](patterns.md)
- [Mudanças documentadas](changelog.md)

## Para mexer neste módulo, saiba que

- O provisionamento cria conta, usuário dono e configuração inicial numa transação.
- O onboarding conversacional é só de descoberta (`phase: "discovery"` em [fields.ts](../../../src/modules/agent-profile/fields.ts)): tipo de negócio, o que o agente vai fazer, atendimentos separados e o que o cadastro já respondeu por nicho. Ao concluir, `completeDiscovery` marca `Tenant.onboardingCompleted` e leva a sessão de `coletando` a `testando`, sem gravar no agente. O primeiro agente nasce depois, na rota `/primeiro-agente` ([desenho](../../SDD/assistente-de-agente.md#primeiro-agente-decidido-em-23122026)). Os campos `agent` (endereço, horários, serviços, tom…) saem da conversa, mas seus valores ficam preservados na ficha.
- Após o onboarding, [as perguntas de perfil](../../../src/modules/signup/progressive-profile.ts) completam o cadastro. A [ação de salvamento](../../../src/app/(dashboard)/profile-actions.ts) valida contra a pergunta atual, guarda as respostas pessoais em `User.workProfile` e as da clínica em `Tenant.clinicSurvey`. Uma resposta ou adiamento inicia o intervalo de 24 horas. O ticket é uma faixa declarada e não altera o Financeiro.

## Referências

- [Guia técnico](../../../src/modules/tenants/README.md)
- [Configurações](../configuracoes/_index.md)
- [Início](../../painel/inicio/_index.md)
