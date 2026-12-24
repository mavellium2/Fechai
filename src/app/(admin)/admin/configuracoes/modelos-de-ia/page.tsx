import { Suspense } from "react";
import { requireSuperadmin } from "@/lib/session";
import { loadAiCosts } from "@/modules/admin/ai-cost";
import { AI_MODELS, getActiveModel, getAiSettingMeta } from "@/modules/ai";
import { activeEmbeddingModel } from "@/modules/ai/embeddings";
import type { ProviderKey } from "@/modules/ai/types";
import { getUsageOverview, PROVIDER_ENV_KEY } from "@/modules/ai/usage";
import { isDeepSeek } from "@/modules/ai/balance";
import { listCredentials } from "@/modules/ai/credentials";
import { getCooldownMinutes, listChainForAdmin } from "@/modules/ai/chain";
import { Alert } from "@/components/ui/alert";
import { SectionTabs } from "../SectionTabs";
import { SettingsSectionHeader } from "../SettingsSectionHeader";
import { ModelPicker } from "./ModelPicker";
import { FallbackChain } from "./FallbackChain";
import { CredentialsManager } from "./CredentialsManager";
import { CooldownSetting } from "./CooldownSetting";
import { DeepSeekBalance, DeepSeekBalanceLoading } from "./DeepSeekBalance";
import { UsagePanel } from "./UsagePanel";

export const metadata = { title: "Modelos de IA" };

const ALL_PROVIDERS: ProviderKey[] = ["gemini", "openai", "grok", "groq", "custom"];

const TABS = [
  { key: "resposta", label: "Quem responde" },
  { key: "chaves", label: "Chaves" },
  { key: "uso", label: "Uso" },
  { key: "catalogo", label: "Catálogo" },
] as const;

type Tab = (typeof TABS)[number]["key"];

/**
 * Painel de IA da plataforma.
 *
 * Era uma coluna com sete seções empilhadas — modelo ativo, teste, uso,
 * sequência, chaves, quarentena e catálogo — sem hierarquia entre elas, o que
 * deixava o principal ("quem atende meus leads agora?") no mesmo peso do
 * acessório. Agora são quatro abas, uma por pergunta:
 *
 * - **Quem responde** — quem atende agora, com teste, a ordem e a espera.
 * - **Chaves** — as credenciais dos provedores.
 * - **Uso** — saldo da DeepSeek e consumo por dia, por cliente e por provedor.
 * - **Catálogo** — os modelos disponíveis e o padrão de quem não montou uma ordem.
 */
export default async function AdminIaPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string }>;
}) {
  await requireSuperadmin();
  const { aba } = await searchParams;
  const tab: Tab = (TABS as readonly { key: string }[]).some((t) => t.key === aba)
    ? (aba as Tab)
    : "resposta";

  const [active, meta, usage, credentials, chainRows, cooldownMinutes, costs] = await Promise.all([
    getActiveModel(),
    getAiSettingMeta(),
    getUsageOverview(),
    listCredentials(),
    listChainForAdmin(),
    getCooldownMinutes(),
    tab === "uso" ? loadAiCosts() : null,
  ]);

  // A chave vive só no servidor — mandamos ao client apenas "existe ou não".
  const models = AI_MODELS.map((m) => ({ ...m, keyConfigured: Boolean(process.env[m.envKey]) }));
  const embedding = activeEmbeddingModel();
  const keyConfigured = Object.fromEntries(
    ALL_PROVIDERS.map((p) => [p, Boolean(PROVIDER_ENV_KEY[p] && process.env[PROVIDER_ENV_KEY[p]])]),
  ) as Record<ProviderKey, boolean>;

  /**
   * O que pode entrar num degrau: os modelos do catálogo cujo provedor tem
   * chave (no `.env` OU cadastrada no painel) e os provedores personalizados.
   *
   * Modelo sem chave nenhuma sai da lista — oferecê-lo só produz um degrau que
   * falha na primeira chamada.
   */
  const hasKeyInPanel = new Set(credentials.map((c) => c.provider));
  const chainModels = [
    ...AI_MODELS.filter(
      (m) => Boolean(process.env[m.envKey]) || hasKeyInPanel.has(m.provider),
    ).map((m) => ({
      id: m.id,
      label: m.label,
      provider: m.provider,
      envConfigured: Boolean(process.env[m.envKey]),
    })),
    // Um "modelo" por credencial personalizada: o nome do modelo é dela.
    ...credentials
      .filter((c) => c.provider === "custom" && c.modelId)
      .map((c) => ({
        id: c.modelId!,
        label: `${c.label} · ${c.modelId}`,
        provider: "custom",
        envConfigured: false,
        custom: true,
      })),
  ];

  // O primeiro degrau LIGADO é quem atende de fato — não o "modelo ativo" do
  // catálogo, que é só o padrão de quem nunca montou uma sequência.
  const firstStep = chainRows.find((r) => r.enabled);
  const firstModel = chainModels.find((m) => m.id === firstStep?.modelId);
  const firstLabel = firstModel?.label ?? active.label;
  const firstKeyOk = firstStep?.credentialId
    ? true
    : firstModel
      ? firstModel.envConfigured
      : Boolean(process.env[active.envKey]);

  return (
    <div className="w-full space-y-6">
      <SettingsSectionHeader
        title="Modelos de IA"
        description="Escolha quem responde os leads de todas as contas e quem assume quando um modelo falha."
      />

      <SectionTabs
        label="Seções de Modelos de IA"
        tabs={TABS}
        active={tab}
        href={(key) => (key === "resposta" ? "/admin/configuracoes/modelos-de-ia" : `/admin/configuracoes/modelos-de-ia?aba=${key}`)}
      />

      {!firstKeyOk && (
        <Alert tone="warn">
          {firstLabel}, o principal, está sem chave. O agente responde em modo demonstração até você
          cadastrar uma em Chaves.
        </Alert>
      )}

      {tab === "resposta" && (
        <div className="max-w-5xl space-y-8">
          <FallbackChain initial={chainRows} models={chainModels} credentials={credentials} />
          <CooldownSetting minutes={cooldownMinutes} />
        </div>
      )}

      {tab === "chaves" && <CredentialsManager credentials={credentials} serverKeys={keyConfigured} />}

      {costs && (
        <UsagePanel
          providers={usage.providers}
          daily={usage.daily}
          customLabel={[...new Set(credentials.filter((c) => c.provider === "custom").map((c) => c.label))].join(", ") || null}
          balances={credentials.filter(isDeepSeek).map((c) => (
            <Suspense key={c.id} fallback={<DeepSeekBalanceLoading label={c.label} />}>
              <DeepSeekBalance credential={{ id: c.id, label: c.label }} />
            </Suspense>
          ))}
          costs={costs}
          historicalEstimateTokens={usage.historicalEstimateTokens}
          keyConfigured={keyConfigured}
        />
      )}

      {tab === "catalogo" && (
        <section aria-labelledby="catalogo-titulo">
          <h3 id="catalogo-titulo" className="font-display text-lg font-semibold text-white">Modelos disponíveis</h3>
          <p className="mb-4 mt-1 max-w-prose text-sm text-white/70">
            O escolhido aqui responde só enquanto não houver uma ordem montada em Quem responde.
            {embedding && ` Embeddings: ${embedding}.`}
            {meta &&
              ` Última troca em ${meta.updatedAt.toLocaleDateString("pt-BR")}${meta.updatedBy ? ` por ${meta.updatedBy}` : ""}.`}
          </p>
          <ModelPicker models={models} activeId={active.id} />
        </section>
      )}
    </div>
  );
}
