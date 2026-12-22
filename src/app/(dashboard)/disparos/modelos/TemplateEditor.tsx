"use client";
import { useActionState, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useActionToast } from "@/components/ui/toast/use-save-feedback";
import { cn } from "@/lib/utils";
import { looksPromotional, suggestTemplateName, TEMPLATE_LIMITS, templateName, validateTemplateDraft, variablesOutOfOrder, type TemplateCategory } from "@/modules/whatsapp/template-draft";
import type { TemplateButton } from "@/modules/whatsapp/template-buttons";
import type { MediaFormat } from "@/modules/whatsapp/template-media";
import { createMessageTemplate, type CreateTemplateState } from "./actions";
import { BodyField, ExampleFields } from "./BodyField";
import { ButtonsSection } from "./ButtonsSection";
import { HeaderField, useTemplateHeader } from "./HeaderField";
import { missingForTemplate } from "./template-editor-rules";
import { WhatsAppBubble } from "./WhatsAppBubble";
import { FooterOptions } from "./FooterOptions";
import { useTemplateBody } from "./use-template-body";

const CATEGORIES: { value: TemplateCategory; title: string; text: string }[] = [
  {
    value: "UTILITY",
    title: "Aviso ou lembrete",
    text: "Sobre algo que o contato já combinou: confirmação, lembrete, retorno. Custa menos.",
  },
  {
    value: "MARKETING",
    title: "Promoção ou campanha",
    text: "Ofertas, convites e novidades. Custa mais e o contato pode silenciar esse tipo.",
  },
];

export type TemplateEditorInitial = {
  name: string;
  category: TemplateCategory;
  header: string;
  /** Topo com mídia: o exemplo precisa ser enviado de novo (a Meta não devolve). */
  headerMedia?: MediaFormat | null;
  /** Botões do modelo de origem (duplicar/corrigir). */
  buttons?: TemplateButton[];
  body: string;
  footer: string;
};

export function TemplateEditor({ initial }: { initial: TemplateEditorInitial | null }) {
  const router = useRouter();
  const [category, setCategory] = useState<TemplateCategory>(initial?.category ?? "UTILITY");
  const text = useTemplateBody(initial?.body ?? "");
  const { body, count, examples } = text;
  const [footer, setFooter] = useState(initial?.footer ?? "");
  const [showFooter, setShowFooter] = useState(Boolean(initial?.footer));
  const [buttons, setButtons] = useState<TemplateButton[]>(initial?.buttons ?? []);
  const [name, setName] = useState(initial?.name ?? "");
  const [nameTouched, setNameTouched] = useState(Boolean(initial?.name));
  const top = useTemplateHeader(initial);
  const { headerMedia, headerText, headerHandle } = top;
  const ids = { body: useId(), header: useId(), footer: useId(), name: useId() };

  const [state, formAction, pending] = useActionState<CreateTemplateState, FormData>(
    async (previous, form) => {
      const result = await createMessageTemplate(previous, form);
      if (result?.ok) router.push("/disparos/modelos");
      return result;
    },
    null,
  );
  useActionToast(state, pending, { entity: "modelo", action: "create" });

  const finalName = nameTouched ? name : suggestTemplateName(body);
  const savedName = templateName(finalName);

  const footerText = showFooter ? footer : "";
  const live = validateTemplateDraft({
    name: finalName,
    category,
    header: headerText,
    headerMedia,
    headerHandle,
    body,
    footer: footerText,
    buttons,
    examples,
  });
  const liveErrors = live.ok ? {} : live.errors;
  const serverErrors = state?.ok === false ? (state.errors ?? {}) : {};
  const outOfOrder = variablesOutOfOrder(body);
  const promotional =
    category === "UTILITY" && looksPromotional(`${headerMedia ? "" : top.header} ${body}`);

  const missing = missingForTemplate({ body, savedName, errors: liveErrors });

  const bodyProblem = body.trim() && liveErrors.body ? liveErrors.body : serverErrors.body;

  return (
    <form action={formAction} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <input type="hidden" name="category" value={category} />
      <input type="hidden" name="name" value={finalName} />
      <input type="hidden" name="body" value={body} />
      <input type="hidden" name="header" value={headerText} />
      <input type="hidden" name="headerMedia" value={headerMedia ?? ""} />
      <input type="hidden" name="buttons" value={JSON.stringify(buttons)} />
      <input type="hidden" name="headerHandle" value={headerHandle} />
      <input type="hidden" name="footer" value={footerText} />
      {examples.map((e, i) => (
        <input key={i} type="hidden" name="examples" value={e} />
      ))}

      <Card className="space-y-6">
        <CategorySection value={category} onChange={setCategory} promotional={promotional} pending={pending} />

        <section aria-labelledby="msg-title" className="space-y-4">
          <h2 id="msg-title" className="font-display text-lg font-semibold text-white">
            Mensagem
          </h2>

          {top.showHeader && (
            <HeaderField id={ids.header} header={top} pending={pending} liveError={liveErrors.header} serverErrors={serverErrors} />
          )}

          <BodyField
            id={ids.body}
            fieldRef={text.bodyRef}
            body={body}
            onChange={text.setBody}
            count={count}
            problem={bodyProblem}
            outOfOrder={outOfOrder}
            onInsert={text.insert}
            onFixNumbering={text.fixNumbering}
            pending={pending}
          />

          {count > 0 && (
            <ExampleFields
              id={ids.body}
              slots={text.currentSlots}
              onChange={text.setSlotExample}
              showErrors={Boolean(serverErrors.examples)}
              pending={pending}
            />
          )}

          <FooterOptions
            id={ids.footer}
            footer={footer}
            onFooter={setFooter}
            showFooter={showFooter}
            onShowFooter={setShowFooter}
            header={top}
            marketing={category === "MARKETING"}
            error={liveErrors.footer ?? serverErrors.footer}
            pending={pending}
          />
        </section>

        <ButtonsSection
          buttons={buttons}
          onChange={setButtons}
          pending={pending}
          liveError={liveErrors.buttons}
          serverError={serverErrors.buttons}
        />

        <NameSection
          id={ids.name}
          value={finalName}
          savedName={savedName}
          onChange={(value) => {
            setNameTouched(true);
            setName(value);
          }}
          error={serverErrors.name}
          pending={pending}
        />

        <footer className="sticky bottom-0 -mx-6 -mb-6 flex flex-col gap-3 rounded-b-surface border-t border-white/10 bg-ink/95 px-6 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-white/65" aria-live="polite">
            {missing.length
              ? `Para enviar: ${missing.join(", ")}.`
              : "Pronto. A Meta costuma responder em minutos ou algumas horas."}
          </p>
          <Button type="submit" variant="cta" loading={pending} disabled={missing.length > 0} loadingLabel="Enviando para a Meta">
            <Send size={16} aria-hidden />
            Enviar para a Meta aprovar
          </Button>
        </footer>
      </Card>

      <aside className="h-fit space-y-3 lg:sticky lg:top-24" aria-label="Prévia da mensagem">
        <p className="text-xs text-white/55">Como o contato vai receber</p>
        <WhatsAppBubble
          media={headerMedia}
          header={headerText}
          body={body}
          footer={footerText}
          buttons={buttons.filter((b) => b.text.trim())}
          values={examples}
          labels={text.labels}
        />
        {count > 0 && (
          <p className="text-xs text-white/50">
            Os destaques são as partes que mudam para cada contato.
          </p>
        )}
      </aside>
    </form>
  );
}

function CategorySection({ value, onChange, promotional, pending }: {
  value: TemplateCategory;
  onChange: (category: TemplateCategory) => void;
  /** O texto parece promoção, mas está como aviso. */
  promotional: boolean;
  pending: boolean;
}) {
  return (
    <section aria-labelledby="cat-title" className="space-y-3">
      <h2 id="cat-title" className="font-display text-lg font-semibold text-white">
        Para que serve esta mensagem?
      </h2>
      <div role="radiogroup" aria-labelledby="cat-title" className="grid gap-3 sm:grid-cols-2">
        {CATEGORIES.map((c) => {
          const on = c.value === value;
          return (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={pending}
              onClick={() => onChange(c.value)}
              className={cn(
                "rounded-control border p-4 text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris",
                on ? "border-iris bg-iris/10" : "border-white/10 bg-white/5 hover:border-white/25",
              )}
            >
              <span className="block font-medium text-white">{c.title}</span>
              <span className="mt-1 block text-sm text-white/60">{c.text}</span>
            </button>
          );
        })}
      </div>
      {promotional && (
        <Alert tone="warn">
          O texto parece promoção (desconto, oferta, cupom…). Como aviso, a Meta costuma
          recusar ou cobrar como campanha.{" "}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => onChange("MARKETING")}
          >
            Trocar para promoção
          </button>
        </Alert>
      )}
    </section>
  );
}

function NameSection({ id, value, savedName, onChange, error, pending }: {
  id: string;
  value: string;
  /** Como a Meta grava o nome digitado. */
  savedName: string;
  onChange: (value: string) => void;
  error?: string;
  pending: boolean;
}) {
  return (
    <section aria-labelledby="name-title" className="space-y-2">
      <h2 id="name-title" className="font-display text-lg font-semibold text-white">
        Nome do modelo
      </h2>
      <label htmlFor={id} className="block text-sm text-white/60">
        Só você vê. Sugerimos pelo texto; troque se quiser.
      </label>
      <Input
        id={id}
        value={value}
        maxLength={TEMPLATE_LIMITS.name}
        onChange={(e) => onChange(e.target.value)}
        placeholder="lembrete_consulta"
        autoComplete="off"
        className="max-w-md font-mono"
        disabled={pending}
        aria-invalid={error ? true : undefined}
      />
      {savedName && savedName !== value.trim() && (
        <p className="font-mono text-xs text-white/55">Será salvo como {savedName}</p>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </section>
  );
}
