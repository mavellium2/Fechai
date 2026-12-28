"use client";

import { useId, useRef, useState } from "react";
import { Download, FileText, Upload } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Textarea } from "@/components/ui/textarea";
import { useSaveFeedback } from "@/components/ui/toast";
import { BRAND_FIELDS, CONTEXT_LABELS, parseColors, type BrandInput, type ClientContext } from "@/modules/client-profile/context";
import { MAX_MEDIA_BYTES, MEDIA_ACCEPT, MEDIA_KINDS, sizeLabel } from "@/modules/client-profile/media-file";
import { removeMediaAction, saveBrandAction, uploadMediaAction } from "./actions";
import { SectionForm, type HistoryEntry } from "./SectionForm";

export type MediaItem = { id: string; kind: string; title: string; url: string; mime: string; size: number };

/** Arquivos do cliente e o essencial da identidade visual. */
export function MediaPanel({ tenantId, media, initial, history }: { tenantId: string; media: MediaItem[]; initial: ClientContext; history: HistoryEntry[] }) {
  return (
    <div className="space-y-8">
      <UploadForm tenantId={tenantId} />
      {MEDIA_KINDS.map((kind) => {
        const items = media.filter((item) => item.kind === kind.value);
        if (!items.length) return null;
        return (
          <section key={kind.value} className="space-y-3">
            <h3 className="text-sm font-semibold text-fg">{kind.plural}</h3>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((item) => <MediaCard key={item.id} tenantId={tenantId} item={item} />)}
            </ul>
          </section>
        );
      })}
      {!media.length && <p className="rounded-lg border border-line p-4 text-sm text-muted">Nenhum arquivo ainda. Comece pelo logo: ele passa a aparecer no Perfil.</p>}
      <Brand tenantId={tenantId} initial={initial} history={history} />
    </div>
  );
}

function UploadForm({ tenantId }: { tenantId: string }) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const feedback = useSaveFeedback({ entity: "arquivo" });
  const [kind, setKind] = useState<string>("logo");
  const [error, setError] = useState<string | null>(null);

  async function send(data: FormData) {
    setError(null);
    const file = data.get("file");
    // Confere antes de subir: evita esperar o envio para ouvir um não.
    if (file instanceof File && file.size > MAX_MEDIA_BYTES) { setError("Arquivo grande demais: o limite é 10 MB."); return; }
    data.set("kind", kind);
    const result = await feedback.run(() => uploadMediaAction(tenantId, data));
    if (result.ok) form.current?.reset();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível enviar.");
  }

  return (
    <form ref={form} aria-label="Enviar arquivo" className="space-y-3 rounded-lg border border-line p-4"
      onSubmit={(event) => { event.preventDefault(); void send(new FormData(event.currentTarget)); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tipo" htmlFor={`${id}-kind-menu`} labelId={`${id}-kind`}>
          <SelectMenu label="Tipo" labelledBy={`${id}-kind`} value={kind} options={MEDIA_KINDS.map(({ value, label }) => ({ value, label }))} onChange={setKind} className="w-full" />
        </Field>
        <Field label="Nome" htmlFor={`${id}-title`} optional>
          <Input {...fieldProps(`${id}-title`)} name="title" maxLength={120} autoComplete="off" placeholder="Logo principal" />
        </Field>
      </div>
      <Field label="Arquivo" htmlFor={`${id}-file`} hint="JPG, PNG, WebP ou PDF, até 10 MB. Não envie fotos com pacientes sem autorização.">
        <input {...fieldProps(`${id}-file`, { hint: true })} name="file" type="file" accept={MEDIA_ACCEPT} required
          className="block w-full text-sm text-fg-soft file:mr-3 file:cursor-pointer file:rounded-control file:border-0 file:bg-raised file:px-3 file:py-2 file:text-sm file:text-fg" />
      </Field>
      <FormFeedback error={error} />
      <div className="flex justify-end">
        <Button type="submit" size="sm" variant="soft" loading={feedback.saving}><Upload size={14} aria-hidden />Enviar</Button>
      </div>
    </form>
  );
}

function MediaCard({ tenantId, item }: { tenantId: string; item: MediaItem }) {
  const feedback = useSaveFeedback({ entity: "arquivo" });
  return (
    <li className="overflow-hidden rounded-control border border-line bg-soft">
      <div className="flex h-36 items-center justify-center bg-soft">
        {item.mime.startsWith("image/")
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={item.url} alt={item.title} className={item.kind === "logo" ? "max-h-full max-w-full object-contain p-3" : "h-full w-full object-cover"} />
          : <FileText size={32} aria-hidden className="text-muted" />}
      </div>
      <div className="flex items-center gap-2 p-3">
        <div className="min-w-0 flex-1">
          <p title={item.title} className="truncate text-sm text-fg">{item.title}</p>
          <p className="text-xs text-muted">{item.mime === "application/pdf" ? "PDF" : "Imagem"} · {sizeLabel(item.size)}</p>
        </div>
        <a href={item.url} download={item.title} target="_blank" rel="noreferrer" aria-label={`Abrir ${item.title}`} className="rounded-control p-2 text-muted hover:bg-raised hover:text-fg">
          <Download size={16} aria-hidden />
        </a>
        <ConfirmButton variant="ghost" size="sm" confirm={{ title: "Excluir arquivo", description: `“${item.title}” será apagado.`, confirmLabel: "Excluir", tone: "danger" }}
          onConfirm={async () => { await feedback.run(() => removeMediaAction(tenantId, item.id)); }}>
          Excluir
        </ConfirmButton>
      </div>
    </li>
  );
}

function Brand({ tenantId, initial, history }: { tenantId: string; initial: ClientContext; history: HistoryEntry[] }) {
  const id = useId();
  const [values, setValues] = useState(() => Object.fromEntries(BRAND_FIELDS.map((field) => [field, initial[field] ?? ""])) as BrandInput);
  const set = (key: keyof BrandInput, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const colors = parseColors(values.brandColors)?.split(", ").filter(Boolean) ?? [];
  const input = (key: "brandColors" | "brandFonts" | "mediaFolder", max: number, placeholder: string) => (
    <Field label={CONTEXT_LABELS[key]} htmlFor={`${id}-${key}`}>
      <Input {...fieldProps(`${id}-${key}`)} maxLength={max} autoComplete="off" placeholder={placeholder} value={values[key]} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  return (
    <section className="space-y-4 border-t border-line pt-5">
      <h3 className="text-sm font-semibold text-fg">Identidade da marca</h3>
      <SectionForm title="Identidade da marca" values={values} history={history} save={() => saveBrandAction(tenantId, values)}>
        <div className="grid gap-4 sm:grid-cols-2">
          {input("brandColors", 200, "#1A2B3C, #F4B400")}
          {input("brandFonts", 160, "Montserrat, Lora")}
        </div>
        {colors.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Amostra das cores">
            {colors.map((color) => <li key={color} className="flex items-center gap-2 text-xs text-muted"><span aria-hidden className="h-6 w-6 rounded-control border border-line-strong" style={{ background: color }} />{color}</li>)}
          </ul>
        )}
        {input("mediaFolder", 500, "https://drive.google.com/…")}
        <Field label={CONTEXT_LABELS.brandNotes} htmlFor={`${id}-notes`}>
          <Textarea {...fieldProps(`${id}-notes`)} maxLength={600} placeholder="Tom de voz, o que evitar" value={values.brandNotes} onChange={(e) => set("brandNotes", e.target.value)} />
        </Field>
      </SectionForm>
    </section>
  );
}
