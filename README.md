# fechai

SaaS multi-tenant onde qualquer negócio configura um **agente de IA** para atender, qualificar e agendar pelo WhatsApp — sem suporte humano no onboarding.

> O produto é **genérico**: persona, base de conhecimento e ações são configuráveis por tenant. A "escola de esportes" do seed é só um exemplo.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind v4 · Prisma 6 + PostgreSQL/pgvector · Auth.js v5 · Gemini (trocável em `/admin/configuracoes/modelos-de-ia`) · Stripe · BullMQ/Redis

## Rodando local

Você precisa do Node 22.12 ou mais novo (`.nvmrc`) e do Docker.

```bash
cp .env.example .env      # preencha GEMINI_API_KEY (https://aistudio.google.com/apikey)
npm run db:up              # Postgres (5433) + Redis (6379) via Docker
npm install
npx prisma db push
npm run db:seed
npm run dev               # http://localhost:3001
npm run worker            # em outro terminal: follow-up, lembretes e filas
```

> A porta do Postgres no host é **5433** de propósito, para não colidir com uma instalação local na 5432.

### Contas do seed

| Papel | E-mail | Senha | Cai em |
|---|---|---|---|
| Superadmin | `superadmin@saas.local` | `password123` | `/admin/clientes` |
| Cliente (owner) | `demo@escola.local` | `password123` | `/inicio` |

## Estrutura

| Pasta | O que tem |
|---|---|
| `src/app` | Telas, rotas de API e Server Actions |
| `src/modules` | Regras de negócio e consultas, uma pasta por assunto |
| `src/components`, `src/lib` | Componentes de interface e funções compartilhadas |
| `workers` | Processo das filas, separado do site |
| `prisma` | Schema, seed e SQL manual aplicado no deploy |
| `deploy` | Scripts de deploy, serviço de backup e stacks do laboratório e da Evolution local |
| `docker` | Verificações de saúde dos containers |
| `scripts` | Backup, restauração, diagnósticos e tarefas avulsas |
| `tests` | Testes automatizados |
| `docs` | Documentação por funcionalidade |

O `docker-compose.yml` fica na raiz porque o nome da pasta define os volumes dos bancos.

## Antes de enviar uma mudança

```bash
npx tsc --noEmit
npm run lint
npm test                  # os testes de integração são pulados sem um banco de teste
```

Siga as [convenções](CONVENTIONS.md) e os [padrões de código](docs/plataforma/padroes-de-codigo/_index.md).

## Documentação

Comece pelo **[índice de funcionalidades](./docs/README.md)**. Cada área do painel tem um guia com regras, telas, consultas, ações e histórico.

Deploy em produção (Docker, servidor Linux) → **[README.docker.md](docs/README.docker.md)**.
Backup do banco em produção (cifrado, todo dia às 02:00 UTC, com cópia externa) → **[deploy/BACKUP_SERVICE.md](./deploy/BACKUP_SERVICE.md)**.
Laboratório administrativo com banco isolado → **[docs/plataforma/ambientes/ambiente-de-testes-admin.md](docs/plataforma/ambientes/ambiente-de-testes-admin.md)**.

> Push para `main` publica em produção: o GitHub Actions roda as verificações,
> gera a imagem, aplica o schema do Prisma e troca a versão do site e do worker.
> Os bancos e seus volumes são preservados. Para voltar à versão anterior, rode
> `./deploy/deploy.sh rollback` na VPS. Detalhes na seção "O que acontece ao
> fazer push" do guia Docker.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | App em desenvolvimento |
| `npm run dev:test` | App na porta 3002 usando o banco isolado `TEST_DATABASE_URL` |
| `npm run test:db:prepare` | Cria, atualiza e popula o banco do laboratório administrativo |
| `npm run build` | Build de produção |
| `npm run db:seed` | Popula superadmin + tenant de exemplo |
| `npm run db:admin` | Cria um superadmin |
| `npm run worker` | Worker das filas (BullMQ): follow-up, lembretes, disparos e relatórios |
| `npm run backup:now` | Backup cifrado do Fechai e da Evolution com cópia externa |
| `npm run backup:daemon` | Ciclo diário às 02:00 UTC com retenção semanal e mensal. [Configuração](deploy/BACKUP_SERVICE.md) |
| `npm run db:restore backups/ciclo/app.sql.gz.enc` | Restaura o dump no banco configurado |
