# Roteiros de perguntas — cadastro, onboarding e primeiro agente

23 de dez. de 2026 · Extraído do código. Fonte de cada roteiro no topo da seção.

O cliente passa por três roteiros, nesta ordem:

1. **Cadastro** (`/cadastro`): cria a conta.
2. **Onboarding** (`/onboarding/conversa`): descobre o negócio e o que o agente vai fazer.
3. **Primeiro agente** (`/primeiro-agente`): configura o agente conversando com o assistente.

---

## 1. Cadastro

Fonte: [questions.ts](../../src/modules/signup/questions.ts) e [CadastroForm.tsx](../../src/app/(auth)/(guest)/cadastro/CadastroForm.tsx). Telas: tipo de negócio → você → negócio → (rotina) → como conheceu.

### Tela 1 — Tipo de negócio
- Qual é o seu negócio? Clínica odontológica · Imobiliária · Outro (com texto livre).

### Tela 2 — Você
- Nome · E-mail · Senha e confirmação · Telefone com DDD · Função (fora de clínica, "Dono(a) / Dentista" aparece como "Dono(a)"; "Outro" pede texto).

### Tela 3 — O negócio
Em todos: nome do negócio, estado e cidade. Depois, por tipo:

**Clínica**
- Quantos dentistas? Só eu · 2 a 3 · 4 a 10 · Mais de 10
- Quantas pessoas na recepção/atendimento? Nenhuma · 1 · 2 a 3 · 4 ou mais

**Imobiliária**
- Quantos corretores? Só eu · 2 a 5 · 6 a 15 · Mais de 15
- Trabalha com: Venda · Locação · Os dois

**Outro** (a conta termina aqui, sem tela de rotina)
- Tamanho da equipe: Só eu · 2 a 5 · 6 a 15 · Mais de 15
- Maior dor hoje (até 2): Demora pra responder · Lead não vira cliente · Cliente some depois do orçamento · Cliente falta ao horário marcado · Não sei de onde vêm os clientes

### Tela 4 — Como vocês trabalham (só clínica e imobiliária)

**Clínica**
- Quem responde o WhatsApp hoje? Recepção · Dentista/dono · CRC/comercial · Quem estiver livre
- Onde fica a agenda? (opcional) Papel · Planilha · Google Agenda · Software
- Qual software? (se "Software"; opcional) Clinicorp · Simples Dental · Dental Office · Outro
- De onde vêm os pacientes? (opcional, várias) Instagram · Google · Indicação · Anúncio pago · Convênio
- Como atendem? (opcional) Só particular · Particular e convênio · Mais convênio
- Principais tratamentos (opcional, vários) Implante · Ortodontia · Estética/lentes · Clínico geral · Harmonização
- Maior dor hoje (até 2): Pacientes faltam · Lead não agenda · Paciente some depois do orçamento · Demora pra responder · Não sei de onde vêm os pacientes

**Imobiliária**
- Quem responde o WhatsApp hoje? Cada corretor no próprio número · Número central/recepção · Dono
- Onde ficam os leads? Só no WhatsApp · Planilha · CRM
- Qual CRM? (se "CRM") Kenlo · Jetimob · Imoview · Outro
- De onde vêm os clientes? (várias) Portais (ZAP, VivaReal, OLX) · Instagram · Indicação · Anúncio pago · Placa
- Tipo de imóvel (vários): Residencial · Comercial · Alto padrão · Popular/MCMV · Rural
- Maior dor hoje (até 2): Lead demora pra ser atendido · Lead de portal ruim · Corretor não dá retorno · Cliente não aparece na visita · Não sei quantos leads perco

### Última tela — Como conheceu o fechai
- Escolha uma opção (com texto livre em "Outro").

---

## 2. Onboarding (descoberta)

Fonte: [discovery.ts](../../src/modules/onboarding-chat/discovery.ts), [session.ts](../../src/modules/onboarding-chat/session.ts) e [fields.ts](../../src/modules/agent-profile/fields.ts) (campos com `phase: "discovery"`). O roteiro é fixo: botões gravam direto, sem IA. A IA só entra quando o cliente escreve com as próprias palavras. O que o cadastro já respondeu entra "a confirmar" e vira a pergunta "Continua assim?".

### Abertura (texto fixo)
> Oi, {nome}! Este é o onboarding do Fechai. O Fechai coloca um agente de IA para atender os {pacientes/clientes} {da sua clínica/imobiliária/empresa} no WhatsApp [...] Antes de tudo, quero entender [...]

### Clínica odontológica
1. **Necessidade.** "No cadastro você disse que a maior dor é “{dor}”. O agente é para resolver isso, tem mais coisa para ele fazer, ou é para outra coisa?"
   Botões: Resolver essa dor · Isso e mais coisas · É para outra coisa.
   - "Resolver essa dor" grava as tarefas ligadas à dor (faltas → confirmar consultas; lead não agenda → agendar; some após orçamento → retomar; demora → tirar dúvidas; origem desconhecida → qualificar).
   - "Isso e mais coisas" abre a lista de tarefas. "É para outra coisa" pede texto livre.
2. **Tarefas.** "O que você quer que o agente faça?" (várias) Tirar dúvidas · Agendar consultas · Confirmar consultas e reduzir faltas · Retomar quem sumiu depois do orçamento · Qualificar contatos novos · Pós-consulta e retorno.
3. **Atendimentos separados.** "Algum atendimento precisa ficar separado do principal?" Não, é um atendimento só · Outra unidade com número próprio · Uma campanha com atendimento diferente · Outro público, que não são pacientes.
   - Em seguida o sistema recomenda quantos agentes a conta precisa.
4. **Conexão com o Clinicorp** (só se usa Clinicorp ou não informou a agenda): oferta para conectar; dá para pular.
5. **Atendimento.** "Vocês atendem particular, convênio ou os dois?" Só particular · Particular e convênio · Mais convênio. (Vem do cadastro: "Continua assim?")
6. **Tratamentos.** "Quais são os tratamentos principais?" Implante · Ortodontia · Estética/lentes · Clínico geral · Harmonização. (Vem do cadastro: "É só isso, ou tem outros?")

### Imobiliária
1. Necessidade (mesma pergunta da dor, com as dores da imobiliária).
2. **Tarefas.** Tirar dúvidas sobre os imóveis · Agendar visitas · Confirmar visitas e reduzir faltas · Retomar quem parou de responder · Qualificar contatos novos.
3. **Atendimentos separados** (mesmas opções; "outro público" fala de clientes).
4. **Operação.** "Vocês trabalham com venda, locação ou os dois?" Venda · Locação · Venda e locação. (Vem do cadastro.)
5. **Tipos de imóvel.** "Com que tipos de imóvel vocês trabalham?" Residencial · Comercial · Alto padrão · Popular/MCMV · Rural. (Vem do cadastro.)

### Outro
1. **O que a empresa faz.** "O que a sua empresa faz e quem são os seus clientes?" (texto livre; se o cadastro tem o ramo, a pergunta o cita).
2. **Necessidade e tarefas.** "E o que você quer que o agente faça?" Tirar dúvidas · Agendar horários · Confirmar horários e reduzir faltas · Retomar quem sumiu depois do orçamento · Qualificar contatos novos · Pós-venda e retorno.
3. **Atendimentos separados** (mesmas opções).

### Fim
- "Pronto, já conheço o seu negócio! Confira o resumo ao lado. Quer ajustar alguma coisa?" Botão **Criar meu primeiro agente**.
- Fontes opcionais em qualquer momento: site, PDF ou foto para preencher a ficha (entra "a confirmar").
- Fora do roteiro: se o cliente descreve um uso que não é atendimento ao público do nicho, o chat explica e orienta a falar com a equipe da Mavellium.

---

## 3. Primeiro agente

Fonte: [first-agent.ts](../../src/modules/agent-assistant/chat/first-agent.ts). O assistente conduz uma pergunta por vez, em linguagem comum. Cada resposta vira uma proposta com cartão (antes, depois, **Aplicar**, **Testar**, **Cancelar**). Só a saudação é texto fixo; o resto o modelo conduz seguindo esta ordem.

### Saudação (texto fixo)
> Oi! Vou te ajudar a deixar seu primeiro agente pronto, uma pergunta por vez. Pelo que você me contou ({até dois itens da descoberta}), já sei por onde começar.
> Primeira: como ele vai se chamar e com que tom de voz deve falar? — Formal · Próximo e educado · Descontraído

### Ordem da entrevista
| # | Pergunta | Grava em |
| --- | --- | --- |
| 1 | Nome do agente e tom de voz | `persona` (agentName, tone) |
| 2 | O que o agente pode e não pode falar de preço (Sim · Só "a partir de" · Não) | `business_info` (canQuotePrice) |
| 3 | Serviços e preços | `business_info` (services, em centavos) |
| 4 | Endereço, horários de atendimento por dia e formas de pagamento | `business_info` (address, payment) e `schedule` (hours) |
| 5 | Quando chamar a equipe | `handoff_human` (groupReason). O grupo de aviso é escolhido pelo dono na tela |
| 6 | Conferência final: resumo do que ficou configurado e do que falta | só leitura |

### Regras da entrevista
- Uma proposta por vez. Só passa para a próxima depois que o dono aplicar ou recusar a atual.
- O dono pode pular qualquer etapa ou mudar de assunto.
- Follow-up e lembretes ficam desligados. Só liga se o dono pedir, com confirmação explícita no cartão.
- O agente segue desligado até o dono clicar em **Ativar**.

### Depois da entrevista (passos ao lado do chat)
1. **Testar** a conversa com o agente.
2. **Conectar o WhatsApp** (QR ou Meta).
3. **Ativar** o agente. "Conectar depois" libera o painel com o agente desligado.

---

## Observações

- A ficha antiga do onboarding também perguntava: endereço, horário, serviços, convênios aceitos, avaliação (gratuita ou paga e valor), urgência, dentistas, regiões atendidas, o que perguntar ao contato (imobiliária), visitas, distribuição dos contatos, pagamento, nome do agente, tom, preço, objetivo e quando chamar a equipe. Esses campos continuam definidos, mas saíram do onboarding. O assistente do primeiro agente ainda não cobre todos: **avaliação, urgência, dentistas, regiões, o que perguntar ao contato, visitas, distribuição dos contatos e objetivo da conversa não têm pergunta no roteiro do primeiro agente**.
- A pergunta sobre convênios só era feita em atendimento misto ou por convênio. Essa regra não foi portada para o assistente.
