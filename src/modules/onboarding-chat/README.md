# Onboarding conversacional

O cliente configura o agente conversando; a ficha se preenche ao lado. Spec: [SDD](../../../docs/SDD/onboarding-conversacional.md). Está ligado por padrão para todo negócio, com um roteiro por nicho (`fieldsFor` em `../agent-profile/fields.ts`): clínica odontológica, imobiliária e "outro", que começa pelo campo `businessType` (o que a empresa faz). O nicho sai de `Tenant.businessSegment`; segmento desconhecido ou antigo vira "outro". `ONBOARDING_CHAT=0` volta ao wizard.

| Onde | O quê |
| --- | --- |
| `../agent-profile/fields.ts` | Campos da ficha, validação, obrigatórios e progresso. Campo novo entra aqui. |
| `../agent-profile/service.ts` | Única porta de escrita da ficha, com trilha em `AgentProfileChange`. |
| `tools.ts` | Funções que a IA pode chamar, validadas antes de gravar. |
| `turn.ts` | Um turno: mensagem, IA, funções, eventos da tela. |
| `composer.ts` | `composeAnswer` reúne as escolhas e o texto. [Conversa por áudio](../../../docs/plataforma/contas/telas.md#configuração-por-conversa-e-áudio) usa o mesmo envio após a revisão. |
| `session.ts` | Cria ou retoma a conversa e traz as respostas do cadastro. |
| `clinicorp-import.ts` | Preenche a ficha com o cadastro do Clinicorp conectado no chat. |
| `source-*.ts` | Preenche a ficha a partir de site, PDF e foto (com trava contra SSRF). |
| `agent-config.ts` · `apply.ts` | Transformam a ficha na configuração do agente principal. |
| `test-*.ts` | Conversa de teste e correções. |
| `activation*.ts` | WhatsApp, ativação e pedido de ajuda. |
| `prompt.ts` · `llm.ts` | Instruções da IA e a cadeia de modelos de `/admin/configuracoes/modelos-de-ia`. |

## Regras que não podem quebrar
- A IA nunca escreve no banco: pede por função, e o servidor valida.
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
`coletando` → `testando` → `conectando` → `conectado` → `ativo`. Cada etapa depois da conversa é um componente em `app/onboarding/conversa/stages/`.

- A ficha só é aplicada em conta que não concluiu o onboarding, e reaplicar sobrescreve ajustes feitos em /agentes.
- O agente fica desligado até "Ativar o agente"; conectar o número não ativa. Ativar exige o provedor confirmar a conexão.
- Nenhum envio automático ao paciente é ligado (follow-up, lembretes e confirmações).
- O que vem de site ou arquivo só preenche campo vazio, nunca sensível, e entra "a confirmar".

## Falta
Modo formulário, pausa com follow-up, métricas (inclusive o primeiro contato real respondido), modo de início, planilha e subpáginas nas fontes.
