import { PLANS } from "@/modules/billing/plans";
import { DEFINICAO, FRASE_TESTE, PASSOS, PERGUNTAS, RECURSOS } from "@/app/(marketing)/_components/content";
import { PERGUNTAS_AFILIADOS, RESUMO } from "@/app/(marketing)/afiliados/conteudo";
import { ORGANIZATION, SITE_URL } from "@/lib/seo";

/**
 * /llms.txt — convenção emergente (llmstxt.org) para motores de resposta.
 *
 * Por que existe: ChatGPT, Perplexity e afins leem melhor um resumo em texto
 * limpo do que HTML cheio de markup. Se eles precisam adivinhar o que o fechai
 * é a partir do DOM, erram preço e recurso. Aqui a resposta vem pronta,
 * gerada das MESMAS fontes que a página usa — nunca desatualiza sozinha.
 *
 * Rota estática: nada aqui depende de request.
 */

export const dynamic = "force-static";

const perguntas = (lista: readonly { q: string; a: string }[]) => lista.map((f) => `### ${f.q}\n${f.a}`).join("\n\n");

export function GET() {
  const planos = PLANS.map(
    (p) =>
      `- **${p.name}** — ${p.priceLabel}${p.priceCents > 0 ? "/mês" : ""}: ${p.maxAgents} agente(s), ${p.messagesPerMonth.toLocaleString("pt-BR")} mensagens/mês, ${p.maxActiveActions} ações ativas${p.trialDays ? `, teste de ${p.trialDays} dias` : ""}. ${p.features.join("; ")}.`,
  ).join("\n");

  const passos = PASSOS.map((p, i) => `${i + 1}. **${p.title}** — ${p.desc}`).join("\n");

  const recursos = RECURSOS.map(
    ({ grupo, itens }) => `### ${grupo}\n${itens.map((item) => `- ${item}`).join("\n")}`,
  ).join("\n\n");

  const body = `# fechai

> ${DEFINICAO}

Site oficial: ${SITE_URL}
Idioma: português do Brasil (pt-BR)
País de operação: Brasil
Contato: ${ORGANIZATION.email}

## O que é o fechai

O fechai conecta um agente de IA ao WhatsApp de um negócio. O agente responde na
hora, a qualquer hora, com base nas informações que o dono do negócio forneceu
(preços, horários, serviços, regras). Quando não sabe, chama a equipe em vez de
inventar.

Serve para qualquer segmento: clínica, imobiliária, academia, escola, prestador de
serviço, loja. A configuração é feita em uma conversa, pelo painel, sem escrever
código.

## Para quem é

Negócios que recebem contatos pelo WhatsApp e perdem venda por demora na resposta,
principalmente fora do horário comercial. Quem responde manualmente o dia inteiro,
ou considerou contratar alguém só para atender, é o público direto.

## Como funciona

${passos}

## Planos e preços

Todos os valores em reais (BRL), cobrança mensal. Para começar, são ${FRASE_TESTE},
sem cartão de crédito. Mensagem é cada resposta que a IA envia.

${planos}

## Principais recursos

${recursos}

O CRM e a API oficial da Meta são ativados na conta a pedido.

## Tecnologia

Next.js (App Router), TypeScript, PostgreSQL com pgvector para busca vetorial,
Prisma, Redis/BullMQ para filas de follow-up, Stripe para assinaturas.

## Perguntas frequentes

${perguntas(PERGUNTAS)}

## Programa de afiliados

${RESUMO}

${perguntas(PERGUNTAS_AFILIADOS)}

## Links

- Página inicial: ${SITE_URL}/
- CRM e relacionamento: ${SITE_URL}/#crm
- Planos e preços: ${SITE_URL}/#planos
- Criar conta grátis: ${SITE_URL}/cadastro
- Programa de afiliados: ${SITE_URL}/afiliados
- Entrar: ${SITE_URL}/login
- Política de privacidade: ${SITE_URL}/privacidade
- Termos de uso: ${SITE_URL}/termos
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}
