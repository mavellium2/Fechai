# Rotação da chave de criptografia

`ENCRYPTION_KEY` cifra credenciais que o Fechai lê para usar integrações e autenticação. Web e worker precisam usar a mesma chave. Gere a nova chave com uma fonte de aleatoriedade, como `openssl rand -base64 32`, e registre sua versão no cofre restrito.

## Preparar

Inclua também `ContactErasureDelivery.encrypted` na recifragem. Esse campo contém as referências de remoções externas ainda em andamento. Pause as retomadas de protocolos durante a troca e confira que as pendências continuam legíveis com a nova chave antes de reabrir o acesso.

A `LGPD_SUPPRESSION_KEY` é independente. Use a mesma chave de supressão do ambiente no web, no worker e na restauração. Os bloqueios persistem como HMAC por conta e telefone canônico. Uma troca isolada torna a conferência indisponível. Preserve a chave no cofre enquanto houver bloqueios ou cópias recuperáveis que dependam dela.

1. Inventarie os campos cifrados no ambiente antes de rotacionar. Inclua Google Agenda (`CalendarIntegration.accessToken` e `refreshToken`), Clinicorp, iCloud, WhatsApp Meta (inclusive ativações em andamento), Bitrix24, credenciais de IA e segredos TOTP. Confira também a chave necessária para recuperar credenciais em backups ainda retidos. [Implementação da cifra](../src/lib/crypto.ts) · [Recuperação](RECUPERACAO.md)
2. Ensaie a recifragem em banco isolado. A ferramenta deve ler com a chave anterior, gravar com a nova, conferir o resultado e registrar apenas contagens. Para o Google Agenda, resolva primeiro tokens legados, envelopes ilegíveis e a ausência do token de renovação quando exigido pela conexão. [Rotina do Google Agenda](operacao/calendarios/patterns.md#google-agenda)
3. Programe a janela com Operações. Pause gravações e sincronizações que usem as credenciais durante a troca. Confirme uma cópia recuperável e mantenha a chave anterior disponível no cofre pelo período de guarda aplicável aos backups.

## Validar a troca

Após a recifragem, aplique a nova chave de forma coordenada no web e no worker antes de reativar as integrações. No ambiente alvo, rode `npx tsx scripts/cifra-tokens-google-agenda.ts --verificar`. Em uma conta de teste, valide criação de evento, renovação do acesso e remoção do evento. Valide também os demais usos identificados no inventário, inclusive autenticação TOTP.

Em caso de falha, mantenha sincronizações pausadas e restaure um par compatível de dados e chave conforme o plano ensaiado. Guarde o resultado, a versão da chave e as contagens no registro restrito. Para a cifragem de dumps, siga a chave e o procedimento próprios de backup. [Serviço de backup](../deploy/BACKUP_SERVICE.md)
