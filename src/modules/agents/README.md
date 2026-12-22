# agents

Cadastro dos agentes de uma conta: quantos ela pode ter, listar, criar e a configuração de follow-up de cada um. Separado do [motor](../agent-engine/README.md), que só executa.

- `manage.ts`: toda leitura ou gravação por id vindo da URL passa por aqui, para garantir que o agente é da conta. O teto vem do plano.

Não responde mensagens e não conhece ferramentas nem prompt.
