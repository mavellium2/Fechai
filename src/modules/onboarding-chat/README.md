# Onboarding conversacional

O onboarding só descobre o cliente: a conversa pergunta o que a empresa faz e o que o agente vai fazer, e o resumo “Seu negócio” se preenche ao lado. O primeiro agente é criado depois, em `/primeiro-agente` ([desenho](../../../docs/SDD/assistente-de-agente.md)). Spec: [SDD](../../../docs/SDD/onboarding-conversacional.md). Está ligado por padrão para todo negócio, com um roteiro por nicho (`fieldsFor` em `../agent-profile/fields.ts`): clínica odontológica, imobiliária e "outro", que começa pelo campo `businessType` (o que a empresa faz). O nicho sai de `Tenant.businessSegment`; segmento desconhecido ou antigo vira "outro". `ONBOARDING_CHAT=0` volta ao wizard.

| Onde | O quê |
| --- | --- |
| `../agent-profile/fields.ts` | Campos da ficha, validação, obrigatórios e progresso. Campo novo entra aqui, com `phase`: `discovery` (o onboarding pergunta; `discoveryFields`, `missingDiscoveryFields`, `discoveryProgress`) ou `agent` (configura o agente, fica fora desta conversa e é do assistente). |
| `../agent-profile/service.ts` | Única porta de escrita da ficha, com trilha em `AgentProfileChange`. |
| `tools.ts` | Funções que a IA pode chamar, validadas antes de gravar. |
| `turn.ts` | Um turno: mensagem, IA, funções, eventos da tela. |
| `composer.ts` | `composeAnswer` reúne as escolhas e o texto. [Conversa por áudio](../../../docs/plataforma/contas/telas.md#configuração-por-conversa-e-áudio) usa o mesmo envio após a revisão. |
| `session.ts` | Cria ou retoma a conversa e traz as respostas do cadastro. |
| `clinicorp-import.ts` | Preenche a ficha com o cadastro do Clinicorp conectado no chat. |
| `source-*.ts` | Preenche a ficha a partir de site, PDF e foto (com trava contra SSRF). |
| `finish.ts` | `completeDiscovery`: confere a descoberta, conclui `Tenant.onboardingCompleted` e leva a sessão a `testando`. Não grava no agente. |
| `agent-config.ts` · `apply.ts` | Transformam a ficha na configuração do agente principal (usado pelo teste; a configuração nova vem do assistente). |
| `test-*.ts` | Conversa de teste e correções. |
| `activation*.ts` | WhatsApp, ativação e pedido de ajuda. |
| `prompt.ts` · `llm.ts` | Instruções da IA e a cadeia de modelos de `/admin/configuracoes/modelos-de-ia`. |

## Regras que não podem quebrar
- A IA nunca escreve no banco: pede por função, e o servidor valida.
- A IA só pergunta e grava campos `discovery`; `definir_campo` recusa os de `agent`. Site, PDF, foto e Clinicorp podem preencher campos `agent` vazios como “a confirmar”, mas a ficha do onboarding não os mostra.
- Campo sensível (preço, objetivo, quando chamar a equipe) só é gravado com `confirmed: true`. Quem marca é a IA, então a ficha ao lado é a conferência do cliente.
- Campo editado à mão só muda pela IA com confirmação.
- Valor "a confirmar" não conta no progresso.
- Dinheiro em centavos.
- Usuário e token do Clinicorp só entram pelo formulário (`/api/onboarding/clinicorp`), nunca pela conversa.
- O que vem do Clinicorp só preenche campo vazio e entra "a confirmar". CPF, e-mail e dado de paciente não são guardados.
- Convênios não vêm do Clinicorp (as tabelas de preço não os identificam); a conversa pergunta.
- Clinicorp, `oferecer_clinicorp` e o limite fixo de diagnóstico são só da clínica. Nos outros nichos a função nem é oferecida à IA.
- Falha ao ler site ou arquivo sempre diz o motivo em palavras simples e se o problema é do arquivo ou nosso (`source-files.ts`, `readFailureMessage`). O detalhe técnico vai só para o log.

## Etapas
`coletando` → `testando` → `conectando` → `conectado` → `ativo`. Aqui só existe `coletando` (fontes e revisão da descoberta); as demais viram o passo a passo de `/primeiro-agente`, e `/onboarding/conversa` redireciona para lá quando a sessão já saiu de `coletando`.

- Concluir a descoberta não aplica ficha nenhuma ao agente. `completedAt` da sessão só vem quando o agente for ativado.
- O agente fica desligado até "Ativar o agente"; conectar o número não ativa. Ativar exige o provedor confirmar a conexão.
- Nenhum envio automático ao paciente é ligado (follow-up, lembretes e confirmações).
- O que vem de site ou arquivo só preenche campo vazio, nunca sensível, e entra "a confirmar".

## Falta
Modo formulário, pausa com follow-up, métricas (inclusive o primeiro contato real respondido), modo de início, planilha e subpáginas nas fontes.
