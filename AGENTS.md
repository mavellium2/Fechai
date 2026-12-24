<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Fechai

Use [docs/README.md](docs/README.md) para localizar a área e abra o `_index.md` correspondente. Consulte apenas as seções pertinentes dos guias. Para manter a documentação, siga o [guia por funcionalidade](.claude/skills/docs/SKILL.md).

## Regras transversais

- Autorize cada Server Action e rota do painel com `requirePermission` ou uma guarda de área que a chame. Use `requirePagePermission` em páginas e layouts. Menu, botões e servidor usam a matriz de [permissões](src/lib/permissions.ts).
- Escopo por conta no `where` ou `data` de todo modelo com `tenantId`. Reserve `systemScope` para fluxos que operam entre contas por natureza. O job `integracao` verifica o isolamento no Postgres.
- Mudança de schema exige `prisma db push` na base do ambiente e `prisma generate` para web e worker. Prepare índices únicos novos em `prisma/manual/NNN-*.sql` antes do push. [Ambientes e deploy](docs/plataforma/ambientes/_index.md)
- Preserve hashes de senha, o acesso cifrado a credenciais de terceiros e o mascaramento previsto nos guias. Trate dinheiro em centavos e formate com `formatBRL()` de `src/lib/format.ts`.

- Antes de criar, alterar ou refatorar código em `src/` ou `workers/`, siga a [skill de manutenção](.claude/skills/manutencao/SKILL.md). Regra e consulta ficam em `src/modules/`, função grande não cresce e módulos não ganham ciclos novos. Confira com `node .claude/skills/manutencao/scripts/medir.mjs --base origin/main`. [Padrões](docs/plataforma/padroes-de-codigo/_index.md) · [Plano](docs/plans/2026-12-22-manutencao-do-codigo.md)

- **Antes de subir (push ou PR), rode as mesmas checagens do CI** (`.github/workflows/security.yml`) e só suba se todas passarem: `npm audit --omit=dev --audit-level=high`, `npx tsc --noEmit`, `npm run lint` nos arquivos tocados, `npm test` e `node .claude/skills/manutencao/scripts/medir.mjs --base origin/main` (o medidor também reprova no CI). Não leve segredo, `.env` nem arquivo fora da tarefa para o commit. Depois do push, confira `gh pr checks <número> --repo <dono>/Fechai` e corrija o que falhar antes de dar o trabalho por pronto. "Nada piorou" no medidor é obrigatório: aviso do medidor não é aceitável.

## Antes de editar uma área

| Área | Leitura |
| --- | --- |
| Equipe, sessão, convites, unidades e limites | [Equipe e unidades](docs/plataforma/configuracoes/equipe-e-unidades.md) |
| Interface, formulários e toasts | [Interface](docs/plataforma/interface/_index.md) · [Notificações de salvamento](src/components/ui/toast/TOASTS.md) |
| CRM, Contatos e dados editáveis | [CRM e travas de nome/variáveis](src/modules/crm/README.md#dados-do-contato-editáveis) · [Oportunidades e funis](src/modules/opportunities/README.md) |
| WhatsApp, Meta e Evolution | [Entrada de mensagens](src/modules/inbound/README.md) · [Números por unidade e duas conexões](src/modules/whatsapp/README.md#números-por-unidade-seg-07-01122026). Envie pelo número exato da conversa e aguarde se estiver indisponível. |
| Disparos e modelos Meta | [Disparos](src/modules/broadcasts/README.md). Mantenha revisão e confirmação antes do envio. Resultado `unknown` nunca reentra automaticamente na fila. |
| Agenda, lembretes e calendários | [Agenda](src/modules/scheduling/README.md) · [Confirmações do Clinicorp pelo QR](src/modules/scheduling/README.md#confirmações-do-clinicorp-pelo-qr--09102026). Use `src/lib/time.ts` para datas e `hasConflictAnywhere()` para conflitos. |
| Relatórios operacionais e financeiros | [Regras de cálculo e mapa das telas](src/app/(dashboard)/relatorios/README.md#regras-de-ouro-não-quebrar) |
| Relatório mensal, fechamento e PDF | [Relatório mensal](docs/resultados/relatorio-mensal/_index.md) · [Motor e contratos](src/modules/reports/README.md). O motor calcula e valida, a IA redige e a entrega usa o snapshot aprovado. |
| Qualidade dos leads, satisfação e perguntas | [Qualidade dos leads](src/modules/lead-insights/README.md) · [Satisfação](src/modules/satisfaction/README.md) · [Perguntas sem resposta](src/modules/knowledge-gaps/README.md) |
| Agente, habilidades e transbordo | [Motor do agente](src/modules/agent-engine/README.md) · [Habilidades](docs/atendimento/agentes/_index.md) · [Follow-up em esteira](workers/follow-up-worker/README.md#follow-up-em-esteira-scants) · [Voz](src/modules/voice/README.md) |
| Campanhas | [Regras do agente](src/modules/campaigns/README.md) · [Leads por anúncio e relatório semanal](src/modules/campaign-reports/README.md) |
| Cadastro, cobrança e afiliados | [Cadastro e onboarding](docs/plataforma/contas/_index.md) · [Uso, planos e trial](src/modules/billing/README.md) · [Papéis e comissões](src/modules/affiliates/README.md) |
