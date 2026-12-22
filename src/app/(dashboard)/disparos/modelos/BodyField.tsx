import type { RefObject } from "react";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TEMPLATE_LIMITS } from "@/modules/whatsapp/template-draft";
import { KIND, KINDS, type Kind, type Slot } from "./template-editor-rules";

/** Texto da mensagem e os atalhos que inserem variáveis. */
export function BodyField({ id, fieldRef, body, onChange, count, problem, outOfOrder, onInsert, onFixNumbering, pending }: {
  id: string;
  fieldRef: RefObject<HTMLTextAreaElement | null>;
  body: string;
  onChange: (body: string) => void;
  /** Variáveis no texto. */
  count: number;
  problem?: string;
  outOfOrder: boolean;
  onInsert: (kind: Kind) => void;
  onFixNumbering: () => void;
  pending: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-sm text-white/80">
        Texto
      </label>
      <Textarea
        id={id}
        ref={fieldRef}
        value={body}
        rows={5}
        maxLength={TEMPLATE_LIMITS.body}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Ex.: Oi, sua avaliação está confirmada para amanhã. Responda esta mensagem se precisar remarcar."
        aria-invalid={problem ? true : undefined}
        aria-describedby={`${id}-help`}
        className="mt-2"
        disabled={pending}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2" id={`${id}-help`}>
          <span className="text-xs text-white/55">Inserir no texto:</span>
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              onClick={() => onInsert(k.kind)}
              disabled={pending || count >= TEMPLATE_LIMITS.variables}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-white/15 px-3 text-xs text-white/80 transition-colors hover:border-iris hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris disabled:opacity-50"
            >
              <k.icon size={12} aria-hidden />
              {k.label}
            </button>
          ))}
        </div>
        <span className="font-mono text-xs text-white/45">
          {body.length}/{TEMPLATE_LIMITS.body}
        </span>
      </div>
      {outOfOrder ? (
        <Alert tone="warn" className="mt-3">
          As variáveis precisam seguir a ordem {"{{1}}, {{2}}…"}.{" "}
          <button type="button" className="underline underline-offset-2" onClick={onFixNumbering}>
            Corrigir numeração
          </button>
        </Alert>
      ) : (
        problem && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {problem}
          </p>
        )
      )}
    </div>
  );
}

/** Um exemplo por variável, só para a análise da Meta. */
export function ExampleFields({ id, slots, onChange, showErrors, pending }: {
  id: string;
  slots: Slot[];
  onChange: (index: number, example: string) => void;
  /** A Meta (ou o servidor) recusou por falta de exemplo. */
  showErrors: boolean;
  pending: boolean;
}) {
  return (
    <fieldset className="space-y-3 rounded-control border border-white/10 p-4">
      <legend className="px-1 text-sm font-medium text-white/85">Exemplos para a Meta</legend>
      <p className="text-xs text-white/55">
        A Meta só usa os exemplos para analisar. No envio, cada espaço recebe o dado real.
      </p>
      {slots.map((slot, i) => {
        const kind = KIND[slot.kind];
        return (
          <div key={i} className="grid items-center gap-2 sm:grid-cols-[10rem_1fr]">
            <label
              htmlFor={`${id}-ex-${i}`}
              className="flex items-center gap-2 text-sm text-white/75"
            >
              <span className="font-mono text-xs text-white/45">{`{{${i + 1}}}`}</span>
              {kind.label}
            </label>
            <Input
              id={`${id}-ex-${i}`}
              value={slot.example}
              maxLength={TEMPLATE_LIMITS.example}
              placeholder={kind.example || "Ex.: 20% de desconto"}
              aria-invalid={!slot.example.trim() && showErrors ? true : undefined}
              onChange={(e) => onChange(i, e.target.value)}
              disabled={pending}
            />
          </div>
        );
      })}
    </fieldset>
  );
}
