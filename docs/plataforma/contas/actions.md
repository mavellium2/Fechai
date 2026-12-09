# Cadastro e onboarding — Ações

- `POST /api/register` valida os campos de cadastro e usa `createTenantWithOwner` no fluxo grátis.
- `POST /api/register` exige o Turnstile quando `TURNSTILE_SITE_KEY` e `TURNSTILE_SECRET_KEY` existem. Cloudflare fora do ar não barra.
- Respostas do negócio são conferidas por `checkAnswers()` na tela e na rota, que descarta chave desconhecida e pergunta escondida.
- Negócio, função ou origem “Outro” exige a descrição. A escrita descarta o detalhe para qualquer outra opção.
- `saveOnboardingProgress` e `goToOnboardingStep` persistem o progresso do wizard.
- `completeOnboarding({ draft })` valida respostas e grava persona, ações do agente e conclusão na mesma transação.
