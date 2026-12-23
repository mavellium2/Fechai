# Backup cifrado do Fechai e da Evolution

Um ciclo gera `app.sql.gz.enc`, `evolution.sql.gz.enc` e `manifest.json.enc`. Os dumps são comprimidos e cifrados em streaming antes de gravar no disco. O manifesto cifrado contém a data, o tamanho e o SHA-256 de cada dump. O envio valida os hashes e publica o manifesto por último em cada destino. Para recuperar um ciclo, selecione um diretório que tenha os três objetos.

O daemon roda às **02:00 UTC** todos os dias. Nas segundas usa o mesmo conjunto para a cópia semanal e, no dia 1, para a mensal. A confirmação de sucesso exige o conjunto completo no storage externo e o sinal recebido pelo monitor.

## Preparar o storage e o monitor

1. Crie um bucket privado em infraestrutura separada da VPS. Instale o Node.js 22 e o AWS CLI v2 no host. O serviço usa o AWS CLI para envios pequenos e multipart. [Uploads multipart no S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)
2. Crie uma credencial de envio dedicada. Em S3, dê `s3:PutObject` e `s3:AbortMultipartUpload` apenas nos objetos em `arn:aws:s3:::SEU_BUCKET/fechai/*`. A equipe de recuperação usa uma credencial separada para listar e baixar. [Permissões para multipart](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html#mpuAndPermissions)
3. Aplique [a configuração de lifecycle](fechai-backup-lifecycle.json) no bucket dedicado com uma identidade de infraestrutura. Revise as regras no provedor antes de aplicar. O lifecycle configura 7 dias em `fechai/daily/`, 28 em `fechai/weekly/`, 186 em `fechai/monthly/` e 30 em `fechai/manual/`. A janela mensal preserva pelo menos seis cópias se o agendamento rodar. As regras de expiração são ajustáveis com a decisão do SEG-16. Provedores compatíveis com S3 podem exigir a configuração pelo próprio painel. [Regras de lifecycle do Amazon S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/intro-lifecycle-rules.html)
4. Configure fora da VPS um check de intervalo de **24 horas**, com **2 horas de tolerância**, e associe o e-mail e o canal da equipe. Use a URL de ping como `BACKUP_HEARTBEAT_URL`. O daemon envia a confirmação depois do envio e marca falhas pelo endpoint `/fail`. O check independente alerta após 26 horas sem um ciclo confirmado. [Configuração do Healthchecks.io](https://healthchecks.io/docs/configuring_checks/) · [Protocolo de ping](https://healthchecks.io/docs/http_api/)

## Configurar o serviço

Confira o caminho do projeto, o Node usado pelo serviço e os containers com `docker compose ps`. O container da Evolution precisa ser o Postgres dedicado, `evolution-postgres`, e o da aplicação precisa ser o Postgres do Fechai.

Preencha `/etc/fechai/backup.env` com acesso restrito, por exemplo dono `root` e modo `0600`. Defina `BACKUP_PG_CONTAINER` e `BACKUP_EVOLUTION_PG_CONTAINER` nesse arquivo para usar os mesmos nomes no serviço e no teste manual. Use `DATABASE_URL` para o Fechai e as credenciais `EVOLUTION_DB_USER`, `EVOLUTION_DB_PASSWORD` e `EVOLUTION_DB_NAME` que a Evolution já usa. Para um laboratório com conexões diretas, configure `BACKUP_EVOLUTION_DATABASE_URL` e deixe `BACKUP_EVOLUTION_PG_CONTAINER` vazio. [Modelo de variáveis](../.env.example)

- Gere `BACKUP_ENCRYPTION_KEY` com `openssl rand -base64 32`. Guarde a cópia de recuperação e as chaves antigas no cofre da Mavellium, fora da VPS e do bucket. Quem restaura precisa da chave da época do backup.
- Configure `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID` e `BACKUP_S3_SECRET_ACCESS_KEY`. Use `BACKUP_S3_ENDPOINT` para um provedor compatível e `BACKUP_S3_SESSION_TOKEN` para credenciais temporárias, quando aplicável.
- Configure `BACKUP_ALERT_EMAIL`, `RESEND_API_KEY` e `MAIL_FROM` para o e-mail. Use em `BACKUP_ALERT_WEBHOOK_URL` um webhook HTTPS que aceite POST com `{"text":"..."}`. A falha do backup aciona os destinos de forma independente.

No host, instale as dependências do projeto e confirme que `/usr/local/bin/node` aponta para o executável usado pelo serviço. Instale o unit após conferir a configuração.

```bash
cd /var/www/Fechai
npm ci --include=dev
sudo install -m 0644 deploy/fechai-backup.service /etc/systemd/system/fechai-backup.service
sudo systemctl daemon-reload
sudo systemctl enable --now fechai-backup.service
systemctl status fechai-backup.service
sudo journalctl -u fechai-backup.service -n 30 --no-pager
```

O unit aplica `CPUQuota=50%`, `MemoryMax=512M` e `UMask=0077` ao processo local. Os `pg_dump` lançados via Docker usam `nice` e `ionice` quando disponíveis. `BACKUP_ON_BOOT=false` deixa o primeiro agendamento diário no horário previsto.

## Conferir o ciclo

Execute um ciclo manual controlado no ambiente de teste com os bancos e destinos de teste configurados.

```bash
npm run backup:now
```

Para exercitar o arquivo de ambiente do systemd, use o mesmo diretório de trabalho e arquivo de configuração do serviço.

```bash
sudo systemd-run --wait --collect --working-directory=/var/www/Fechai \
  --property=EnvironmentFile=/etc/fechai/backup.env \
  --property=UMask=0077 --property=CPUQuota=50% --property=MemoryMax=512M \
  /usr/local/bin/node node_modules/tsx/dist/cli.mjs scripts/backup.ts manual
```

Com a credencial de recuperação, confirme os três objetos sob `fechai/manual/<ciclo>/` e confira o sinal no monitor. Em homologação, rode também com uma chave ausente para verificar o código de saída e a chegada do aviso nos dois canais. Um check de teste com intervalo curto permite validar a ausência de um ciclo sem aguardar 26 horas.

## Retenção local e recuperação

A rotação local mantém por padrão as últimas 7 cópias diárias, 4 semanais, 6 mensais e 10 manuais. Ajuste as contagens por `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` e `BACKUP_KEEP_MANUAL`. Um ciclo pode ocupar mais de uma categoria e usa um único diretório no disco. Até três ciclos cifrados cujo envio falhou ficam como contingência, separados das cópias confirmadas. A rotação considera os diretórios deste formato com marcador de conclusão. Faça o inventário de arquivos legados e de ciclos interrompidos antes de definir sua expiração.

Cada `.sql.gz.enc` usa o formato aceito por `npm run db:restore`. Confirme o destino antes de restaurar e use cada dump com o Postgres correspondente. A restauração de homologação deve usar bancos separados da operação. [Runbook de recuperação](../docs/RECUPERACAO.md) · [Ambientes do Fechai](../docs/plataforma/ambientes/_index.md)
