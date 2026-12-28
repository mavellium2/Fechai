"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import posthog from "posthog-js";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  MapPin,
  Megaphone,
  Store,
  Handshake,
  Search,
  Camera,
  ThumbsUp,
  Ellipsis,
  Briefcase,
  UserRound,
  MessagesSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioCards } from "@/components/ui/radio-cards";
import { PasswordStrength } from "@/components/ui/password-strength";
import { TypingToCheck } from "@/components/ui/TypingToCheck";
import { cn } from "@/lib/utils";
import { MIN_PASSWORD_LENGTH, isStrongPassword, firstPasswordIssue } from "@/lib/password";
import {
  EmailField,
  PasswordField,
  LabeledField,
  PhoneField,
  SelectField,
} from "../../_components/fields";
import { useAvisaPalco } from "../../_components/palco/avisos";
import {
  isValidPhone,
  BRAZILIAN_STATES,
  STATE_NAMES,
  BUSINESS_SEGMENTS,
  OTHER_VALUE,
  OTHER_DETAIL_MAX,
  JOB_FUNCTIONS,
} from "@/lib/br-lead";
import { listMunicipalities, type Municipality } from "@/lib/br-address";
import {
  checkAnswers,
  flowOf,
  isVisible,
  otherKey,
  selectedOf,
  SIGNUP_FLOWS,
  type Answers,
  type Question,
} from "@/modules/signup/questions";
import type { DraftForm } from "@/modules/signup/draft-form";
import { SIGNUP_BLOCK_MESSAGES as BLOCK_MESSAGES, type SignupBlock } from "@/modules/signup/blocks";
import { ChoiceGroup } from "./ChoiceGroup";
import { Turnstile } from "./Turnstile";

type Phase = "idle" | "loading" | "done";
type StepId = "segment" | "person" | "company" | "routine";

const SEGMENT_CARDS = BUSINESS_SEGMENTS.map(({ value, label, emoji }) => ({
  value,
  label,
  icon: () => <span aria-hidden>{emoji}</span>,
}));

const STATE_OPTIONS = BRAZILIAN_STATES.map((uf) => ({ value: uf, label: uf, hint: STATE_NAMES[uf] }));

// Esta versão do lucide não traz mais ícones de marca (Instagram/Facebook), e
// o nome no rótulo já identifica o canal — os ícones aqui são só apoio visual.
const REFERRAL_CARDS = [
  { value: "indicacao", label: "Indicação", icon: Handshake },
  { value: "google", label: "Google", icon: Search },
  { value: "instagram", label: "Instagram", icon: Camera },
  { value: "facebook", label: "Facebook", icon: ThumbsUp },
  { value: OTHER_VALUE, label: "Outro", icon: Ellipsis },
] as const;

type FormState = {
  businessSegment: string;
  name: string;
  email: string;
  password: string;
  passwordConfirm: string;
  phone: string;
  jobFunction: string;
  /** Preenchido só quando `jobFunction` é "outro". */
  jobFunctionOther: string;
  businessName: string;
  state: string;
  city: string;
  /** "Qual é o seu negócio?", só quando `businessSegment` é "outro". */
  businessSegmentOther: string;
  /** Respostas sobre o negócio (`modules/signup/questions.ts`). */
  answers: Answers;
  referralSource: string;
  /** Mesma regra: só existe quando a escolha foi "Outro". */
  referralSourceOther: string;
  /** Autorização para novidades e ajuda pelo WhatsApp. */
  whatsappOptIn: boolean;
};

const EMPTY: FormState = {
  businessSegment: "",
  name: "",
  email: "",
  password: "",
  passwordConfirm: "",
  phone: "",
  jobFunction: "",
  jobFunctionOther: "",
  businessName: "",
  state: "",
  city: "",
  businessSegmentOther: "",
  answers: {},
  referralSource: "",
  referralSourceOther: "",
  whatsappOptIn: true,
};

type Errors = Record<string, string | undefined>;

/** Cadastro pela metade, guardado sem a senha neste navegador. */
const STORAGE_KEY = "fechai:cadastro";
const STORAGE_TTL_MS = 30 * 86_400_000;
type Saved = { form: DraftForm; step: number; token?: string };

function forget() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* navegador sem armazenamento */ }
}

function readStored(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as (Saved & { savedAt: number }) | null;
    return saved && Date.now() - saved.savedAt < STORAGE_TTL_MS ? saved : null;
  } catch {
    return null;
  }
}

/** O que pode ser guardado: tudo menos a senha e a confirmação. */
function draftOf(form: FormState): DraftForm {
  const rest: Partial<FormState> = { ...form };
  delete rest.password;
  delete rest.passwordConfirm;
  return rest as DraftForm;
}

export function CadastroForm({ turnstileSiteKey, resumed }: { turnstileSiteKey: string | null; resumed: Saved | null }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Afiliado entra só pelo link da landing (/cadastro?tipo=afiliado): a conta
  // de cliente nasce junto, é ela que dá acesso ao painel.
  const affiliate = searchParams.get("tipo") === "afiliado";
  const reduced = useReducedMotion();
  const businessNameId = useId();

  const [index, setIndex] = useState(0);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [formError, setFormError] = useState<string | null>(null);
  useAvisaPalco(phase, formError);
  const [robotToken, setRobotToken] = useState<string | null>(null);
  // O token vale uma vez: depois de um envio recusado, o widget é recriado.
  const [robotAttempt, setRobotAttempt] = useState(0);
  // Direção da transição: avançar entra pela direita, voltar pela esquerda.
  const [direction, setDirection] = useState<1 | -1>(1);

  const [cities, setCities] = useState<Municipality[]>([]);
  const [citiesLoading, setCitiesLoading] = useState(false);
  /** Só a resposta do pedido mais recente de municípios é aplicada. */
  const cityRun = useRef(0);
  const [draftToken, setDraftToken] = useState<string | undefined>();
  const [block, setBlock] = useState<SignupBlock | null>(null);
  const [checking, setChecking] = useState(false);
  const [restored, setRestored] = useState(false);
  // A senha não é guardada: quem volta adiante da tela 2 a cria de novo no fim.
  const [needsPassword, setNeedsPassword] = useState(false);

  const loadCities = useCallback(async (uf: string) => {
    const run = ++cityRun.current;
    setCitiesLoading(true);
    const list = await listMunicipalities(uf);
    if (cityRun.current !== run) return; // outra UF foi escolhida no meio
    setCities(list);
    setCitiesLoading(false);
  }, []);

  useEffect(() => {
    // Depois de montar: o servidor não enxerga o que o navegador guardou.
    const saved = resumed ?? readStored();
    if (!saved?.form) return;
    const frame = requestAnimationFrame(() => {
      setForm({ ...EMPTY, ...saved.form });
      setIndex(saved.step);
      setDraftToken(saved.token);
      setNeedsPassword(saved.step >= 2);
      setRestored(true);
      if (saved.form.state) void loadCities(saved.form.state);
    });
    return () => cancelAnimationFrame(frame);
  }, [resumed, loadCities]);

  useEffect(() => {
    if (index === 0 || phase !== "idle") return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ form: draftOf(form), step: index, token: draftToken, savedAt: Date.now() }));
    } catch { /* navegador sem armazenamento: só não retoma */ }
  }, [form, index, draftToken, phase]);

  function startOver() {
    forget();
    setForm(EMPTY);
    setErrors({});
    setIndex(0);
    setDraftToken(undefined);
    setBlock(null);
    setNeedsPassword(false);
    setRestored(false);
  }

  // Antes da escolha, a barra mostra o fluxo mais comum (quatro telas).
  const flow = flowOf(form.businessSegment) ?? SIGNUP_FLOWS.odontologia;
  const steps = [
    { id: "segment" as StepId, label: "Negócio", icon: Store, title: "Qual é o seu negócio?", subtitle: "As próximas perguntas mudam conforme a resposta." },
    { id: "person" as StepId, label: "Você", icon: UserRound, title: "Quem é você", subtitle: "O e-mail e a senha são o seu acesso ao painel." },
    { id: "company" as StepId, label: flow.stepLabel, icon: Building2, title: flow.title, subtitle: "Ajuda a gente a preparar o agente pro seu contexto." },
    ...(flow.routine.length
      ? [{ id: "routine" as StepId, label: "Rotina", icon: MessagesSquare, title: "Como vocês trabalham", subtitle: "Para o fechai começar pelo que mais pesa hoje." }]
      : []),
  ];
  const current = steps[index]!;
  const last = index === steps.length - 1;

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    if (key === "email" || key === "jobFunction") setBlock(null);
    // O aviso some assim que a pessoa mexe no campo — não fica preso na tela.
    setErrors((e) => (key in e ? { ...e, [key]: undefined } : e));
  }

  function answer(key: string, value: string | string[]) {
    setForm((f) => ({ ...f, answers: { ...f.answers, [key]: value } }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  /** Trocar o tipo de negócio descarta as respostas do tipo anterior. */
  function selectSegment(segment: string) {
    setForm((f) => (f.businessSegment === segment ? f : { ...f, businessSegment: segment, answers: {} }));
    setErrors({});
  }

  /**
   * UF escolhida: carrega os municípios. Lista vazia (IBGE fora do ar) deixa a
   * cidade como campo de texto, e o cadastro não trava.
   */
  async function selectState(uf: string) {
    setForm((f) => ({ ...f, state: uf, city: "" }));
    setErrors((e) => ({ ...e, state: undefined, city: undefined }));
    await loadCities(uf);
  }

  /** Regras de cada tela. Devolve {} quando pode avançar. */
  function validate(id: StepId): Errors {
    const e: Errors = {};
    if (id === "segment") {
      if (!form.businessSegment) e.businessSegment = "Escolha qual é o seu negócio.";
    }
    if (id === "person") {
      if (form.name.trim().length < 2) e.name = "Informe seu nome.";
      if (!/.+@.+\..+/.test(form.email.trim())) e.email = "Informe um e-mail válido.";
      if (!needsPassword || form.password) Object.assign(e, passwordErrors());
      if (!isValidPhone(form.phone)) e.phone = "Telefone inválido — inclua o DDD.";
      if (!form.jobFunction) e.jobFunction = "Selecione sua função.";
      else if (form.jobFunction === OTHER_VALUE && !form.jobFunctionOther.trim())
        e.jobFunctionOther = "Conte qual é a sua função.";
    }
    if (id === "company") {
      if (form.businessName.trim().length < 2) e.businessName = "Informe o nome.";
      if (form.businessSegment === OTHER_VALUE && !form.businessSegmentOther.trim())
        e.businessSegmentOther = "Conte qual é o seu negócio.";
      if (!form.state) e.state = "Selecione o estado.";
      if (!form.city.trim()) e.city = "Selecione a cidade.";
      Object.assign(e, checkAnswers(flow.company, form.answers).errors);
    }
    if (id === "routine") Object.assign(e, checkAnswers(flow.routine, form.answers).errors);
    if (id === steps.at(-1)!.id) {
      if (needsPassword) Object.assign(e, passwordErrors());
      if (!form.referralSource) e.referralSource = "Selecione uma opção.";
      else if (form.referralSource === OTHER_VALUE && !form.referralSourceOther.trim())
        e.referralSourceOther = "Conte como você conheceu o fechai.";
    }
    return e;
  }

  function passwordErrors(): Errors {
    const e: Errors = {};
    if (!isStrongPassword(form.password)) {
      // A checklist abaixo do campo já mostra tudo o que falta; aqui vai só
      // a primeira pendência, para o erro não repetir a lista inteira.
      e.password = form.password
        ? `Falta: ${firstPasswordIssue(form.password)?.toLowerCase()}.`
        : "Crie uma senha.";
    }
    if (form.passwordConfirm !== form.password) e.passwordConfirm = "As senhas não são iguais.";
    return e;
  }

  /** Guarda onde a pessoa parou e, na tela 2, confere se ela pode abrir uma conta. */
  async function saveStep(step: number): Promise<{ block?: SignupBlock; token?: string; error?: string }> {
    try {
      const res = await fetch("/api/register/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ form: draftOf(form), step, token: draftToken, turnstileToken: robotToken ?? undefined }),
      });
      const data = await res.json().catch(() => ({}));
      return res.ok ? data : { error: data.error };
    } catch {
      return {}; // sem rede aqui não trava: o envio final confere tudo de novo
    }
  }

  async function goNext() {
    const found = validate(current.id);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    setErrors({});
    setFormError(null);
    const next = Math.min(index + 1, steps.length - 1);
    if (current.id === "person") {
      if (turnstileSiteKey && !robotToken && !draftToken) {
        setFormError("Aguarde a verificação de segurança e clique de novo.");
        return;
      }
      setChecking(true);
      const result = await saveStep(next);
      setChecking(false);
      if (result.block || result.error) {
        setBlock(result.block ?? null);
        setFormError(result.error ?? null);
        setRobotAttempt((n) => n + 1);
        return;
      }
      setDraftToken(result.token);
      if (form.password) setNeedsPassword(false);
    } else if (draftToken) {
      void saveStep(next);
    }
    setDirection(1);
    setIndex(next);
  }

  function goBack() {
    setErrors({});
    setDirection(-1);
    setIndex((i) => Math.max(i - 1, 0));
  }

  async function submit() {
    // Revalida todas as telas: o botão final não pode confiar só na navegação.
    for (const [position, step] of steps.entries()) {
      const found = validate(step.id);
      if (Object.keys(found).length > 0) {
        setErrors(found);
        setDirection(-1);
        setIndex(position);
        return;
      }
    }

    if (turnstileSiteKey && !robotToken) {
      setFormError("Aguarde a verificação de segurança e clique de novo.");
      return;
    }

    setFormError(null);
    setPhase("loading");
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          roles: affiliate ? ["cliente", "afiliado"] : ["cliente"],
          turnstileToken: robotToken ?? undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.block) {
          setBlock(data.block);
          setDirection(-1);
          setIndex(1);
          setRobotAttempt((n) => n + 1);
          setPhase("idle");
          return;
        }
        throw new Error(data.error ?? "Não conseguimos criar sua conta. Tente de novo.");
      }
      const result = await signIn("credentials", {
        email: form.email,
        password: form.password,
        redirect: false,
      });
      if (result?.error)
        throw new Error("Conta criada, mas o login falhou — entre pela tela de login.");
      const session = await fetch("/api/auth/session").then((r) => r.json()).catch(() => null);
      if (session?.user?.id) {
        posthog.identify(session.user.id, {
          role: session.user.role,
        });
        posthog.capture("account_registered", { role: session.user.role });
      }
      forget();
      setPhase("done"); // digitando → check antes de navegar
      setTimeout(() => {
        // A conta já nasce no plano grátis com teste: o primeiro passo é a
        // conversa de onboarding, não a escolha de plano (que segue em /planos).
        router.push("/onboarding");
        router.refresh();
      }, 450);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Erro inesperado. Tente de novo.");
      setRobotAttempt((n) => n + 1);
      setPhase("idle");
    }
  }

  function renderQuestions(questions: readonly Question[]) {
    return questions.filter((question) => isVisible(question, form.answers)).map((question) => {
      const selected = selectedOf(form.answers, question.key);
      const detail = otherKey(question.key);
      return (
        <div key={question.key} className="space-y-3">
          <ChoiceGroup
            name={question.key}
            label={question.label}
            options={question.options}
            selected={selected}
            max={question.max}
            onChange={(values) => answer(question.key, question.max === 1 ? values[0] ?? "" : values)}
            optional={question.optional}
            error={errors[question.key]}
          />
          {selected.includes(OTHER_VALUE) && (
            <OtherDetail
              label="Qual?"
              name={detail}
              value={(form.answers[detail] as string | undefined) ?? ""}
              onChange={(v) => answer(detail, v)}
              error={errors[detail]}
              reduced={reduced}
            />
          )}
        </div>
      );
    });
  }

  const busy = phase !== "idle" || checking;

  const passwordFields = (
    <>
      <div>
        <PasswordField
          minLength={MIN_PASSWORD_LENGTH}
          hint="Use algo que só você saiba."
          autoComplete="new-password"
          value={form.password}
          onValueChange={(v) => set("password", v)}
          error={errors.password}
        />
        <PasswordStrength password={form.password} />
      </div>

      <PasswordField
        label="Confirmar senha"
        name="passwordConfirm"
        autoComplete="new-password"
        hint="Digite de novo para conferir."
        value={form.passwordConfirm}
        onValueChange={(v) => set("passwordConfirm", v)}
        error={errors.passwordConfirm}
      />

      <PasswordMatch password={form.password} confirm={form.passwordConfirm} />
    </>
  );

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-ink">Crie sua conta</h1>
      <p className="mt-1 text-sm text-neutral">
        Poucas perguntas. Sem cartão de crédito.
      </p>

      <Stepper steps={steps} index={index} />

      {restored && (
        <p className="mt-4 flex flex-wrap items-baseline justify-between gap-2 text-sm text-neutral">
          Continuando de onde você parou.
          <button type="button" onClick={startOver} className="underline underline-offset-2 hover:text-ink">Começar de novo</button>
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!last) void goNext();
          else void submit();
        }}
        noValidate
        className="mt-6"
      >
        {/* `mode="popLayout"` evita os dois passos ocuparem altura ao mesmo
            tempo durante a troca — sem isso o formulário "pula". */}
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <motion.div
            key={current.id}
            custom={direction}
            initial={reduced ? false : { opacity: 0, x: direction * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, x: direction * -24 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-iris/10 text-iris">
                <current.icon size={18} aria-hidden />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-ink">{current.title}</h2>
                <p className="text-sm text-neutral">{current.subtitle}</p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              {current.id === "segment" && (
                <fieldset>
                  <legend className="sr-only">Qual é o seu negócio?</legend>
                  <RadioCards
                    name="businessSegment"
                    options={SEGMENT_CARDS}
                    value={form.businessSegment}
                    onChange={selectSegment}
                    columns={1}
                  />
                  {errors.businessSegment && (
                    <p role="alert" className="mt-2 text-sm text-danger">
                      {errors.businessSegment}
                    </p>
                  )}
                </fieldset>
              )}

              {current.id === "person" && (
                <>
                  <TextField
                    label="Nome"
                    name="name"
                    value={form.name}
                    onChange={(v) => set("name", v)}
                    placeholder="Ex: Ana Souza"
                    autoComplete="name"
                    error={errors.name}
                    autoFocus
                  />

                  <EmailField
                    value={form.email}
                    onValueChange={(v) => set("email", v)}
                    error={errors.email}
                    onValidate={(err) => setErrors((e) => ({ ...e, email: err ?? undefined }))}
                  />

                  {passwordFields}

                  <PhoneField
                    name="phone"
                    label="Telefone"
                    value={form.phone}
                    onChange={(v) => set("phone", v)}
                    error={errors.phone}
                    onValidate={(err) => setErrors((e) => ({ ...e, phone: err ?? undefined }))}
                  />

                  <label className="flex cursor-pointer items-start gap-2.5 text-sm text-neutral">
                    <input
                      type="checkbox"
                      name="whatsappOptIn"
                      checked={form.whatsappOptIn}
                      onChange={(e) => set("whatsappOptIn", e.currentTarget.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-iris"
                    />
                    Quero receber novidades e ajuda pelo WhatsApp
                  </label>

                  <SelectField
                    label="Função"
                    name="jobFunction"
                    icon={Briefcase}
                    // "Dentista" só faz sentido em clínica; o valor gravado é o mesmo.
                    options={JOB_FUNCTIONS.map((f) => (f.value === "dono_dentista" && form.businessSegment !== "odontologia" ? { ...f, label: "Dono(a)" } : f))}
                    value={form.jobFunction}
                    onChange={(v) => set("jobFunction", v)}
                    placeholder="Selecione sua função"
                    error={errors.jobFunction}
                  />

                  {form.jobFunction === OTHER_VALUE && (
                    <OtherDetail
                      label="Qual é a sua função?"
                      name="jobFunctionOther"
                      value={form.jobFunctionOther}
                      onChange={(v) => set("jobFunctionOther", v)}
                      placeholder="Ex: Marketing"
                      error={errors.jobFunctionOther}
                      reduced={reduced}
                    />
                  )}
                </>
              )}

              {current.id === "company" && (
                <>
                  <LabeledField label={flow.nameLabel} htmlFor={businessNameId} error={errors.businessName}>
                    <div className="relative">
                      <Store
                        size={16}
                        className="pointer-events-none absolute inset-y-0 left-3 my-auto text-neutral"
                        aria-hidden
                      />
                      <Input
                        id={businessNameId}
                        name="businessName"
                        value={form.businessName}
                        onChange={(e) => set("businessName", e.currentTarget.value)}
                        placeholder={flow.namePlaceholder}
                        autoComplete="organization"
                        aria-invalid={Boolean(errors.businessName)}
                        className={cn("pl-10", errors.businessName && "border-danger focus-visible:ring-danger")}
                        autoFocus
                      />
                    </div>
                  </LabeledField>

                  {form.businessSegment === OTHER_VALUE && (
                    <TextField
                      label="Qual é o seu negócio?"
                      name="businessSegmentOther"
                      value={form.businessSegmentOther}
                      onChange={(v) => set("businessSegmentOther", v)}
                      placeholder="Ex: Pet shop"
                      error={errors.businessSegmentOther}
                    />
                  )}

                  {/* UF antes de cidade: a lista de municípios depende do estado. */}
                  <div className="grid gap-4 sm:grid-cols-[7rem_1fr]">
                    <SelectField
                      label="UF"
                      name="state"
                      searchable
                      options={STATE_OPTIONS}
                      value={form.state}
                      onChange={(uf) => void selectState(uf)}
                      placeholder="UF"
                      error={errors.state}
                    />
                    <CityField
                      value={form.city}
                      onChange={(v) => set("city", v)}
                      state={form.state}
                      cities={cities}
                      loading={citiesLoading}
                      error={errors.city}
                    />
                  </div>

                  {renderQuestions(flow.company)}
                </>
              )}

              {current.id === "routine" && <div className="space-y-6">{renderQuestions(flow.routine)}</div>}

              {last && current.id !== "segment" && needsPassword && (
                <div className="space-y-4">
                  <p className="text-sm text-neutral">Por segurança, a senha não fica salva. Crie-a de novo para terminar.</p>
                  {passwordFields}
                </div>
              )}

              {last && current.id !== "segment" && (
                <>
                  <fieldset>
                    <legend className="flex items-center gap-2 text-sm font-medium text-ink">
                      <Megaphone size={15} className="text-neutral" aria-hidden />
                      Como conheceu o fechai
                    </legend>
                    <div className="mt-2">
                      <RadioCards
                        name="referralSource"
                        options={REFERRAL_CARDS}
                        value={form.referralSource}
                        onChange={(v) => set("referralSource", v)}
                      />
                    </div>
                    {errors.referralSource && (
                      <p role="alert" className="mt-2 text-sm text-danger">
                        {errors.referralSource}
                      </p>
                    )}
                  </fieldset>

                  {form.referralSource === OTHER_VALUE && (
                    <OtherDetail
                      label="Como você chegou até aqui?"
                      name="referralSourceOther"
                      value={form.referralSourceOther}
                      onChange={(v) => set("referralSourceOther", v)}
                      placeholder="Ex: podcast, evento, YouTube"
                      error={errors.referralSourceOther}
                      reduced={reduced}
                    />
                  )}
                </>
              )}
            </div>
          </motion.div>
        </AnimatePresence>

        {block && current.id === "person" && <BlockNotice block={block} />}

        {turnstileSiteKey && (current.id === "person" || (last && current.id !== "segment")) && (
          <div className="mt-4">
            <Turnstile key={`${current.id}-${robotAttempt}`} siteKey={turnstileSiteKey} onToken={setRobotToken} />
          </div>
        )}

        {formError && (
          <p className="mt-4 rounded-control bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
            {formError}
          </p>
        )}

        <div className="mt-6 flex items-center gap-2">
          {index > 0 && (
            <Button type="button" variant="ghost" onClick={goBack} disabled={busy}>
              <ArrowLeft size={16} aria-hidden />
              Voltar
            </Button>
          )}

          <Button type="submit" variant="cta" className="flex-1" disabled={busy}>
            {checking ? (
              <TypingToCheck state="typing" size={18} doneColor="white" />
            ) : !last || current.id === "segment" ? (
              <>
                Continuar
                <ArrowRight size={16} aria-hidden />
              </>
            ) : phase === "idle" ? (
              <>
                Criar minha conta
                <Check size={16} strokeWidth={3} aria-hidden />
              </>
            ) : (
              <TypingToCheck state={phase === "done" ? "done" : "typing"} size={18} doneColor="white" />
            )}
          </Button>
        </div>

        {last && current.id !== "segment" && (
          <p className="mt-3 text-center text-sm text-neutral">
            7 dias grátis para testar mensagens por I.A. Sem cartão de crédito.
          </p>
        )}

        {/* No começo, onde a pessoa decide entrar, e junto do botão que cria a conta. */}
        {(current.id === "segment" || last) && <LegalNotice />}
      </form>

      <p className="mt-6 text-center text-sm text-neutral">
        Já tem conta?{" "}
        <Link href="/login" className="font-medium text-iris hover:underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}

/* ========================================================== sub-componentes */

/** Por que esta pessoa não deve abrir uma empresa nova, e por onde ela entra. */
function BlockNotice({ block }: { block: SignupBlock }) {
  const link = "font-medium text-iris underline underline-offset-2";
  return (
    <div role="alert" className="mt-4 rounded-control border border-iris/30 bg-iris/5 px-3 py-3 text-sm leading-relaxed text-ink">
      <p>{BLOCK_MESSAGES[block]}</p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <Link href="/login" className={link}>Entrar</Link>
        {block === "has_account" && <Link href="/esqueci-senha" className={link}>Recuperar a senha</Link>}
      </p>
    </div>
  );
}

/** Aceite dos documentos. Abrem em outra aba para o preenchimento não se perder. */
function LegalNotice() {
  const link = "font-medium text-iris underline underline-offset-2";
  return (
    <p className="mt-3 text-center text-xs leading-relaxed text-neutral">
      Ao criar sua conta, você concorda com os{" "}
      <a href="/termos" target="_blank" rel="noreferrer" className={link}>Termos de Uso</a> e a{" "}
      <a href="/privacidade" target="_blank" rel="noreferrer" className={link}>Política de Privacidade</a>.
    </p>
  );
}

function Stepper({ steps, index }: { steps: { id: string; label: string }[]; index: number }) {
  const progress = ((index + 1) / steps.length) * 100;

  return (
    <nav aria-label="Progresso do cadastro" className="mt-6">
      <div className="flex items-baseline justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-neutral">
          passo {index + 1} de {steps.length}
        </p>
        <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-neutral">
          {Math.round(progress)}%
        </p>
      </div>

      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-neutral/15">
        <motion.div
          className="h-full rounded-full bg-signal"
          initial={false}
          animate={{ width: `${progress}%` }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        />
      </div>

      <ol className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {steps.map((s, position) => {
          const done = position < index;
          const active = position === index;
          return (
            <li
              key={s.id}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5 text-sm transition-colors",
                active ? "font-medium text-ink" : done ? "text-neutral" : "text-neutral/60",
              )}
            >
              <span
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] transition-colors",
                  done && "bg-success text-white",
                  active && "bg-signal text-white",
                  !done && !active && "border border-neutral/30",
                )}
              >
                {done ? <Check size={11} strokeWidth={3} aria-hidden /> : position + 1}
              </span>
              {s.label}
              {done && <span className="sr-only"> — concluído</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Campo de texto simples do formulário — a casca repetida do formulário. */
function TextField({
  label,
  name,
  value,
  onChange,
  placeholder,
  autoComplete,
  optional,
  error,
  autoFocus,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  optional?: boolean;
  error?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <LabeledField label={label} htmlFor={id} error={error} optional={optional}>
      <Input
        id={id}
        name={name}
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={!optional}
        autoFocus={autoFocus}
        aria-invalid={Boolean(error)}
        className={cn(error && "border-danger focus-visible:ring-danger")}
      />
    </LabeledField>
  );
}

/** Explicação do estado do campo de cidade — vai na bolinha ao lado do rótulo. */
const CITY_ABOUT = "A lista de municípios vem do estado: escolha a UF e as cidades aparecem aqui.";

/**
 * Cidade: um `<select>` com os municípios da UF escolhida.
 *
 * Sem UF o campo fica **desabilitado**, não escondido nem com um aviso fixo
 * embaixo: desabilitado já diz "ainda não é a sua vez" sem ocupar uma linha de
 * texto que some depois de ser lida uma vez. O porquê vai para a bolinha ao
 * lado do rótulo (`about`), que abre no hover, no clique e pelo teclado — quem
 * usa toque também alcança.
 *
 * Cai para campo de texto quando há UF mas não há lista (IBGE fora do ar). Um
 * select vazio seria um beco sem saída; digitar é pior que escolher, mas é
 * melhor que não conseguir terminar o cadastro.
 */
function CityField({
  value,
  onChange,
  state,
  cities,
  loading,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  state: string;
  cities: Municipality[];
  loading: boolean;
  error?: string;
}) {
  const id = useId();

  // Sem UF ou carregando: o mesmo select, desabilitado. Manter o controle (em
  // vez de trocar por outro) evita o campo saltar de tipo no meio do caminho.
  if (!state || loading) {
    return (
      <SelectField
        label="Cidade"
        name="city"
        icon={MapPin}
        options={[]}
        value=""
        onChange={onChange}
        placeholder={loading ? "Carregando municípios…" : "Selecione a UF primeiro"}
        disabled
        about={CITY_ABOUT}
      />
    );
  }

  if (cities.length === 0) {
    return (
      <LabeledField label="Cidade" htmlFor={id} error={error}>
        <div className="relative">
          <MapPin
            size={16}
            className="pointer-events-none absolute inset-y-0 left-3 my-auto text-neutral"
            aria-hidden
          />
          <Input
            id={id}
            name="city"
            value={value}
            onChange={(e) => onChange(e.currentTarget.value)}
            placeholder="Ex: São Paulo"
            autoComplete="address-level2"
            required
            aria-invalid={Boolean(error)}
            className={cn("pl-10", error && "border-danger focus-visible:ring-danger")}
          />
        </div>
      </LabeledField>
    );
  }

  return (
    <SelectField
      label="Cidade"
      name="city"
      icon={MapPin}
      searchable
      options={cities}
      value={value}
      onChange={onChange}
      placeholder="Selecione a cidade"
      about={CITY_ABOUT}
      error={error}
    />
  );
}

/**
 * Campo de texto que aparece depois de escolher "Outro".
 *
 * Entra com animação de altura para a lista abaixo não saltar — e sem ela
 * quando `prefers-reduced-motion` está ligado.
 */
function OtherDetail({
  label,
  name,
  value,
  onChange,
  placeholder,
  error,
  reduced,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  reduced: boolean | null;
}) {
  const id = useId();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      // `overflow-hidden` é o que faz a altura animar sem a lista de baixo
      // saltar — mas ele também corta o anel de foco, que é desenhado PARA
      // FORA da borda. O padding devolve o espaço do anel e a margem negativa
      // tira esse espaço do fluxo, então o campo continua alinhado com os
      // outros. Sem o par, ou o foco aparece cortado ou o campo entra torto.
      //
      // O `pb-1` existe porque o input é o último filho: sem ele, a borda de
      // baixo do anel encosta no corte do `overflow`. Ele NÃO é compensado por
      // `-mb`, ao contrário do eixo horizontal — a margem negativa comia 4px
      // do `space-y-4` do passo e colava este campo no bloco seguinte, que é o
      // que se via na tela. 4px a mais de altura aqui não desalinham nada.
      className="-mx-1 overflow-hidden px-1 pb-1"
    >
      <LabeledField label={label} htmlFor={id} error={error}>
        <Input
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
          placeholder={placeholder}
          maxLength={OTHER_DETAIL_MAX}
          required
          autoFocus
          aria-invalid={Boolean(error)}
          className={cn(error && "border-danger focus-visible:ring-danger")}
        />
      </LabeledField>
    </motion.div>
  );
}

/** Confirmação visual de que as duas senhas batem — some enquanto está vazio. */
function PasswordMatch({ password, confirm }: { password: string; confirm: string }) {
  if (!password || !confirm) return null;
  const ok = password === confirm;
  return (
    <p
      aria-live="polite"
      className={cn("flex items-center gap-1.5 text-sm", ok ? "text-success" : "text-neutral")}
    >
      {ok ? (
        <>
          <Check size={14} strokeWidth={3} aria-hidden />
          As senhas conferem.
        </>
      ) : (
        "As senhas ainda não são iguais."
      )}
    </p>
  );
}
