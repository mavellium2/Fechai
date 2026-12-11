"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WEEKDAYS, type BusinessHours, type FieldDef, type ProfileView, type Service } from "@/modules/agent-profile/fields";

const toReais = (cents?: number) => (cents == null ? "" : (cents / 100).toFixed(2).replace(".", ","));
/** "1.500,00", "150" ou "R$ 150,5" em centavos; vazio ou texto solto = nada. */
function toCents(text: string): number | undefined {
  const clean = text.replace(/[R$\s.]/g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : undefined;
}

type ServiceRow = { name: string; price: string };
type DayRow = { on: boolean; open: string; close: string };

const check = "flex items-center gap-2 text-sm text-ink";

/** Editor de um campo da ficha, usado no painel e, em caso de erro da IA, no chat. */
export function FieldEditor({
  field,
  value,
  onSaved,
  onCancel,
}: {
  field: FieldDef;
  value: unknown;
  onSaved: (profile: ProfileView) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const known = new Set(field.options?.map((o) => o.value));
  const list = Array.isArray(value) && field.kind !== "services" ? (value as string[]) : [];

  const [text, setText] = useState(() =>
    field.kind === "money" ? toReais(value as number | undefined)
    : field.kind === "list" ? list.join("\n")
    : field.kind === "multi" ? list.filter((item) => !known.has(item)).join(", ")
    : typeof value === "string" ? value : "",
  );
  const [chosen, setChosen] = useState(() => list.filter((item) => known.has(item)));
  const [services, setServices] = useState<ServiceRow[]>(() => {
    const rows = field.kind === "services" ? ((value ?? []) as Service[]).map((s) => ({ name: s.name, price: toReais(s.priceCents) })) : [];
    return rows.length ? rows : [{ name: "", price: "" }];
  });
  const [days, setDays] = useState<Record<string, DayRow>>(() => {
    const hours = (field.kind === "hours" ? value : {}) as BusinessHours | undefined;
    return Object.fromEntries(
      WEEKDAYS.map(({ value: day }) => [day, { on: Boolean(hours?.[day]), open: hours?.[day]?.open ?? "08:00", close: hours?.[day]?.close ?? "18:00" }]),
    );
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function payload(): unknown {
    switch (field.kind) {
      case "money": return toCents(text) ?? text;
      case "list": return text.split("\n").map((item) => item.trim()).filter(Boolean);
      case "multi": return [...chosen, ...text.split(",").map((item) => item.trim()).filter(Boolean)];
      case "services":
        return services.filter((s) => s.name.trim()).map((s) => ({ name: s.name, priceCents: s.price.trim() ? (toCents(s.price) ?? -1) : undefined }));
      case "hours":
        return Object.fromEntries(Object.entries(days).filter(([, d]) => d.on).map(([day, d]) => [day, { open: d.open, close: d.close }]));
      default: return text;
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    const next = payload();
    // Campo esvaziado apaga o valor.
    const empty = next === "" || (Array.isArray(next) ? !next.length : typeof next === "object" && next !== null && !Object.keys(next).length);
    try {
      const res = await fetch("/api/agent-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field: field.key, value: empty ? null : next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Não foi possível salvar. Tente de novo.");
      onSaved(data.profile);
    } catch {
      setError("Sem conexão. Tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3" aria-label={`Editar ${field.label}`}>
      <p id={`${id}-q`} className="text-sm text-neutral">{field.question}</p>

      {field.kind === "text" && <Input aria-label={field.label} value={text} onChange={(e) => setText(e.target.value)} autoFocus />}
      {field.kind === "money" && <Input aria-label={`${field.label} em reais`} inputMode="decimal" placeholder="150,00" value={text} onChange={(e) => setText(e.target.value)} autoFocus />}
      {field.kind === "list" && <Textarea aria-label={`${field.label}, um por linha`} placeholder="Um por linha" rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus />}

      {field.kind === "choice" && (
        <fieldset aria-describedby={`${id}-q`} className="space-y-2">
          <legend className="sr-only">{field.label}</legend>
          {field.options!.map((o) => (
            <label key={o.value} className={check}>
              <input type="radio" name={id} checked={text === o.value} onChange={() => setText(o.value)} className="accent-iris" />
              {o.label}
            </label>
          ))}
          <label className="block text-sm text-neutral">
            Outra resposta
            <Input value={known.has(text) ? "" : text} onChange={(e) => setText(e.target.value)} className="mt-1" />
          </label>
        </fieldset>
      )}

      {field.kind === "multi" && (
        <fieldset className="space-y-2">
          <legend className="sr-only">{field.label}</legend>
          {field.options!.map((o) => (
            <label key={o.value} className={check}>
              <input
                type="checkbox"
                checked={chosen.includes(o.value)}
                onChange={(e) => setChosen(e.target.checked ? [...chosen, o.value] : chosen.filter((v) => v !== o.value))}
                className="accent-iris"
              />
              {o.label}
            </label>
          ))}
          <label className="block text-sm text-neutral">
            Outros, separados por vírgula
            <Input value={text} onChange={(e) => setText(e.target.value)} className="mt-1" />
          </label>
        </fieldset>
      )}

      {field.kind === "services" && (
        <div className="space-y-2">
          {services.map((row, index) => {
            const update = (patch: Partial<ServiceRow>) => setServices(services.map((s, i) => (i === index ? { ...s, ...patch } : s)));
            return (
              <div key={index} className="flex gap-2">
                <Input aria-label={`Serviço ${index + 1}`} placeholder="Serviço" value={row.name} onChange={(e) => update({ name: e.target.value })} />
                <Input aria-label={`Preço do serviço ${index + 1} em reais`} placeholder="R$ (opcional)" inputMode="decimal" className="w-32 shrink-0" value={row.price} onChange={(e) => update({ price: e.target.value })} />
                <Button type="button" variant="ghost" size="sm" aria-label={`Remover serviço ${index + 1}`} onClick={() => setServices(services.filter((_, i) => i !== index))}>
                  <X aria-hidden className="size-4" />
                </Button>
              </div>
            );
          })}
          <Button type="button" variant="ghost" size="sm" onClick={() => setServices([...services, { name: "", price: "" }])}>
            <Plus aria-hidden className="size-4" /> Adicionar serviço
          </Button>
        </div>
      )}

      {field.kind === "hours" && (
        <div className="space-y-2">
          {WEEKDAYS.map(({ value: day, label }) => {
            const row = days[day]!;
            const update = (patch: Partial<DayRow>) => setDays({ ...days, [day]: { ...row, ...patch } });
            return (
              <div key={day} className="flex items-center gap-2">
                <label className={`${check} w-16 shrink-0`}>
                  <input type="checkbox" checked={row.on} onChange={(e) => update({ on: e.target.checked })} className="accent-iris" />
                  {label}
                </label>
                {row.on ? (
                  <>
                    <Input type="time" aria-label={`${label}: abre`} value={row.open} onChange={(e) => update({ open: e.target.value })} />
                    <Input type="time" aria-label={`${label}: fecha`} value={row.close} onChange={(e) => update({ close: e.target.value })} />
                  </>
                ) : (
                  <span className="text-sm text-neutral">Fechado</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="soft" loading={saving}>Salvar</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </form>
  );
}
