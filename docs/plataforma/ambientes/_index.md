# Ambientes, deploy e backup

Ponto de entrada para desenvolvimento local, validação com banco isolado e operação do Fechai.

## Desenvolvimento local

```bash
cp .env.example .env
npm install
npm run db:up
npm run db:push
npm run db:seed
npm run dev
```

O comando mantém o servidor no ar enquanto o código muda. Quando `prisma/schema.prisma` ou `package-lock.json` muda, ele para o Next, atualiza o client do Prisma e os pacotes e sobe de novo. Assim ninguém precisa reiniciar na mão.

- **Banco local:** recebe sozinho só o que acrescenta, como tabela, coluna ou índice comum. O que pode perder dados aparece como aviso e fica para você decidir. Isso só vale para banco em `localhost`. `DEV_DB_SYNC=0` desliga.
- **Schema com erro:** o servidor continua no ar com a versão anterior até o arquivo ser corrigido.
- **Queda do Next:** ele sobe de novo, no máximo três vezes por minuto.

O painel local usa a porta `3001`. Veja as variáveis em [`.env.example`](../../../.env.example) e os scripts no [README do projeto](../../../README.md).

## Laboratório administrativo

`npm run test:db:prepare` prepara o banco isolado e `npm run dev:test` abre o laboratório na porta `3002`. [Configuração, VPS e travas](ambiente-de-testes-admin.md)

## Produção e worker

- Deploy e serviços Docker. [Guia de produção](../../README.docker.md)
- Fila de follow-up, lembretes e demais tarefas periódicas. [Worker](../../../workers/follow-up-worker/README.md)
- Backup e recuperação dos bancos. [Serviço de backup](../../../deploy/BACKUP_SERVICE.md) · [Runbook de recuperação](../../RECUPERACAO.md)
- Rotação da chave usada nas credenciais da aplicação. [Rotação de chaves](../../ROTACAO_DE_CHAVES.md)

O web e o worker usam o mesmo schema Prisma. Mudança de schema requer aplicar `db push` na base do ambiente e disponibilizar o client gerado por `prisma generate` para os dois processos. O fluxo de deploy está no guia de produção.

Antes do primeiro deploy, provisione o login restrito `fechai_runtime` em cada ambiente. O serviço de manutenção prepara as colunas e os índices, atualiza o schema e instala as proteções da auditoria. O deploy confere o papel dos processos antes da troca de versão. [Integridade da trilha](../../administracao/logs/integridade.md)
