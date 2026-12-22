import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { isBlockButton } from "@/modules/inbound/block-button";
import {
  BUTTON_LIMITS,
  QUICK_REPLY_PRESETS,
  type ButtonKind,
  type TemplateButton,
} from "@/modules/whatsapp/template-buttons";

type ButtonsProps = {
  buttons: TemplateButton[];
  onChange: (buttons: TemplateButton[]) => void;
  pending: boolean;
};

function ButtonList({ buttons, onChange, pending }: ButtonsProps) {
  function patchButton(i: number, patch: { text?: string; url?: string }) {
    onChange(buttons.map((b, j) => (i === j ? ({ ...b, ...patch } as TemplateButton) : b)));
  }
  return (
    <ul className="space-y-3">
      {buttons.map((b, i) => (
        <li key={i} className="grid items-start gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Input
            aria-label={`Texto do botão ${i + 1}`}
            value={b.text}
            maxLength={BUTTON_LIMITS.text}
            placeholder={b.type === "URL" ? "Ex.: Ver ingressos" : "Ex.: Eu quero"}
            disabled={pending}
            onChange={(e) => patchButton(i, { text: e.target.value })}
            className={b.type === "URL" ? "" : "sm:col-span-2"}
          />
          {b.type === "URL" && (
            <Input
              aria-label={`Link do botão ${i + 1}`}
              value={b.url}
              type="url"
              inputMode="url"
              placeholder="https://seusite.com.br/pagina"
              disabled={pending}
              onChange={(e) => patchButton(i, { url: e.target.value })}
            />
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            aria-label={`Remover botão ${i + 1}`}
            onClick={() => onChange(buttons.filter((_, j) => j !== i))}
          >
            <X size={14} aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Botões do modelo: respostas rápidas ou links, nunca os dois. */
export function ButtonsSection({ buttons, onChange, pending, liveError, serverError }: ButtonsProps & {
  liveError?: string;
  serverError?: string;
}) {
  const [buttonKind, setButtonKind] = useState<ButtonKind>(buttons[0]?.type ?? "QUICK_REPLY");

  function addButton(text = "") {
    if (buttons.length >= BUTTON_LIMITS.count) return;
    onChange([
      ...buttons,
      buttonKind === "URL" ? { type: "URL", text, url: "" } : { type: "QUICK_REPLY", text },
    ]);
  }

  /** Resposta rápida e link não se misturam: trocar o tipo converte a lista. */
  function changeButtonKind(kind: ButtonKind) {
    setButtonKind(kind);
    onChange(
      buttons.map((b) =>
        kind === "URL"
          ? { type: "URL" as const, text: b.text, url: b.type === "URL" ? b.url : "" }
          : { type: "QUICK_REPLY" as const, text: b.text },
      ),
    );
  }

  return (
    <section aria-labelledby="btn-title" className="space-y-3">
      <div>
        <h2 id="btn-title" className="font-display text-lg font-semibold text-white">
          Botões <span className="text-sm font-normal text-white/45">(opcional)</span>
        </h2>
        <p className="mt-1 text-sm text-white/60">
          O contato toca e a resposta chega na conversa. Até {BUTTON_LIMITS.count} botões; resposta
          rápida e link não se misturam.
        </p>
      </div>
      <SegmentedControl
        label="Tipo do botão"
        value={buttonKind}
        options={[
          { value: "QUICK_REPLY", label: "Resposta rápida" },
          { value: "URL", label: "Link" },
        ]}
        disabled={pending}
        onSelect={changeButtonKind}
      />
      {buttons.length > 0 && <ButtonList buttons={buttons} onChange={onChange} pending={pending} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending || buttons.length >= BUTTON_LIMITS.count}
          onClick={() => addButton()}
        >
          <Plus size={14} aria-hidden />
          Adicionar botão
        </Button>
        {buttonKind === "QUICK_REPLY" && (
          <>
            <span className="text-xs text-white/55">Atalhos:</span>
            {QUICK_REPLY_PRESETS.filter(
              (p) => !buttons.some((b) => b.text.toLowerCase() === p.toLowerCase()),
            ).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => addButton(preset)}
                disabled={pending || buttons.length >= BUTTON_LIMITS.count}
                className="inline-flex h-8 items-center rounded-full border border-white/15 px-3 text-xs text-white/80 transition-colors hover:border-iris hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris disabled:opacity-50"
              >
                {preset}
              </button>
            ))}
          </>
        )}
      </div>
      {liveError && buttons.length > 0 && !buttons.some((b) => !b.text.trim()) && (
        <p role="alert" className="text-sm text-danger">
          {liveError}
        </p>
      )}
      {serverError && <p className="text-sm text-danger">{serverError}</p>}
      {buttonKind === "QUICK_REPLY" && buttons.some((b) => isBlockButton(b.text)) && (
        <p className="text-xs text-white/55">
          Quem tocar em um botão como “Bloquear” ou “Parar mensagens” deixa de receber seus
          disparos, e o fechai avisa que o pedido foi registrado.
        </p>
      )}
    </section>
  );
}
