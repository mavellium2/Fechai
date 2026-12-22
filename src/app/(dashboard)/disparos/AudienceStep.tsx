import { ClipboardList, FileSpreadsheet, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { namelessValues } from "@/modules/broadcasts/contacts";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";
import type { Issue, Source } from "./broadcast-draft";
import { ContactPicker } from "./ContactPicker";
import { FileContacts } from "./FileContacts";
import { formatPhone } from "./labels";
import { MediaPanel } from "./MediaPanel";
import { NamelessPanel } from "./NamelessPanel";
import { PasteContacts } from "./PasteContacts";
import { MessagePreview } from "./TemplatePicker";
import type { AudienceState } from "./use-audience";
import { VariableFields } from "./VariableFields";

const SOURCES: { value: Source; label: string; icon: typeof Users }[] = [
  { value: "list", label: "Meus contatos", icon: Users },
  { value: "paste", label: "Digitar ou colar", icon: ClipboardList },
  { value: "file", label: "Planilha", icon: FileSpreadsheet },
];

function SourceTabs({ value, disabled, onChange }: { value: Source; disabled: boolean; onChange: (source: Source) => void }) {
  return (
    <div role="radiogroup" aria-label="De onde vêm os contatos" className="flex flex-wrap gap-1 rounded-control bg-white/5 p-1">
      {SOURCES.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => {
              if (on) return;
              onChange(o.value);
            }}
            className={cn(
              "inline-flex h-8 items-center gap-2 rounded-control px-3 text-sm transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris",
              on ? "bg-iris text-white" : "text-white/70 hover:text-white",
            )}
          >
            <o.icon size={14} aria-hidden />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Coluna da esquerda: prévia da mensagem, arquivo do topo e o que vai em cada espaço. */
function MessageColumn({ state, template, busy, onChangeTemplate }: {
  state: AudienceState;
  template: BroadcastTemplate;
  busy: boolean;
  onChangeTemplate: () => void;
}) {
  const { sample, previewValues, nameless } = state;
  const { source, listContacts, variables, media, mediaFromColumn } = state.audience;
  return (
    <aside className="space-y-4" aria-label="Mensagem">
      <section className="space-y-3 rounded-control border border-white/10 bg-white/5 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="min-w-0 truncate text-sm font-medium text-white">
            Mensagem
            <span className="ml-2 font-mono text-xs font-normal text-white/50">{template.name}</span>
          </h2>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onChangeTemplate()}>
            Trocar
          </Button>
        </div>
        <MessagePreview
          template={template}
          values={previewValues}
          media={mediaFromColumn ? null : media}
        />
        {sample && source !== "file" && template.parameterCount > 0 && (
          <p className="text-xs text-white/50">Exemplo para {sample.name || formatPhone(sample.phone)}</p>
        )}
        {source === "file" && template.parameterCount > 0 && (
          <p className="text-xs text-white/55">Os espaços destacados vêm das colunas da planilha.</p>
        )}
      </section>
      {template.mediaFormat && (
        <MediaPanel
          format={template.mediaFormat}
          mode={mediaFromColumn ? "column" : "file"}
          onMode={state.setMediaMode}
          allowColumn={source === "file"}
          media={media}
          onMedia={state.setMedia}
          onUploading={state.setMediaUploading}
          disabled={busy}
        />
      )}
      {source !== "file" && template.parameterCount > 0 && (
        <VariableFields variables={variables} onChange={state.setVariables} disabled={busy} />
      )}
      {nameless.slots.length > 0 && listContacts.length > 0 && (
        <NamelessPanel
          main={template}
          slots={nameless.slots}
          count={nameless.count}
          mode={nameless.mode}
          onMode={state.setNamelessChoice}
          alternatives={nameless.alternatives}
          altId={nameless.altId}
          onAlt={state.setNamelessAlt}
          fallback={nameless.fallback}
          onFallback={state.setFallback}
          altValues={namelessValues(variables)}
          fallbackValues={variables.map((v) =>
            v.source === "text" ? v.text.trim() || null : nameless.fallback.trim() || null,
          )}
          disabled={busy}
        />
      )}
    </aside>
  );
}

/** Etapa 2: quem recebe e com que dados. */
export function AudienceStep({ state, template, issues, busy, onChangeTemplate, onSource, onFile }: {
  state: AudienceState;
  template: BroadcastTemplate;
  issues: Issue[];
  busy: boolean;
  onChangeTemplate: () => void;
  onSource: (source: Source) => void;
  onFile: (file: File | null) => void;
}) {
  const { source, file, columns, mapping, mediaFromColumn } = state.audience;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <MessageColumn state={state} template={template} busy={busy} onChangeTemplate={onChangeTemplate} />

      <section aria-labelledby="who-title" className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="who-title" className="font-display text-lg font-semibold text-white">
            Quem vai receber?
          </h2>
          <SourceTabs value={source} disabled={busy} onChange={onSource} />
        </div>
        {source === "list" && <ContactPicker picked={state.picked} onChange={state.setPicked} disabled={busy} />}
        {source === "paste" && <PasteContacts text={state.pasted} onChange={state.setPasted} disabled={busy} />}
        {source === "file" && (
          <FileContacts
            template={template}
            file={file}
            onFile={onFile}
            columns={columns}
            onColumns={(cols) => state.changeColumns(cols, template.parameterCount)}
            mapping={mapping}
            onMapping={state.setMapping}
            mediaColumn={Boolean(template.mediaFormat) && mediaFromColumn}
            disabled={busy}
          />
        )}
        {issues.length > 0 && <IssueList issues={issues} />}
      </section>
    </div>
  );
}

function IssueList({ issues }: { issues: Issue[] }) {
  return (
    <div className="rounded-control border border-danger/30 bg-danger/10 p-4" role="alert">
      <h3 className="font-semibold text-white">
        Corrija {issues.length === 1 ? "este contato" : `estes ${issues.length} contatos`} e tente de novo
      </h3>
      <ul className="mt-3 max-h-60 space-y-2 overflow-auto text-sm text-white/75">
        {issues.map((i) => (
          <li key={i.row}>
            {i.label ? <span className="font-mono text-white">{i.label}</span> : <>Linha {i.row}</>}: {i.error}
          </li>
        ))}
      </ul>
    </div>
  );
}
