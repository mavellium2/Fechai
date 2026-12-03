# Cadastro e onboarding — Ações

- `POST /api/register` valida os campos de cadastro e usa `createTenantWithOwner` no fluxo grátis.
- Segmento ou origem “Outro” exige a descrição em `validate()` no formulário e no `superRefine` do schema da rota. A escrita descarta o detalhe para qualquer outra opção.
- `saveOnboardingProgress` e `goToOnboardingStep` persistem o progresso do wizard.
- `completeOnboarding({ draft })` valida respostas e grava persona, ações do agente e conclusão na mesma transação.
