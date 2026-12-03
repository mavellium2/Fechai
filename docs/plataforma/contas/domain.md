# Cadastro e onboarding — Domínio

- `Tenant` isola o negócio por `tenantId`. `User` guarda dados pessoais do cadastro e o papel da sessão.
- `Tenant.onboardingStep` e `onboardingDraft` guardam o progresso. `onboardingCompleted` controla a entrada no painel.
- `src/lib/br-lead.ts` reúne regras de dados brasileiros usadas pelo formulário e pelo servidor. Os dados opcionais no schema aceitam contas de fluxos anteriores e administrativos.
- O cadastro é de empresas. Formulário e API validam CNPJ com `isValidCnpj()`, que recusa CPF mesmo quando válido. `User.birthDate` e `User.gender` continuam no modelo para as contas antigas e nascem nulos em contas novas.
- `Tenant.city` guarda o nome do município. `Tenant.businessSegmentOther` e `Tenant.referralSourceOther` são preenchidos somente quando a opção correspondente é `OTHER_VALUE` (“Outro”).
