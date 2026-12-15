"use client";

import { useActionState, useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Stethoscope } from "lucide-react";
import { useSaveFeedback } from "@/components/ui/toast";
import type { ClinicorpImportStatus } from "@/modules/scheduling/clinicorp-import-status";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Switch } from "@/components/ui/switch";
import { UnsavedForm } from "@/components/ui/unsaved-changes";
import {
  connectClinicorpAction,
  rereadClinicorpHistoryAction,
  disconnectClinicorpAction,
  loadClinicorpCategoriesAction,
  loadClinicorpProfessionalsAction,
  saveClinicorpSettingsAction,
  setClinicorpToggle,
  testClinicorpConnectionAction,
} from "./actions";

export type ClinicorpBusinessOption = { id: string; name: string };

export type ClinicorpState =
  | { connected: false }
  | {
      connected: true;
      subscriberId: string;
      history?: ClinicorpImportStatus;
      businessId: string | null;
      dentistId: string | null;
      categoryDescription: string | null;
      syncEnabled: boolean;
      checkAvailability: boolean;
      lastError: string | null;
      /** "há 3 horas" — quando o erro aconteceu, já formatado no servidor. */
      lastErrorWhen: string | null;
      businesses: ClinicorpBusinessOption[];
    };

/**
 * Conexão com o Clinicorp (sistema de gestão da clínica).
 *
 * Diferente do Google, que tem botão de consentimento: aqui a pessoa cola o
 * usuário e o token que ela mesma gera no Clinicorp, então a tela precisa dizer
 * ONDE encontrar isso — sem esse caminho, a integração trava na primeira tela e
 * vira chamado de suporte.
 */
export function ClinicorpCard({ state }: { state: ClinicorpState }) {
  if (!state.connected) return <ClinicorpConnectForm />;
  return <ClinicorpConnected state={state} />;
}

function ClinicorpConnectForm() {
  const router = useRouter();
  const id = useId();
  const [result, action, pending] = useActionState(connectClinicorpAction, null);

  useEffect(() => {
    if (result?.ok) router.refresh();
  }, [result, router]);

  return (
    <UnsavedForm action={action} result={result} label="Conexão Clinicorp" className="space-y-3">
      <p className="text-sm text-white/55">
        Conecte para que os horários marcados aqui entrem na agenda da clínica, já ligados à ficha
        do paciente — e para o agente não oferecer um horário que a recepção já ocupou.
      </p>

      <details className="rounded-surface border border-white/10 bg-white/5 p-3">
        <summary className="cursor-pointer text-sm font-medium text-white/80">
          Onde encontro essas credenciais?
        </summary>
        <ol className="mt-2 list-decimal space-y-1 pl-4 text-sm text-white/60">
          <li>Entre no Clinicorp.</li>
          <li>Abra <span className="text-white/80">Gerenciar Assinatura</span>.</li>
          <li>Clique em <span className="text-white/80">Acesso Externo e Integrações</span>.</li>
          <li>
            Copie <span className="text-white/80">Usuário API</span> e{" "}
            <span className="text-white/80">Token API</span>.
          </li>
        </ol>
      </details>

      <Field label="Usuário API" htmlFor={`${id}-user`}>
        <Input {...fieldProps(`${id}-user`)} name="apiUser" autoComplete="off" required />
      </Field>

      <Field label="Token API" htmlFor={`${id}-token`}>
        {/* `password`: é uma credencial e a tela pode estar sendo compartilhada. */}
        <Input
          {...fieldProps(`${id}-token`)}
          name="apiToken"
          type="password"
          autoComplete="off"
          required
        />
      </Field>

      <Field
        label="Id do assinante"
        htmlFor={`${id}-subscriber`}
        hint="O identificador da sua conta no Clinicorp (subscriber_id)."
      >
        <Input
          {...fieldProps(`${id}-subscriber`, { hint: true })}
          name="subscriberId"
          autoComplete="off"
          required
        />
      </Field>

      <Button type="submit" size="sm" loading={pending}>
        Conectar Clinicorp
      </Button>

      {result && !result.ok && <Alert tone="danger">{result.error}</Alert>}
    </UnsavedForm>
  );
}

function ClinicorpConnected({ state }: { state: Extract<ClinicorpState, { connected: true }> }) {
  const router = useRouter();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"sync" | "availability" | null>(null);
  const historySave = useSaveFeedback({ entity: "importação do histórico" });
  const [, startTransition] = useTransition();
  const [settings, saveSettings, savingSettings] = useActionState(
    saveClinicorpSettingsAction,
    null,
  );
  // Campos controlados preservam a seleção quando as opções chegam depois da
  // montagem. O envio abaixo evita também o reset nativo após Server Actions.
  const [businessId, setBusinessId] = useState(state.businessId ?? (state.businesses.length === 1 ? state.businesses[0].id : ""));
  const [dentistId, setDentistId] = useState(state.dentistId ?? "");
  const [category, setCategory] = useState(state.categoryDescription ?? "");

  // Os profissionais só são buscados quando a pessoa abre o seletor: são uma
  // chamada de rede ao Clinicorp, e a agenda carrega em toda navegação. A
  // exceção é já haver escolha salva (o efeito abaixo) — aí a lista é o que
  // traduz o id guardado em nome, e sem ela o card abre mostrando o número.
  const [professionals, setProfessionals] = useState<{ id: string; name: string }[] | null>(null);
  const [loadingPros, setLoadingPros] = useState(false);
  const [categories, setCategories] = useState<{ id: string; name: string }[] | null>(null);
  const [loadingCategories, setLoadingCategories] = useState(false);
  const [testing, startTest] = useTransition();
  const [testResult, setTestResult] = useState<{ ok: boolean; info?: string; error?: string } | null>(null);

  function loadProfessionals() {
    if (professionals || loadingPros) return;
    setLoadingPros(true);
    startTransition(async () => {
      const result = await loadClinicorpProfessionalsAction().catch(() => ({ ok: false as const, error: "Não foi possível carregar os profissionais. Tente novamente." }));
      if (result.ok) { setProfessionals(result.data); setError(null); }
      else setError(result.error);
      setLoadingPros(false);
    });
  }

  function loadCategories() {
    if (categories || loadingCategories) return;
    setLoadingCategories(true);
    startTransition(async () => {
      const result = await loadClinicorpCategoriesAction().catch(() => ({ ok: false as const, error: "Não foi possível carregar as categorias. Tente novamente." }));
      if (result.ok) { setCategories(result.data); setError(null); }
      else setError(result.error);
      setLoadingCategories(false);
    });
  }

  // Com escolha já salva, buscar na montagem: o que está gravado é o id, e só a
  // lista sabe o nome. Sem isso o card abre com "Profissional selecionado ·
  // 4966731235983360" e a pessoa precisa abrir o menu para ver quem é. Sem nada
  // escolhido não há o que traduzir, e a busca continua esperando o clique.
  // Falha aqui não vira alerta: o menu ainda abre e recarrega ao clicar, e a
  // tela não deve acusar erro de algo que a pessoa não pediu.
  useEffect(() => {
    if (!state.dentistId && !state.categoryDescription) return;
    let active = true;
    startTransition(async () => {
      // Marcar como carregando fecha a janela em que um clique rápido no menu
      // dispararia uma segunda chamada (o guard de `loadProfessionals` olha
      // estas flags), além de explicar o "Carregando…" que o botão mostra.
      if (state.dentistId) setLoadingPros(true);
      if (state.categoryDescription) setLoadingCategories(true);
      const [pros, cats] = await Promise.all([
        state.dentistId
          ? loadClinicorpProfessionalsAction().catch(() => null)
          : Promise.resolve(null),
        state.categoryDescription
          ? loadClinicorpCategoriesAction().catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!active) return;
      if (pros?.ok) setProfessionals(pros.data);
      if (cats?.ok) setCategories(cats.data);
      setLoadingPros(false);
      setLoadingCategories(false);
    });
    return () => {
      active = false;
    };
  }, [state.dentistId, state.categoryDescription]);

  function toggle(field: "syncEnabled" | "checkAvailability", next: boolean) {
    setBusy(field === "syncEnabled" ? "sync" : "availability");
    setError(null);
    startTransition(async () => {
      const res = await setClinicorpToggle(field, next);
      if (!res.ok) setError(res.error ?? "Falha ao atualizar.");
      setBusy(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
        <Stethoscope size={16} aria-hidden className="mt-0.5 shrink-0 text-success" />
        <p className="min-w-0 truncate text-sm text-white/70">
          assinante {state.subscriberId}
        </p>
      </div>

      <Button type="button" size="sm" variant="outline" loading={testing} onClick={() => startTest(async () => {
        setTestResult(await testClinicorpConnectionAction().catch(() => ({ ok: false, error: "Não foi possível testar a conexão. Tente novamente." })));
      })}>
        Testar conexão
      </Button>
      {testResult && <Alert tone={testResult.ok ? "success" : "danger"}>{testResult.info ?? testResult.error}</Alert>}

      {state.history && <section className="space-y-3 rounded-surface border border-current/15 p-4 text-sm">
        <h3 className="font-semibold">Histórico de pacientes</h3>
        <p role="status">{state.history.stage}</p>
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {Object.entries({ Pessoas: state.history.total, Consultas: state.history.visits, Orçamentos: state.history.estimates })
            .map(([label, count]) => <div key={label}>
              <dt className="text-xs opacity-75">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{count.toLocaleString("pt-BR")}</dd>
            </div>)}
        </dl>
        {state.history.since && <p>Histórico lido até {state.history.since}, do mais recente para o mais antigo.</p>}
        {state.history.retry && <p>Próxima leitura a partir de {state.history.retry} (Brasília).</p>}
        <p className="text-xs opacity-75">Totais da conta. O Fechai lê a Clinicorp em segundo plano, sem enviar mensagens. Consulte os dados na ficha de cada contato.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => router.refresh()}>Atualizar progresso</Button>
          {state.history.complete && <ConfirmButton size="sm" disabled={historySave.saving}
            confirm={{ title: "Reler o histórico da conta?", description: "O Fechai voltará a consultar os cadastros, consultas e orçamentos em lotes. Os registros existentes serão atualizados sem apagar o histórico.", confirmLabel: "Agendar releitura" }}
            onConfirm={async () => {
              const result = await historySave.run(rereadClinicorpHistoryAction);
              if (result.ok) router.refresh();
            }}>Reler histórico</ConfirmButton>}
        </div>
      </section>}

      {/* A credencial pode vencer sem ninguém perceber: o último erro fica à
          vista em vez de só no log do servidor. */}
      {state.lastError && (
        <Alert tone="warn">
          Falha no envio ao Clinicorp{state.lastErrorWhen ? ` ${state.lastErrorWhen}` : ""}: {state.lastError}
        </Alert>
      )}

      {/* Via onSubmit + transition, pois <form action> dispara um reset nativo
          no commit do React (até selects controlados voltam à primeira opção).
          Preferências devem continuar preenchidas após sucesso ou erro. */}
      <UnsavedForm result={settings} label="Preferências Clinicorp" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => saveSettings(data));
      }} className="space-y-3">
        {/*
          `SelectMenu` no lugar do `<select>` nativo: o menu do sistema abre
          claro sobre este painel escuro e ignora os tokens da marca (mesmo
          motivo do formulário de conta em admin/clientes). O rótulo é o `<p>`
          abaixo, referenciado via `labelledBy` — não o `<label>` do `Field`,
          que não tem `id` próprio (ele associa pelo `htmlFor` de um controle
          nativo, que o `SelectMenu` não é).
        */}
        <div>
          <p id={`${id}-business-label`} className="text-sm font-medium text-ink panel:text-white/85">
            Clínica
          </p>
          <p className="mt-1 text-sm text-neutral panel:text-white/55">
            Onde os horários marcados aqui vão entrar.
          </p>
          <div className="mt-2">
            <SelectMenu
              labelledBy={`${id}-business-label`}
              label="Clínica"
              name="businessId"
              size="sm"
              value={businessId}
              onChange={setBusinessId}
              options={[
                // A opção vazia É o placeholder aqui: `SelectMenu` cai na
                // primeira opção quando o valor atual não está na lista
                // (`Math.max(findIndex, 0)`), então sem ela o botão mostraria a
                // primeira clínica como se já estivesse escolhida — e o envio
                // falharia no servidor contradizendo o que a tela mostra.
                { value: "", label: "Escolha a clínica" },
                ...(businessId && !state.businesses.some((b) => b.id === businessId)
                  ? [{ value: businessId, label: `Clínica selecionada · ${businessId}` }]
                  : []),
                ...state.businesses.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </div>
        </div>

        <div>
          <p id={`${id}-dentist-label`} className="flex items-center gap-1.5 text-sm font-medium text-ink panel:text-white/85">
            Profissional padrão
            <span className="font-normal text-neutral panel:text-white/50">(opcional)</span>
          </p>
          <p className="mt-1 text-sm text-neutral panel:text-white/55">
            Escolha quem vai atender para o horário aparecer na agenda desse profissional.
          </p>
          {/* `onPointerDown` em captura: dispara ANTES do clique que abre o
              menu, para a lista já estar a caminho quando as opções aparecem.
              `SelectMenu` não expõe onFocus/onMouseDown (o gatilho de carga do
              `<select>` nativo) — seu controle é um `<button>` só com onClick. */}
          <div className="mt-2" onPointerDownCapture={loadProfessionals}>
            <SelectMenu
              labelledBy={`${id}-dentist-label`}
              label="Profissional padrão"
              name="dentistId"
              size="sm"
              value={dentistId}
              onChange={setDentistId}
              placeholder="Nenhum"
              options={[
                { value: "", label: "Nenhum" },
                // Antes de a lista chegar, o valor salvo precisa existir como
                // opção — senão o menu "esquece" a escolha ao renderizar. O id
                // cru não diz nada a quem lê, então o rótulo é provisório
                // enquanto carrega; se a lista vier e o id não estiver nela, o
                // profissional saiu do Clinicorp e a tela precisa dizer isso.
                ...(dentistId && !professionals?.some((p) => p.id === dentistId)
                  ? [
                      {
                        value: dentistId,
                        label: professionals
                          ? `Profissional removido do Clinicorp · ${dentistId}`
                          : "Carregando…",
                      },
                    ]
                  : []),
                ...(professionals ?? []).map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>
          {loadingPros && <p className="mt-1 text-xs text-white/50" role="status">Carregando profissionais…</p>}
        </div>

        <div>
          <p id={`${id}-category-label`} className="flex items-center gap-1.5 text-sm font-medium text-ink panel:text-white/85">
            Categoria do agendamento
            <span className="font-normal text-neutral panel:text-white/50">(opcional)</span>
          </p>
          <p className="mt-1 text-sm text-neutral panel:text-white/55">
            Selecione Avaliação para usar essa categoria e cor na agenda. O procedimento é um campo separado no Clinicorp.
          </p>
          <div className="mt-2" onPointerDownCapture={loadCategories}>
            <SelectMenu
              labelledBy={`${id}-category-label`}
              label="Categoria do agendamento"
              name="categoryDescription"
              value={category}
              onChange={setCategory}
              placeholder="Sem categoria"
              options={[
                { value: "", label: "Sem categoria" },
                // Categoria é gravada pelo NOME, então o rótulo já é legível sem
                // a lista; o sufixo só marca que ainda não confirmamos que ela
                // existe lá — e vira aviso se a lista vier sem ela.
                ...(category && !categories?.some((c) => c.name === category)
                  ? [
                      {
                        value: category,
                        label: categories
                          ? `${category} (não existe mais no Clinicorp)`
                          : category,
                      },
                    ]
                  : []),
                // Uma opção por NOME, não por categoria: o que gravamos é o
                // nome (o `CategoryId` é resolvido na hora de enviar), então
                // duas categorias homônimas dariam duas opções com o mesmo
                // `value` — chave repetida no React e as duas aparecendo
                // marcadas ao escolher qualquer uma. Colapsadas numa linha só,
                // desabilitada, que diz o que corrigir no Clinicorp.
                ...[...new Set((categories ?? []).map((c) => c.name))].map((name) => {
                  const duplicate =
                    (categories ?? []).filter((other) => other.name === name).length > 1;
                  return {
                    value: name,
                    label: duplicate ? `${name} (nome duplicado no Clinicorp)` : name,
                    disabled: duplicate,
                  };
                }),
              ]}
            />
          </div>
          {loadingCategories && <p className="mt-1 text-xs text-white/50" role="status">Carregando categorias…</p>}
        </div>

        <Button type="submit" size="sm" variant="outline" loading={savingSettings}>
          Salvar preferências
        </Button>
        {settings && !settings.ok && <Alert tone="danger">{settings.error}</Alert>}
        {settings?.ok && <Alert tone="success">{settings.info}</Alert>}
      </UnsavedForm>

      <div className="space-y-3 border-t border-white/10 pt-3">
        <div className="flex items-center justify-between gap-3">
          <p id="clinicorp-sync-desc" className="text-sm text-white/65">
            Enviar novos horários para o Clinicorp
          </p>
          <Switch
            checked={state.syncEnabled}
            loading={busy === "sync"}
            label={`Enviar para o Clinicorp: ${state.syncEnabled ? "ligado" : "desligado"}`}
            describedBy="clinicorp-sync-desc"
            onCheckedChange={(next) => toggle("syncEnabled", next)}
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <p id="clinicorp-avail-desc" className="text-sm text-white/65">
            Consultar a agenda da clínica antes de marcar
          </p>
          <Switch
            checked={state.checkAvailability}
            loading={busy === "availability"}
            label={`Consultar a agenda do Clinicorp: ${state.checkAvailability ? "ligado" : "desligado"}`}
            describedBy="clinicorp-avail-desc"
            onCheckedChange={(next) => toggle("checkAvailability", next)}
          />
        </div>
      </div>

      <ConfirmButton
        size="sm"
        confirm={{
          title: "Desconectar o Clinicorp?",
          description:
            "Os horários já enviados continuam lá; os novos deixam de ser enviados e o agente volta a olhar só a agenda daqui. Suas credenciais são apagadas.",
          confirmLabel: "Desconectar",
          tone: "danger",
        }}
        onConfirm={async () => {
          const res = await disconnectClinicorpAction();
          if (!res.ok) setError(res.error ?? "Falha ao desconectar.");
          else router.refresh();
        }}
      >
        Desconectar
      </ConfirmButton>

      {error && <Alert tone="danger">{error}</Alert>}
    </div>
  );
}
