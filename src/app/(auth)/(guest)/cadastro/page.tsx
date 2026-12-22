"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import posthog from "posthog-js";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TypingToCheck } from "@/components/ui/TypingToCheck";
import { EMPTY_FORM, validateStep, type FormErrors, type FormState, type Role, type StepNumber } from "./signup-form";
import { Stepper, STEPS } from "./signup-parts";
import { AccessStep, BusinessStep, CompanyStep } from "./signup-steps";
import { useSignupAddress } from "./use-signup-address";

type Phase = "idle" | "loading" | "done";

export default function CadastroPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Quem chega pela landing de afiliados (/cadastro?tipo=afiliado) já encontra
  // as duas opções marcadas: veio pelo programa, mas a conta de cliente nasce
  // junto de qualquer jeito — é ela que dá acesso ao painel.
  const preferAffiliate = searchParams.get("tipo") === "afiliado";
  const reduced = useReducedMotion();

  const [step, setStep] = useState<StepNumber>(1);
  const [form, setForm] = useState<FormState>(() =>
    preferAffiliate ? { ...EMPTY_FORM, roles: ["cliente", "afiliado"] } : EMPTY_FORM,
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [phase, setPhase] = useState<Phase>("idle");
  const [formError, setFormError] = useState<string | null>(null);
  // Direção da transição: avançar entra pela direita, voltar pela esquerda.
  const [direction, setDirection] = useState<1 | -1>(1);

  const address = useSignupAddress(setForm, setErrors);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    // O aviso some assim que a pessoa mexe no campo — não fica preso na tela.
    setErrors((e) => (key in e ? { ...e, [key]: undefined } : e));
  }

  function setError(key: keyof FormState, error: string | null) {
    setErrors((e) => ({ ...e, [key]: error ?? undefined }));
  }

  /** Marca/desmarca um papel. Lista, não radio: os dois podem coexistir. */
  function toggleRole(role: Role) {
    setForm((f) => ({
      ...f,
      roles: f.roles.includes(role) ? f.roles.filter((r) => r !== role) : [...f.roles, role],
    }));
    setErrors((e) => ("roles" in e ? { ...e, roles: undefined } : e));
  }

  function goNext() {
    const found = validateStep(form, step);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    setErrors({});
    setDirection(1);
    setStep((s) => Math.min(s + 1, 3) as StepNumber);
  }

  function goBack() {
    setErrors({});
    setDirection(-1);
    setStep((s) => Math.max(s - 1, 1) as StepNumber);
  }

  async function submit() {
    // Revalida os três passos: o botão final não pode confiar só na navegação.
    for (const s of [1, 2, 3] as StepNumber[]) {
      const found = validateStep(form, s);
      if (Object.keys(found).length > 0) {
        setErrors(found);
        setDirection(-1);
        setStep(s);
        return;
      }
    }

    setFormError(null);
    setPhase("loading");
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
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
      setPhase("done"); // digitando → check antes de navegar
      // Quem entrou só pelo programa de afiliados vai direto ao painel de
      // afiliado: mandar essa pessoa escolher plano seria pedir uma decisão
      // que ela não veio tomar.
      const destino = form.roles.includes("cliente") ? "/planos" : "/afiliado";
      setTimeout(() => {
        router.push(destino);
        router.refresh();
      }, 450);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Erro inesperado. Tente de novo.");
      setPhase("idle");
    }
  }

  const current = STEPS[step - 1];
  const busy = phase !== "idle";
  const fields = { form, errors, set, setError };

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-ink">Crie sua conta</h1>
      <p className="mt-1 text-sm text-neutral">
        Três passos rápidos. Sem cartão de crédito.
      </p>

      <Stepper step={step} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (step < 3) goNext();
          else void submit();
        }}
        noValidate
        className="mt-6"
      >
        {/* `mode="popLayout"` evita os dois passos ocuparem altura ao mesmo
            tempo durante a troca — sem isso o formulário "pula". */}
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <motion.div
            key={step}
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
              {step === 1 && <AccessStep {...fields} />}
              {step === 2 && <CompanyStep {...fields} />}
              {step === 3 && <BusinessStep {...fields} address={address} toggleRole={toggleRole} reduced={reduced} />}
            </div>
          </motion.div>
        </AnimatePresence>

        {formError && (
          <p className="mt-4 rounded-control bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
            {formError}
          </p>
        )}

        <div className="mt-6 flex items-center gap-2">
          {step > 1 && (
            <Button type="button" variant="ghost" onClick={goBack} disabled={busy}>
              <ArrowLeft size={16} aria-hidden />
              Voltar
            </Button>
          )}

          <Button type="submit" variant="cta" className="flex-1" disabled={busy}>
            {step < 3 ? (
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

        {/*
          O teste grátis é de MENSAGENS DA IA: só faz sentido para quem vai usar
          o agente. Prometê-lo a quem entrou só para indicar seria oferecer algo
          que essa conta nem consegue gastar — e ainda daria a impressão de que
          o programa de afiliados tem prazo de validade.
        */}
        {step === 3 && (
          <p className="mt-3 text-center text-sm text-neutral">
            {form.roles.includes("cliente")
              ? "7 dias grátis para testar mensagens por I.A. Sem cartão de crédito."
              : "Entrar no programa de afiliados é grátis, sem meta mínima."}
          </p>
        )}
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
