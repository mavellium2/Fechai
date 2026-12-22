# Cadastro e onboarding — Domínio

- `Tenant` isola o negócio por `tenantId`. `User` guarda dados pessoais do cadastro e o papel da sessão.
- `User.jobFunction` (e `jobFunctionOther`) guarda a função declarada no cadastro, com os valores de `JOB_FUNCTIONS`. É informativo: quem cria a conta é sempre Dono em `teamRole`.
- `Tenant.signupAnswers` guarda as respostas sobre o negócio, com os `value` de `modules/signup/questions.ts`. O cadastro também cria o `TenantProfile` com nicho, especialidades e modelo de atendimento, e o nicho define “Pacientes” no painel e os funis padrão.
- O cadastro grava o aceite em `User.termsAcceptedAt`/`termsVersion` (versão em `src/lib/legal.ts`) e a autorização de WhatsApp em `User.whatsappOptInAt` (null = não autorizou).
- Conta criada pelo cadastro nasce com `User.emailVerificationPending`. Não trava o painel: impede conectar WhatsApp (QR e Meta) enquanto o Dono não confirmar. Redefinir a senha ou entrar pelo Google também confirma. Em produção sem e-mail configurado, nada é cobrado.
- Não abre empresa nova (`modules/signup/gate.ts`): quem já tem conta, quem tem convite de equipe em aberto (o link é reenviado ao e-mail) e quem escolhe a função Recepção. A tela 2 e `/api/register` aplicam a mesma regra.
- Cadastro pela metade fica no navegador, sem a senha. Com autorização de WhatsApp, também vai para `SignupDraft`, que some ao criar a conta ou após 30 dias. O worker manda um único lembrete, de 1h a 48h depois, das 9h às 20h, pelo número QR da conta em `SIGNUP_FOLLOWUP_TENANT_ID`; sem a variável, não envia.
- A ficha do cliente recebe só o que a resposta diz (`modules/signup/profile.ts`): faixa como “2 a 3” não vira número. Software de agenda ou CRM vira fornecedor, quem se cadastrou vira pessoa, e todas as respostas aparecem em “Respostas do cadastro”.
- `Tenant.onboardingStep` e `onboardingDraft` guardam o progresso. `onboardingCompleted` controla a entrada no painel.
- `src/lib/br-lead.ts` reúne regras de dados brasileiros usadas pelo formulário e pelo servidor. Os dados opcionais no schema aceitam contas de fluxos anteriores e administrativos.
- O cadastro não pede CNPJ nem endereço; contas anteriores mantêm `User.document` e o endereço em `Tenant`. `User.birthDate` e `User.gender` continuam no modelo para as contas antigas e nascem nulos em contas novas.
- `Tenant.city` guarda o nome do município. `Tenant.businessSegmentOther` e `Tenant.referralSourceOther` são preenchidos somente quando a opção correspondente é `OTHER_VALUE` (“Outro”).
