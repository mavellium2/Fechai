# Recuperação do Fechai e da Evolution

Use este procedimento após a perda da VPS ou no ensaio mensal do SEG-21. Escolha um único ciclo externo com `app.sql.gz.enc`, `evolution.sql.gz.enc` e `manifest.json.enc`. O manifesto é publicado após os dois dumps e vincula os arquivos ao mesmo ciclo por tamanho e SHA-256. [Operação dos backups](../deploy/BACKUP_SERVICE.md)

## Metas e medição

| Meta | Medição |
| --- | --- |
| **RPO de até 24 horas** | Meça a idade da cópia completa no início da indisponibilidade ou no horário de corte do ensaio. Use o início do ciclo no manifesto como referência conservadora e compare o último registro recuperado de cada banco com o último estado conhecido. Registre a janela de perda confirmada separadamente da idade calculada. |
| **RTO de até 4 horas** | Conte do início da indisponibilidade ou do cenário simulado até o acesso, o atendimento e as integrações essenciais voltarem com segurança. Inclua a preparação da VPS, recuperação das chaves, download, restauração, validação e retorno do acesso. |

O ensaio sintético comprova a recuperação dos bancos e mede essa fase. O exercício completo também valida o bucket, o cofre, o painel e o WhatsApp e mede o prazo ponta a ponta.

## Preparar o ambiente

1. Registre o horário de início, a versão ou imagem em uso, os responsáveis e o cenário. No incidente, use o horário da indisponibilidade para medir o RTO. [Roteiro de resposta a incidentes](plataforma/privacidade/incidentes.md)
2. Prepare uma VPS ou um laboratório independente, com volumes próprios e versões de Postgres compatíveis com os dumps. Use as imagens de Postgres do deploy correspondente, incluindo `pgvector` para o Fechai. Confira extensões e papéis exigidos pelo dump. Instale Node.js, ferramentas de Postgres e, para baixar do bucket, AWS CLI v2. [Deploy e versões](../README.docker.md) · [Ambiente de testes](plataforma/ambientes/ambiente-de-testes-admin.md)
3. Recupere no cofre a `BACKUP_ENCRYPTION_KEY` da época do ciclo e a credencial somente de leitura do bucket. Separe os segredos que a aplicação precisa recuperar, como a `ENCRYPTION_KEY` que cifra credenciais registradas no banco, dos valores próprios do laboratório, como URLs, sessões, Redis e credenciais externas de teste. Mantenha o relatório livre de segredos e de dados de clientes.
4. Para o exercício, use domínio de teste restrito ou loopback, Redis vazio e saída de rede bloqueada para as integrações reais. Mantenha a Evolution, o worker, os webhooks e as rotinas de disparo desativados enquanto revisa a configuração. Restaure cópias de produção somente em ambiente segregado com acesso limitado.

## Restaurar e conferir os dois bancos

Antes de restaurar um dump com as permissões da auditoria, confira a existência do papel `fechai_runtime` no PostgreSQL de destino. Em um cluster novo, crie o login com senha própria do destino. Depois da restauração, valide os privilégios, a âncora externa e a chave de supressão antes de abrir o painel ou ativar envios. [Login de execução](../README.docker.md#primeira-subida) · [Auditoria](administracao/logs/integridade.md) · [Chaves](ROTACAO_DE_CHAVES.md)

O comando de ensaio exige dois bancos vazios acessíveis por loopback. Configure `RECOVERY_APP_DATABASE_URL` para `fechai_recovery_test` e `RECOVERY_EVOLUTION_DATABASE_URL` para `evolution_recovery_test`. Os nomes podem receber sufixos de identificação do ensaio. Use conexões de laboratório e deixe o schema ser recriado pelos dumps.

Para um conjunto sintético em disco, informe o diretório com os três arquivos.

```bash
npm run backup:drill -- --local /caminho/do/ciclo-sintetico
```

Para o exercício externo, configure `RECOVERY_S3_BUCKET`, `RECOVERY_S3_REGION`, `RECOVERY_S3_ACCESS_KEY_ID` e `RECOVERY_S3_SECRET_ACCESS_KEY` com a credencial de leitura. Restrinja `s3:ListBucket` ao prefixo `fechai/daily/` e `s3:GetObject` aos objetos desse prefixo. Configure `RECOVERY_S3_SESSION_TOKEN` para credenciais temporárias e `RECOVERY_S3_ENDPOINT` para um provedor S3 compatível, quando aplicável. [Listagem S3](https://docs.aws.amazon.com/cli/latest/reference/s3api/list-objects-v2.html) · [Leitura de objetos](https://docs.aws.amazon.com/cli/latest/reference/s3api/get-object.html)

```bash
npm run backup:drill -- --latest-s3
```

O comando registra os resultados em JSON no terminal. Mesmo quando os dois bancos são restaurados com sucesso, retorna código 1 se o backup tiver mais de 24 horas ou se a etapa de bancos sozinha exceder 4 horas. Anote o ciclo efetivamente restaurado, a duração e a defasagem calculada. Confira as contagens de tabelas e a data dos registros recuperados em cada base. Compare com os dados esperados da origem ou do cenário. Guarde só os resultados e as divergências, sem copiar o conteúdo das tabelas.

Em recuperação operacional, use `npm run db:restore` para cada arquivo cifrado. Antes de cada execução, configure `DATABASE_URL` e, ao usar Docker, `BACKUP_PG_CONTAINER` para o destino correspondente. O nome do arquivo identifica qual banco deve recebê-lo. Aloque espaço para cada dump descomprimido em um volume temporário privado e cifrado, configurado por `TMPDIR` no Linux ou `TEMP` no Windows. Em caso de falha em um dump, preserve o conjunto externo e repita a restauração em um destino vazio. [Formato dos arquivos e retenção](../deploy/BACKUP_SERVICE.md#retenção-local-e-recuperação)

## Validar o Fechai e o WhatsApp

1. Suba apenas o painel isolado com a imagem compatível e a conexão do banco recuperado. Confira `GET /api/health`. Para o teste automatizado, configure `RECOVERY_LOGIN_ORIGIN` com uma origem HTTP ou HTTPS em loopback e porta explícita, `RECOVERY_LOGIN_EMAIL` com uma conta sintética em domínio `.test` e `RECOVERY_LOGIN_PASSWORD` com a senha de teste. Execute `npm run backup:drill -- --check-login`. Na conferência funcional, valide o segundo fator quando aplicável e confirme que o usuário vê apenas a própria conta. Registre o resultado sem guardar credenciais ou sessões. [Health checks e deploy](../README.docker.md#validar-que-cada-serviço-está-saudável)
2. Reaplique eliminações e supressões de contato aprovadas depois do backup. Revise status, filas, destinatários e webhooks antes de reativar envios. Mantenha compromissos e operações pendentes em revisão até confirmar quais devem continuar. [Prévia de eliminação e decisões de retenção](plataforma/privacidade/eliminacao-titular.md)
3. Confira as instâncias da Evolution e a associação de números e provedores por conta. No exercício, use um número de teste para validar QR, recebimento e resposta. Numa recuperação real, confirme a situação com o responsável pelo número e refaça o QR quando a sessão não voltar. Verifique o webhook e a conexão oficial da Meta quando usados. [Operação de WhatsApp](operacao/whatsapp/_index.md) · [Conexão via Evolution](../README.docker.md#conectar-o-whatsapp-evolution-api)
4. Valide no Traefik o roteamento, o certificado TLS e o health check pelo domínio novo antes do corte. Em incidente, o responsável pela operação muda DNS só depois de validar o destino e de impedir que a instância anterior continue recebendo ou enviando. No exercício, use DNS e TLS do laboratório. Reative worker, webhooks e sincronizações após a conferência das supressões e de um fluxo de teste. Registre o horário em que o serviço voltou. [DNS, TLS e rede do deploy](../README.docker.md#pré-requisitos-no-servidor-linux)

## Ensaio mensal e registro

O timer de Operações envia o lembrete às **13:00 UTC no dia 1** de cada mês. Configure `BACKUP_ALERT_EMAIL`, `RESEND_API_KEY` e `MAIL_FROM` no arquivo restrito `/etc/fechai/recovery-reminder.env`. O webhook `BACKUP_ALERT_WEBHOOK_URL` também pode receber o lembrete. O exercício é iniciado separadamente por Operações no laboratório.

```bash
sudo install -m 0644 deploy/fechai-recovery-reminder.service deploy/fechai-recovery-reminder.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fechai-recovery-reminder.timer
systemctl list-timers fechai-recovery-reminder.timer
```

Quem conduz o exercício completo deve seguir este guia e anotar os passos que exigiram ajuda ou informação ausente. Ao terminar, retire o acesso ao laboratório e encaminhe os arquivos e volumes do ensaio para o descarte previsto no ambiente. Revise as metas e o procedimento com base no primeiro resultado completo.

Registre a data, o responsável, o tipo de exercício, o horário inicial, a identificação do ciclo, a hora do backup, as conferências de cada banco, o login, o WhatsApp e os horários de liberação. Inclua o RPO observado ou a idade do ciclo, o tempo da restauração dos bancos, o RTO ponta a ponta quando medido e o desfecho de cada meta. Mantenha fora do histórico URLs privadas, endereços de armazenamento, credenciais e conteúdo dos dados. [Histórico dos ensaios](plataforma/ambientes/ensaios-de-recuperacao.md)
