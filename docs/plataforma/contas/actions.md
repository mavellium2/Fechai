# Cadastro e onboarding — Ações

- [POST /api/onboarding/agent](../../../src/app/api/onboarding/agent/route.ts) exige `conta:gerenciar` e o chat ligado. Chama `completeDiscovery`: recusa (409) descoberta incompleta ou não confirmada e conversa fora de `coletando`; numa transação marca `onboardingCompleted` (`updateMany` condicionado a `false`) e leva a sessão a `testando`. Não altera o agente. O GET de resumo foi retirado.
- [POST /api/onboarding/audio](../../../src/app/api/onboarding/audio/route.ts) exige `conta:gerenciar`, onboarding conversacional habilitado, clínica ativa com configuração pendente e sessão da conta em `coletando` ou `testando`. Recebe até 8 MB em WebM, MP4/M4A, MPEG, Ogg ou WAV. Limites por conta de 10 tentativas por minuto e 100 por dia.
- O servidor encaminha a gravação para `transcribeAudio` e devolve até 2.000 caracteres, sem salvar o arquivo no Fechai. A mensagem editável segue o fluxo normal de configuração ou teste somente depois de enviada pelo usuário.

- `POST /api/register` valida os campos de cadastro e usa `createTenantWithOwner` no fluxo grátis.
- `POST /api/register` exige o Turnstile quando `TURNSTILE_SITE_KEY` e `TURNSTILE_SECRET_KEY` existem. Cloudflare fora do ar não barra.
- Respostas do negócio são conferidas por `checkAnswers()` na tela e na rota, que descarta chave desconhecida e pergunta escondida.
- Negócio, função ou origem “Outro” exige a descrição. A escrita descarta o detalhe para qualquer outra opção.
- `saveOnboardingProgress` e `goToOnboardingStep` persistem o progresso do wizard.
- `completeOnboarding({ draft })` valida respostas e grava persona, ações do agente e conclusão na mesma transação.
