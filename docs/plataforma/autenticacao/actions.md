# Autenticação — Ações

- `startGoogleSignIn()` começa o fluxo OAuth.
- A configuração do segundo fator verifica identidade, conta e versão da sessão. Ativar e desativar sobem `sessionVersion` e geram eventos de auditoria. A desativação exige um código novo e fica disponível em contas onde a verificação é opcional.
- A mudança na exigência da clínica é restrita ao Dono com autenticador ativo. Ao tornar a verificação obrigatória, a operação revoga as sessões das pessoas que ainda precisam ativar o fator.
- `requestPasswordReset(prev, formData)` aplica limite próprio e emite o link por e-mail quando há conta elegível.
- `resetPassword(prev, formData)` valida o token e a senha, atualiza a credencial e consome o token.
