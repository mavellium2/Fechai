# Autenticação — Domínio

- `User` fornece identidade e papel. O login Google localiza a pessoa pelo e-mail verificado e usa o id interno na sessão.
- O segredo TOTP fica cifrado com `encryptSecret`. Os dez códigos de recuperação ficam em hashes. A atualização que aceita um código avança o último passo aceito ou remove o hash de recuperação, de modo que duas requisições concorrentes consumam o mesmo código uma só vez.
- `Tenant.requireTotp` define a exigência da clínica. A sessão só é emitida após o fator exigido. O desafio Google está ligado à conta, a um identificador de uso único e à versão da sessão. O desafio de ativação só autoriza cadastrar o autenticador do próprio login.
- `PasswordResetToken` guarda o hash do token e a validade. A duração é definida em `PASSWORD_RESET_TTL_MINUTES`.
- `LoginAttempt` é a trilha de tentativas. `BlockedIp` guarda o bloqueio manual decidido pelo superadmin.
