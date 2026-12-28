# Cadastro e onboarding — Telas

## Configuração por conversa e áudio

O onboarding conversacional só descobre o cliente: ao final, a ficha “Seu negócio” mostra o resumo e **Criar meu primeiro agente** segue para `/primeiro-agente`. Sessão que já saiu de `coletando` abre `/primeiro-agente` direto.

Na configuração conversacional de qualquer tipo de negócio (o roteiro de cada um está em [fields.ts](../../../src/modules/agent-profile/fields.ts)), [OnboardingChat](../../../src/app/onboarding/conversa/OnboardingChat.tsx) permite combinar opções de múltipla escolha com texto. Marcar uma opção ou aceitar uma seleção prévia habilita **Enviar**. A tecla Enter envia a mesma resposta. As escolhas simples continuam com envio imediato.

No chat de configuração e no teste como paciente, use **Gravar áudio** ou **Anexar áudio**. Confira a transcrição no campo de mensagem e envie quando estiver pronta. A gravação para após dois minutos. **Cancelar** interrompe a gravação ou a espera pela transcrição. **Ouvir resposta** usa a síntese de voz do navegador quando disponível. O [controle de áudio](../../../src/app/onboarding/conversa/AudioInput.tsx) encerra o microfone ao sair.

## Cadastro e passo a passo

- O cadastro começa pelo **tipo de negócio** e por **quem é a pessoa** (nome, e-mail, senha, telefone e função; fora de clínica, “Dono(a) / Dentista” aparece como “Dono(a)”).
- **Clínica** e **Imobiliária** têm mais duas telas: o negócio (nome, UF/cidade e tamanho) e “Como vocês trabalham”. **Outro** termina na tela do negócio (nome, cidade, qual é o negócio, tamanho e maior dor). “Como conheceu o fechai” fica sempre na última.
- O painel escuro ao lado é o mesmo do login. Só a primeira frase é própria do cadastro. [Painel ao lado do formulário](../autenticacao/telas.md#painel-ao-lado-do-formulário)
- As perguntas moram em `src/modules/signup/questions.ts`. CNPJ e endereço completo não são pedidos. Afiliado entra só por `/cadastro?tipo=afiliado`.
- O wizard tem quatro passos. O objetivo orienta a conversa e os processos selecionados viram ações, respeitando os limites do plano.
- Depois do wizard, o painel inicial exibe o checklist calculado a partir da configuração da conta.
