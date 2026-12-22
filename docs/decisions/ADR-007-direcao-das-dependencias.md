# ADR-007: direção das dependências entre módulos

**Data:** 2026-12-22 · **Status:** adotado na branch `codex/lgpd-protecao-dados`

## Contexto

O projeto tinha 29 pares de módulos em que cada um importava do outro. Num ciclo não dá para mudar, testar ou entender um lado sem o outro. Quase todos nasceram de arquivos guardados no lugar errado: o fuso horário morava na agenda, o formato de template da Meta morava em disparos e a conversa morava no motor do agente.

## Decisão

Um módulo importa da própria camada ou das de baixo. Esta é a direção para código novo; as exceções de hoje estão listadas adiante. Da base para o topo:

| Camada | Módulos | Papel |
| --- | --- | --- |
| 1. Infraestrutura | `src/lib` | Banco, sessão, fuso (`time.ts`), formatação. Sem regra de negócio. |
| 2. Base | `audit`, `auth`, `units`, `tenants`, `billing`, `ai`, `voice`, `report-events` | Conta, trilha e serviços usados por todos. |
| 3. Canal | `whatsapp` | Transporte: conexões, provedores, telefone, formato de template. |
| 4. Domínio | `crm`, `scheduling`, `contacts`, `campaigns`, `opportunities`, `team`, `knowledge-base`, `follow-up`, `agents`, `lead-insights` | Regras do negócio. |
| 5. Coordenação | `agent-engine`, `broadcasts`, `inbound`, `satisfaction`, `admin` | Juntam vários domínios num fluxo. |
| 6. Leitura | `reports`, `campaign-reports` | Só consultam e calculam. |

Escolhas que não são óbvias:

- **Conversa e transbordo ficam em `crm`**, e não num módulo novo. `handoff-panel` e `handoff-sla` já estavam lá, e um módulo à parte criaria o ciclo `conversa <-> crm`.
- **Quem precisa que a IA responda fica em `agent-engine`**: `return-to-ai`, `handoff-group` e `handoff-auto-return`. O `crm` não conhece o motor.
- **A entrada de mensagens é o módulo `inbound`.** O `whatsapp` não sabe o que é feito com a mensagem.
- **Quem grava eventos de relatório usa `report-events`**, sem depender de `reports`.

## Ciclos que continuam

Sobraram 6 pares. Eles são relações reais do negócio, e desfazê-los muda código que grava dados:

| Par | Motivo | Caminho |
| --- | --- | --- |
| `campaigns <-> scheduling` | `createAppointment` confere a campanha antes de gravar | Receber a checagem por parâmetro |
| `crm <-> scheduling` | Marcar consulta move a etapa do lead | Mover a etapa em quem coordena os dois |
| `crm <-> opportunities` | A oportunidade acompanha a etapa do lead | Unir numa única operação de mudança de etapa |
| `crm <-> team` | Desativar alguém transfere os atendimentos | Subir a coordenação para a action da equipe |
| `broadcasts <-> campaigns` | A resposta ao disparo atribui a campanha | Levar a atribuição para `inbound` |
| `lead-insights <-> reports` | Os dois usam as mesmas evidências do mês | Extrair as evidências para um módulo de leitura |

## Exceções que não formam ciclo

Conferidas em 22/12/2026. Não aumente esta lista; corrija quando mexer no trecho.

- `audit` e `billing` usam `team/members`; `tenants` usa `agent-engine` e `whatsapp` no onboarding; `product-usage` usa `reports` e `client-profile`.
- `campaigns` usa `broadcasts/funnel`; `contacts` usa `bitrix` na exclusão de dados.
- `follow-up/compose` usa peças de texto do `agent-engine`.
- `inbound` grava o lead de anúncio em `campaign-reports/record`.

## Consequências

- Ciclo novo é apontado por `medir.mjs --base`, que roda no workflow Seguranca.
- Muitos caminhos mudaram. O histórico de cada arquivo continua acessível com `git log --follow`.
