"use client";

import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import { setAiCooldownMinutes } from "@/app/(admin)/ai-actions";

/**
 * Quanto tempo uma chave fica de molho depois de estourar a cota.
 *
 * A janela certa depende do provedor, e por isso é configurável em vez de fixa:
 * o free tier do Gemini renova por minuto, enquanto uma cota diária só volta no
 * dia seguinte — deixar uma chave de molho 5 minutos nesse caso faria o agente
 * bater na mesma parede o dia inteiro.
 *
 * Zero desliga: toda mensagem tenta a sequência inteira desde o começo.
 */
const OPTIONS = [
  { value: "0", label: "Não esperar", badge: "tenta sempre" },
  { value: "5", label: "5 minutos", badge: "plano grátis" },
  { value: "15", label: "15 minutos" },
  { value: "60", label: "1 hora" },
  { value: "360", label: "6 horas" },
  { value: "1440", label: "1 dia", badge: "cota diária" },
  { value: "10080", label: "1 semana" },
];

export function CooldownSetting({ minutes }: { minutes: number }) {
  const [value, setValue] = useState(String(minutes));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty = value !== String(minutes);
  // Valor gravado fora da lista (via API, ou uma opção removida depois):
  // vira uma entrada própria em vez de o menu mostrar outra coisa.
  const options = OPTIONS.some((o) => o.value === String(minutes))
    ? OPTIONS
    : [...OPTIONS, { value: String(minutes), label: `${minutes} minutos` }];

  function save() {
    setError(null);
    start(async () => {
      const r = await setAiCooldownMinutes(Number(value));
      if (r.ok) setSaved(true);
      else setError(r.error ?? "Não foi possível salvar.");
    });
  }

  return (
    <section aria-labelledby="espera-titulo" className="rounded-surface border border-white/10 bg-white/5 p-4 @2xl:p-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="min-w-[min(100%,18rem)] max-w-prose flex-1">
          <h3 id="espera-titulo" className="font-display text-base font-semibold text-white">Espera quando a cota acaba</h3>
          <p className="mt-1 text-sm leading-relaxed text-white/70">
            A chave sem cota fica parada por este tempo e a reserva responde no lugar. Planos grátis costumam
            renovar em minutos; cotas diárias, só no dia seguinte.
          </p>
        </div>
        <SelectMenu
          label="Tempo de espera"
          value={value}
          onChange={(v) => {
            setSaved(false);
            setValue(v);
          }}
          className="w-full @2xl:w-56"
          options={options}
        />
      </div>
      {dirty && (
          <div className="mt-4 flex justify-end gap-2 border-t border-white/10 pt-4">
            <Button size="sm" onClick={save} loading={pending} loadingLabel="Salvando">
              Salvar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => setValue(String(minutes))}
              className="order-first"
            >
              Descartar
            </Button>
          </div>
      )}
      <p role="status" className="mt-3 text-sm text-white/70 empty:hidden">{saved && !dirty ? "Tempo de espera salvo." : ""}</p>

      {error && (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      )}
    </section>
  );
}
