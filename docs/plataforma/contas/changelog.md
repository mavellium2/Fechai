# Cadastro e onboarding — Histórico

## 2026-12-23 — Onboarding só de descoberta

- A conversa de `/onboarding/conversa` pergunta e grava só os campos de descoberta (`discoveryFields`); a ficha lateral, o progresso e os obrigatórios contam só eles. Endereço, horários, serviços, pagamento, convênios, tom, nome, objetivo e transbordo deixaram a conversa, e as funções da IA para eles (`salvar_servicos`, `definir_horario`, `definir_regra_humano`, `adicionar_conhecimento`) foram retiradas. Leitura de site, PDF, foto e Clinicorp ainda preenche esses campos como "a confirmar", para o assistente do primeiro agente.
- O fim da conversa chama `completeDiscovery` (a tela redireciona a `/primeiro-agente`) no lugar de `applyProfileToAgent`. Sai o resumo do agente (`getAgentSummary`, `summarize`).
- Com o chat ligado, o painel manda toda conta com onboarding incompleto a `/onboarding`, mesmo sem agente. `ONBOARDING_CHAT=0` mantém a regra antiga.

## 2026-12-18 — Configuração por conversa para todos os negócios

- A configuração por conversa abre para toda conta, não só para clínica. Cada tipo de negócio tem o próprio roteiro em [fields.ts](../../../src/modules/agent-profile/fields.ts): **Clínica** como antes; **Imobiliária** pergunta operação, tipos de imóvel, regiões, o que perguntar ao contato e quem marca a visita; **Outro** começa descobrindo o que a empresa faz e quem são os clientes, e usa isso como ramo do agente. O Clinicorp e o limite fixo de diagnóstico ficam só na clínica.
- O envio de site, PDF ou foto explica o motivo de cada falha (arquivo com senha, corrompido, escaneado, grande demais, IA sobrecarregada, tempo esgotado) e diz quando o problema não é o arquivo.
- A janela "Como você atua na equipe?" não pergunta de novo a função informada no cadastro. Quem marcou "Dono(a) / Dentista" fica como Dono(a) e responde só o tempo na função e a faixa etária.

## 2026-12-16 — Envio das opções e conversa por áudio

O botão principal e Enter consideram a seleção da pergunta atual. O chat e o teste aceitam gravação, arquivo de áudio e leitura da resposta. A pessoa revisa a transcrição antes de enviá-la. [Controles](telas.md#configuração-por-conversa-e-áudio) · [Validações](actions.md)

## 2026-12-15 — Perfil por pessoa e perguntas da clínica

- No primeiro acesso ao painel, cada usuário pode informar função, tempo na função e faixa etária opcional. A função declarada não concede acesso.
- Em Início e Configurações, o dono de uma clínica odontológica recebe uma pergunta por vez. O painel aproveita o cadastro e o perfil administrativo e permite adiar por 24 horas.
- Em Admin → Clientes, o perfil mostra as respostas da clínica e dos usuários ativos. O suporte em personificação não recebe perguntas.

## 2026-12-09 — Quem entra por convite, retomada e ficha preenchida

E-mail que já tem conta, e-mail convidado e a função Recepção não criam empresa. O cadastro retoma de onde parou e pode mandar um lembrete por WhatsApp (desligado sem `SIGNUP_FOLLOWUP_TENANT_ID`). Na tela 4 da clínica só “quem responde o WhatsApp” e “maior dor” são obrigatórias. As respostas preenchem a ficha do cliente. Modelo novo `SignupDraft`: `db push` + `generate` na web e no worker.

## 2026-12-09 — Aceite, autorização e proteção contra conta falsa

Aceite dos Termos e da Privacidade com data e versão, autorização de contato por WhatsApp, Cloudflare Turnstile e confirmação de e-mail cobrada antes de conectar o WhatsApp.

## 2026-12-09 — Perguntas por tipo de negócio

Clínica, imobiliária e demais negócios passam a responder perguntas próprias (equipe, rotina, origem dos clientes e maior dor). CNPJ, endereço completo, segundo telefone e a escolha de afiliado saíram da tela.

## 2026-12-09 — Tipo de negócio abre o cadastro

O primeiro passo pergunta qual é o negócio (Clínica odontológica, Imobiliária ou Outro) e grava em `Tenant.businessSegment`. Substitui a lista de segmentos que ficava no fim.

## 2026-12-09 — Primeiro passo identifica a pessoa

O passo 1 do cadastro passou a pedir nome, e-mail, senha, telefone e função, para sabermos quem criou a conta. O nome do negócio foi para o passo 2.

## 2026-12-02 — Regras do cadastro no guia da área

Validação de CNPJ, campos “Outro”, preenchimento por CEP e estados do campo de cidade passaram do `AGENTS.md` para as páginas de domínio, ações e padrões.

## 2026-11-23 — Guia por funcionalidade

Incluído o mapa de domínio, telas, consultas, ações e padrões desta área.
