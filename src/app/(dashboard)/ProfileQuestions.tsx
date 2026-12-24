"use client";

import { useActionState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useActionToast } from "@/components/ui/toast";
import { ages, experience, jobs } from "@/modules/signup/progressive-profile";
import type { ProfilePrompt } from "@/modules/signup/profile-prompt";
import { saveProfileAnswer } from "./profile-actions";

const control = "mt-1.5 block w-full rounded-control border border-line-strong bg-overlay px-3 py-2.5 text-sm text-fg focus-visible:ring-2 focus-visible:ring-iris panel:focus-visible:outline-none";

export function ProfileQuestions({ prompt }: { prompt: ProfilePrompt }) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const later = useRef<HTMLButtonElement>(null);
  const [result, action, pending] = useActionState(saveProfileAnswer, null);
  useActionToast(result, pending, { entity: "perfil" });
  useEffect(() => {
    if (result?.ok) dialog.current?.close();
    else dialog.current?.showModal();
  }, [result]);
  if (result?.ok) return null;
  const controls = <>
    {result?.error && <p role="alert" className="text-sm text-red-300">{result.error}</p>}
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button type="submit" disabled={pending}>Salvar</Button>
      <Button ref={later} type="submit" variant="ghost" name="intent" value="later" formNoValidate disabled={pending}>
        Responder depois
      </Button>
    </div>
  </>;

  if (prompt.kind === "clinic") {
    if (pathname !== "/inicio" && pathname !== "/configuracoes") return null;
    const q = prompt.question;
    return (
      <details className="mb-4 shrink-0 rounded-surface border border-line-strong bg-raised p-4 text-fg panel:border-line panel:bg-surface">
        <summary className="cursor-pointer text-sm font-semibold">Sobre a clínica · {q.label}</summary>
        <form action={action} className="mt-3 space-y-3">
          <input type="hidden" name="key" value={q.key} />
          <fieldset>
            <legend className="mb-3 text-sm opacity-75">{q.multiple ? "Marque todas as opções que se aplicam." : "Escolha uma opção."}</legend>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {q.options.map(o => (
                <label key={o.value} className="flex cursor-pointer items-center gap-3 rounded-control border border-current/15 p-3 text-sm has-checked:border-iris">
                  <input type={q.multiple ? "checkbox" : "radio"} required={!q.multiple} className="panel:accent-iris-solid" name="answer" value={o.value} />
                  {o.label}
                </label>
              ))}
            </div>
          </fieldset>
          {controls}
        </form>
      </details>
    );
  }

  return (
    <dialog ref={dialog} aria-labelledby="work-title"
      onCancel={event => { event.preventDefault(); later.current?.click(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-surface border border-line bg-overlay p-6 text-fg backdrop:bg-ink/70 panel:border-line-strong">
      <h2 id="work-title" className="font-display text-xl font-semibold">Como você atua na equipe?</h2>
      <p className="mt-2 text-sm text-muted">A equipe da Mavellium usa essas respostas para conhecer quem usa o Fechai. Sua função não altera suas permissões.</p>
      <form action={action} className="mt-5 space-y-4 text-sm">
        <input type="hidden" name="key" value="personal" />
        {prompt.knownJob ? (
          // Já respondida no cadastro: só mostra, sem perguntar de novo.
          <p>Sua função: <strong>{jobs[prompt.knownJob]}</strong>, como você informou no cadastro.</p>
        ) : (
          <label className="block">Sua função
            <select className={control} name="job" required defaultValue="">
              <option value="">Selecione a função</option>
              {Object.entries(jobs).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        )}
        <label className="block">Há quanto tempo está nessa função?
          <select className={control} name="tenure" required defaultValue="">
            <option value="">Selecione o tempo</option>
            {experience.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="block">Faixa etária (opcional)
          <select className={control} name="age" defaultValue="">
            <option value="">Prefiro não informar</option>
            {ages.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
        {controls}
      </form>
    </dialog>
  );
}
