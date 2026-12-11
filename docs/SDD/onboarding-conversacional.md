# SDD — Onboarding conversacional do Fechai
9 de dez. de 2026 · @Mavellium
Visão geral
Depois de criar a conta, o cliente configura o agente conversando com uma IA de onboarding. Ela pergunta, oferece opções, recebe textos, links e documentos, e preenche a ficha do agente enquanto a conversa acontece.
Problema. Um formulário longo de configuração trava o cliente antes de ele ver valor. E uma IA que fala como bot de menu é a dor que as clínicas já relatam com concorrentes. O onboarding conversacional resolve as duas coisas: configura o agente e serve de demonstração da qualidade da IA.
Métrica de ativação. A IA responde o primeiro paciente/cliente real no WhatsApp. Meta: em até 10 minutos de onboarding, sem contar a conexão com a Meta.
Escopo
• Chat de onboarding com IA, com a ficha do agente ao vivo ao lado
• Entradas: opções clicáveis, texto livre, link do site e documentos (PDF e imagem)
• Roteiro por nicho: clínica odontológica, imobiliária e outro
• Teste do agente no mesmo chat, com correção de respostas
• Conexão do WhatsApp pela API oficial (Embedded Signup), com opção de ajuda humana
• Modo formulário como alternativa, sobre a mesma ficha
Fora de escopo
• Cadastro da conta (já especificado em "Criar conta")
• Planos e cobrança
• Convite de equipe (só o atalho no fim do onboarding)
• Fluxo do afiliado
Experiência do usuário
A tela tem duas colunas: o chat à esquerda e a ficha do agente à direita. A ficha se preenche ao vivo, e o cliente pode clicar em qualquer campo para corrigir. No celular, a ficha vira uma aba ("Ver meu agente") acima do chat.
Entradas aceitas no chat
• Botões de opção (única ou múltipla), sempre com "Outro" abrindo texto livre
• Texto livre
• Link do site, que a IA lê e resume
• Upload de PDF, imagem ou planilha (tabela de preços, convênios, lista de serviços), até 10 MB por arquivo
Etapas
1.  Boas-vindas. A IA cumprimenta pelo nome, cita a maior dor escolhida no cadastro e diz que são cerca de 10 minutos.
2.  Fontes. Pergunta se há site ou material pronto (tabela de preços, lista de convênios) e oferece "Enviar arquivo". A IA extrai o que conseguir e mostra na ficha. Sem nada disso, segue perguntando no chat.
3.  Revisão do extraído. A IA confirma em blocos o que encontrou ("Achei estes horários, estão certos?").
4.  Lacunas. A IA pergunta só os campos obrigatórios que ainda faltam.
5.  Personalidade. Nome do agente, tom de voz, se pode falar preço.
6.  Limites. Quando passar para um humano e o que o agente nunca faz.
7.  Teste. "Seu agente está pronto. Quer falar com ele como se fosse um paciente?" A IA troca de papel e responde como o agente da clínica, com perguntas sugeridas do nicho. Cada resposta tem "Corrigir", e a correção vira conhecimento do agente.
8.  Conexão do WhatsApp. Pede a confirmação do e-mail, se faltar. Mostra o botão do Embedded Signup e o botão "Quero ajuda da Mavellium", que agenda 15 minutos.
9.  Modo de início. O padrão é "Responder fora do horário de atendimento". As outras opções são "Responder sempre" e "Só sugerir respostas para a equipe".
10.  Primeira vitória. O painel abre com uma oportunidade ligada à maior dor e com o atalho "Convidar equipe" (se a equipe tiver mais de 1 pessoa).
Regras de experiência
• Cada resposta é salva na hora. Ao voltar, a conversa continua de onde parou.
• O cliente pode pular qualquer etapa, menos a 4 (campos obrigatórios).
• O link "Prefiro preencher em formulário" abre a mesma ficha em formato de formulário. Os dados são os mesmos, e ele pode voltar ao chat.
• Um indicador "Seu agente está X% pronto" fica sempre visível, calculado pelos campos obrigatórios preenchidos.
• A IA de onboarding fala de forma natural, sem menus numerados, com mensagens curtas e uma pergunta por vez.
Roteiro da IA de onboarding
O roteiro é uma lista fixa de campos por nicho. A IA conduz a conversa livremente, mas só pergunta o que ainda falta e só encerra quando os obrigatórios estão completos. A ordem abaixo é a ordem preferida, mas a IA pode aceitar respostas fora de ordem.
Campos comuns a todos os nichos
Campo
Obrigatório
Como a IA pergunta
Opções
Fontes
Não
"Tem site ou algum material, como tabela de preços? Se mandar, eu já puxo o que der"
Colar link · Enviar arquivo · Não tenho
Endereço
Sim
Confirma o extraído ou pergunta
Texto livre
Horário de atendimento
Sim
Confirma o extraído ou pergunta
Seletor de dias e horários
Serviços/produtos
Sim
Confirma a lista extraída ou pergunta
Lista editável
Nome do agente
Sim
"Como seu agente vai se chamar?"
Sugestões + texto livre
Tom de voz
Sim
"Como vocês falam com os clientes?"
Formal · Próximo e educado · Descontraído
Pode falar preço
Sim
"O agente pode passar valores?"
Sim · Só "a partir de" · Não, só na avaliação
Passar para humano
Sim
"Quando o agente deve chamar alguém da equipe?"
Reclamação · Urgência · Pedido de falar com alguém · Negociação de valor
Objetivo da conversa
Sim
"Qual o objetivo principal do agente?"
Agendar · Qualificar e passar pra equipe · Tirar dúvidas
Perguntas frequentes
Não
"Tem alguma pergunta que chega toda hora?"
Texto livre
Clínica odontológica
Campo
Obrigatório
Opções
Atendimento
Sim
Só particular · Particular e convênio · Mais convênio
Convênios aceitos
Se atender convênio
Lista + texto livre ou arquivo
Avaliação
Sim
Gratuita · Paga (valor) · Não fazemos
Tratamentos principais
Sim
Implante · Ortodontia · Estética/lentes · Clínico geral · Harmonização · Outro
Dentistas
Não
Nome e especialidade de cada um
Pagamento
Não
Pix · Cartão · Parcelamento · Boleto
Urgência odontológica
Sim
Atendemos no dia · Encaixe quando der · Não atendemos
Limite fixo da clínica: o agente nunca dá diagnóstico nem orientação de tratamento. Esse limite não é configurável.
Imobiliária
Campo
Obrigatório
Opções
Operação
Sim
Venda · Locação · Os dois (já vem do cadastro)
Tipos de imóvel
Sim
Residencial · Comercial · Alto padrão · Popular/MCMV · Rural
Regiões atendidas
Sim
Cidades e bairros
Qualificação do lead
Sim
Quais dados o agente coleta: faixa de preço · bairro · quartos · financiamento · prazo
Visitas
Sim
Agente agenda · Agente passa para o corretor
Distribuição de leads
Não
Rodízio · Por região · Sempre o mesmo corretor
Outro
Só os campos comuns, mais "O que sua empresa faz?" em texto livre.
Arquitetura
A IA conversa, mas quem decide o que é gravado é o sistema. A LLM não escreve direto no banco: ela chama funções, e o orquestrador valida cada chamada antes de gravar na ficha.
Componentes
• Tela de onboarding. Chat e ficha ao vivo. Recebe as atualizações da ficha por WebSocket ou SSE.
• Orquestrador. Guarda o estado da sessão, monta o prompt com o roteiro do nicho e a lista do que falta, executa as funções chamadas pela LLM e valida cada uma por schema.
• LLM com tools. Gera as mensagens e chama as funções do contrato. Não guarda estado próprio.
• Extratores. Jobs assíncronos que leem site, PDF e imagem (OCR), e devolvem dados estruturados com um nível de confiança por campo.
• Ficha do agente. A única fonte dos dados de configuração. O chat, o modo formulário e o agente em produção leem dela.
• Simulador do agente. Roda o mesmo agente de produção, com a ficha atual, numa conversa de teste que não sai pelo WhatsApp.
• Conexão WhatsApp. Embedded Signup da Meta. Ao concluir, grava o número, o WABA ID e o token no tenant.
Fluxo de uma mensagem
1.  O cliente envia texto, opção ou arquivo.
2.  O orquestrador grava a mensagem e monta o contexto: roteiro do nicho, ficha atual, campos que faltam e as últimas mensagens.
3.  A LLM responde e pode chamar funções.
4.  O orquestrador valida cada chamada. O que passar é gravado na ficha e enviado para a tela. O que falhar volta para a LLM como erro, para ela perguntar de novo.
5.  A resposta da IA aparece no chat, e a ficha atualiza ao lado.
Modelo de dados
São seis tabelas novas, todas com tenant_id. A ficha do agente é o centro: o resto é histórico e rastreio.
onboarding_sessions
Campo
Tipo
Observação
id
uuid

tenant_id
uuid

user_id
uuid
Quem está fazendo o onboarding
niche
enum
odonto · imobiliaria · outro
status
enum
Ver "Regras de negócio e estados"
current_step
string
Etapa atual do roteiro
mode
enum
chat · form
progress
int
0 a 100, pelos obrigatórios preenchidos
started_at / completed_at
timestamp

onboarding_messages
Campo
Tipo
Observação
id
uuid

session_id
uuid

role
enum
user · assistant · tool · simulated_patient · simulated_agent
content
text

options
jsonb
Botões oferecidos e qual foi escolhido
attachments
jsonb
Arquivos enviados (referência no storage)
tool_calls
jsonb
Funções chamadas e resultado da validação
created_at
timestamp

agent_profiles (ficha do agente)
Campo
Tipo
Observação
id
uuid
Um por tenant
tenant_id
uuid

agent_name / tone
string / enum

can_quote_price
enum
sim · a_partir_de · nao
goal
enum
agendar · qualificar · duvidas
address / business_hours
jsonb

services
jsonb
Lista de serviços, com preço opcional
handoff_rules
jsonb
Quando passar para humano
niche_fields
jsonb
Campos do nicho (convênios, avaliação, regiões, qualificação)
start_mode
enum
fora_do_horario · sempre · sugerir
version
int
Sobe a cada alteração
agent_profile_changes
Cada campo gravado gera uma linha: campo, valor anterior, valor novo, origem (chat · form · extrator · correcao_teste), confiança (quando vier de extrator) e se o cliente confirmou. Serve para auditoria e para desfazer.
knowledge_items
Perguntas e respostas do agente: pergunta, resposta, origem (faq_onboarding · correcao_teste · documento) e status (ativo · inativo). A correção feita no teste cai aqui e alimenta a mesma base da fila de perguntas que o agente não soube responder.
onboarding_sources
Cada fonte enviada: tipo (site · pdf · imagem · planilha), URL ou arquivo, status do job (pendente · processando · ok · erro) e o JSON extraído.
Contratos
Funções da IA de onboarding
Toda função tem schema JSON. O orquestrador valida o payload antes de gravar e devolve ok ou o erro para a LLM. Campos marcados como sensíveis só são gravados com confirmed: true, ou seja, depois de a IA perguntar e o cliente confirmar.
Função
O que faz
Sensível
oferecer_opcoes(pergunta, opcoes[], multipla)
Mostra botões no chat
—
ler_fonte(tipo, url_ou_arquivo)
Dispara o extrator e devolve o source_id
—
definir_campo(campo, valor, origem, confirmed)
Grava um campo simples da ficha
Preço, objetivo, limites
salvar_servicos(lista[])
Substitui a lista de serviços
—
definir_horario(dias[], abre, fecha)
Grava o horário de atendimento
—
definir_regra_humano(gatilhos[])
Grava quando passar para humano
Sim
adicionar_conhecimento(pergunta, resposta, origem)
Cria um item na base
—
iniciar_teste()
Troca o chat para o modo simulador
—
mostrar_conexao_whatsapp()
Mostra os botões de conexão e ajuda humana
—
concluir_onboarding()
Fecha a sessão, se os obrigatórios estiverem completos
—
Exemplo de chamada:
{
  "name": "definir_campo",
  "arguments": {
    "campo": "can_quote_price",
    "valor": "a_partir_de",
    "origem": "chat",
    "confirmed": true
  }
}
Endpoints da API
Método e rota
Uso
POST /onboarding/sessions
Cria ou retoma a sessão do tenant
GET /onboarding/sessions/:id
Estado, mensagens e ficha
POST /onboarding/sessions/:id/messages
Envia texto, opção escolhida ou anexo
GET /onboarding/sessions/:id/stream
SSE com mensagens da IA e atualizações da ficha
PATCH /agent-profile
Edição direta da ficha (clique na ficha ou modo formulário)
POST /onboarding/sessions/:id/sources
Upload de arquivo ou envio de link
POST /onboarding/sessions/:id/simulate
Mensagem no modo teste
POST /onboarding/sessions/:id/corrections
Correção de uma resposta do teste
POST /onboarding/sessions/:id/mode
Troca entre chat e form
POST /whatsapp/embedded-signup/callback
Retorno do Embedded Signup da Meta
Evento do stream quando a ficha muda:
{
  "type": "profile.updated",
  "field": "business_hours",
  "value": { "seg-sex": "08:00-18:00", "sab": "08:00-12:00" },
  "source": "extrator",
  "confidence": 0.82,
  "progress": 60
}
Regras de negócio e estados
A sessão só vai para ativo quando a IA responde a primeira mensagem real no WhatsApp. Esse é o evento de ativação.
Estados da sessão
Estado
Quando entra
Próximo
coletando
Sessão criada logo após o cadastro
testando
testando
Todos os obrigatórios preenchidos e teste iniciado
conectando
conectando
Cliente clicou em conectar o WhatsApp ou pediu ajuda
conectado
conectado
Embedded Signup concluído
ativo
ativo
A IA respondeu o primeiro contato real
—
pausado
24h sem mensagem em qualquer estado antes de conectado
Volta ao estado anterior quando o cliente retorna
Regras
• Obrigatórios antes do teste. iniciar_teste só funciona com todos os obrigatórios preenchidos. Se faltar algo, a IA pergunta.
• Dado extraído precisa de confirmação. Campo vindo de extrator com confiança abaixo de 0,8 aparece na ficha como "a confirmar", e a IA pergunta antes de considerar preenchido.
• Edição manual vence. Se o cliente editou um campo na ficha, a IA não sobrescreve esse campo sem perguntar.
• Confirmação de e-mail. Exigida só para abrir a conexão do WhatsApp. A IA reenvia o link se precisar.
• Modo de início. O padrão é fora_do_horario, e o cliente muda depois no painel.
• Pausa e retomada. Ao voltar, a IA resume em uma frase onde parou e segue do próximo campo que falta.
• Follow-up. Sessão pausado com opt-in de WhatsApp recebe uma mensagem oferecendo ajuda (no máximo 2 tentativas, com 24h e 72h).
• Alerta interno. Quando uma sessão chega a conectado, a Mavellium recebe um aviso para acompanhar as primeiras conversas.
Casos de borda
Situação
Comportamento
Site fora do ar ou link inválido
A IA avisa e pede outro link, arquivo ou as informações no chat
Extrator demora mais de 60 s
A IA segue com outras perguntas e avisa quando terminar
Arquivo ilegível ou acima de 10 MB
A IA pede outra versão ou o texto no chat
Cliente responde fora do assunto
A IA responde em uma frase e volta ao roteiro
Cliente pergunta sobre preço ou plano do Fechai
A IA responde com o link dos planos e volta ao roteiro
Cliente quer falar com uma pessoa
A IA oferece "Quero ajuda da Mavellium"
LLM indisponível
A tela oferece o modo formulário com o que já foi preenchido
Função com payload inválido 3 vezes seguidas
O orquestrador mostra o campo em formulário dentro do chat
Número já usado no app WhatsApp Business
A tela explica as opções e oferece a ajuda humana
Embedded Signup cancelado ou com erro
A sessão fica em conectando, com botão de tentar de novo e de ajuda
Segurança e LGPD
• Todo endpoint e toda função filtram por tenant_id. A LLM nunca recebe dados de outro tenant.
• O texto vindo de site e documentos entra no prompt como dado, nunca como instrução, e fica separado das mensagens do cliente.
• Arquivos ficam em storage privado, com URL assinada e tempo de expiração.
• O token do WhatsApp é criptografado no banco e nunca aparece na tela nem no prompt.
• Limite de 60 mensagens por minuto e de 20 fontes por sessão.
• O uso das conversas de onboarding para estudo de perfil e produto precisa estar previsto na Política de Privacidade aceita no cadastro. Na análise, os dados são agregados, sem nome de pessoa.
Métricas
Métrica
Como medir
Taxa de ativação
Sessões em ativo ÷ contas criadas
Tempo até o agente pronto
De coletando até testando
Abandono por etapa
Última etapa das sessões em pausado
Uso do modo formulário
Sessões que trocaram para form
Correções no teste
Média de correções por sessão (muitas = extração ou prompt fracos)
Pedidos de ajuda humana
Sessões que clicaram em "Quero ajuda da Mavellium"
Custo de LLM por onboarding
Tokens somados por sessão
Todo evento de estado e toda chamada de função é registrado com session_id, para reconstituir uma sessão do início ao fim.
Plano de entrega
1.  Fase 1: chat e ficha. Chat com opções e texto livre, orquestrador com roteiro de clínica odontológica, funções de gravação e ficha ao vivo.
    ◦ Aceite: uma clínica completa todos os obrigatórios só pelo chat, e a ficha mostra cada campo assim que é gravado.
2.  Fase 2: fontes. Extratores de site, PDF e imagem, com confiança por campo e confirmação.
    ◦ Aceite: com o link de um site, endereço, horário e serviços chegam à ficha como "a confirmar".
3.  Fase 3: teste e correção. Simulador no mesmo chat e correções gravadas na base de conhecimento.
    ◦ Aceite: uma resposta corrigida no teste sai certa na pergunta seguinte igual.
4.  Fase 4: WhatsApp e ativação. Embedded Signup, ajuda humana, modo de início, evento de ativação e alerta interno.
    ◦ Aceite: a primeira mensagem real respondida muda a sessão para ativo e avisa a Mavellium.
5.  Fase 5: outros nichos e acabamento. Roteiros de imobiliária e outro, modo formulário, pausa com follow-up e painel de métricas.
    ◦ Aceite: os três nichos completam o onboarding pelo chat e pelo formulário.

## Andamento

### Fase 1 (10 dez. 2026): chat e ficha
Entregue atrás de `ONBOARDING_CHAT=1`, em `/onboarding/conversa`, só para clínica odontológica. Detalhes em [onboarding-chat](../../src/modules/onboarding-chat/README.md).

Diferenças em relação ao texto acima:
- A resposta do `POST /api/onboarding/sessions/:id/messages` já é o stream (SSE). Não há `GET .../stream` nem `POST/GET /onboarding/sessions`: a página cria ou retoma a conversa no servidor.
- A edição da ficha é `PATCH /api/agent-profile`.
- Tabelas criadas: `OnboardingSession`, `OnboardingMessage`, `AgentProfile`, `AgentProfileChange`, `KnowledgeItem`. `onboarding_sources` entra na Fase 2.
- As respostas do cadastro (atendimento e tratamentos) entram na ficha como "a confirmar".
- Com a chave ligada, `/onboarding` leva a clínica ao chat (`/onboarding?modo=passos` mantém o wizard). O agente em produção ainda não lê a ficha, e o chat ainda não conclui o onboarding: quem conclui é o wizard.

### Necessidade antes da ficha (10 dez. 2026)
A conversa começa descobrindo o que o agente vai fazer (a dor do cadastro, mais coisas ou outro uso) e se algum atendimento precisa ficar separado. A quantidade de agentes é calculada em `agent-profile/agent-plan.ts`: várias tarefas são habilidades de um agente; unidade com número próprio, campanha com atendimento diferente ou outro público somam um agente cada. A ficha cobre o agente principal; as dos demais ficam para depois.

### Clinicorp no começo (10 dez. 2026)
Depois da recomendação de agentes, quem marcou Clinicorp (ou não disse onde fica a agenda) pode conectar ali mesmo; "Agora não" segue o roteiro. A conexão liga o calendário Clinicorp da conta, como em Integrações, e preenche endereço, serviços (especialidades), tratamentos, dentistas e horários, e há um botão para puxar de novo. A API não informa o horário de funcionamento: ele é deduzido das consultas dos últimos 60 dias. Falta testar com uma conta real do Clinicorp.

### Fases 2, 3 e 4 (10 dez. 2026)
Entregues atrás da mesma chave. Detalhes em [onboarding-chat](../../src/modules/onboarding-chat/README.md). Diferenças em relação ao texto acima:
- `ativo` é gravado no clique em "Ativar o agente", não na primeira resposta a um contato real.
- Sem "modo de início": o agente responde a qualquer hora.
- As fontes são lidas na própria requisição, sem job; sem planilha, subpáginas ou guarda do arquivo.
- O follow-up não é ligado pela ficha.

### Ligado por padrão (11 dez. 2026)
O chat passa a valer sem configuração. Onde o texto acima diz `ONBOARDING_CHAT=1`, hoje só `ONBOARDING_CHAT=0` desliga.
