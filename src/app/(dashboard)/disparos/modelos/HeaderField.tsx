import { useState } from "react";
import { Check, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TEMPLATE_LIMITS } from "@/modules/whatsapp/template-draft";
import { mediaAccept, mediaFileProblem, MEDIA_RULES, type MediaFormat } from "@/modules/whatsapp/template-media";
import { uploadTemplateExample } from "./actions";
import { OptionalField } from "./OptionalField";
import type { HeaderKind } from "./template-editor-rules";

const HEADER_KINDS: { value: HeaderKind; label: string }[] = [
  { value: "TEXT", label: "Título" },
  { value: "IMAGE", label: "Imagem" },
  { value: "VIDEO", label: "Vídeo" },
  { value: "DOCUMENT", label: "Documento" },
];

/** Topo da mensagem: título ou mídia, com o arquivo de exemplo que a Meta analisa. */
export function useTemplateHeader(initial: { header: string; headerMedia?: MediaFormat | null } | null) {
  const [header, setHeader] = useState(initial?.header ?? "");
  const [showHeader, setShowHeader] = useState(Boolean(initial?.header || initial?.headerMedia));
  const [headerKind, setHeaderKind] = useState<HeaderKind>(initial?.headerMedia ?? "TEXT");
  const [example, setExample] = useState<{ kind: MediaFormat; handle: string; name: string } | null>(null);
  const [uploadingExample, setUploadingExample] = useState(false);
  const [exampleError, setExampleError] = useState("");

  const headerMedia = showHeader && headerKind !== "TEXT" ? headerKind : null;
  const headerHandle = headerMedia && example?.kind === headerMedia ? example.handle : "";
  /** O título que vale: vazio quando o topo é mídia ou foi retirado. */
  const headerText = showHeader && !headerMedia ? header : "";

  function remove() {
    setShowHeader(false);
    setHeader("");
    setHeaderKind("TEXT");
    setExampleError("");
  }
  function changeKind(next: HeaderKind) {
    setHeaderKind(next);
    setExampleError("");
  }

  /** O exemplo vai direto para a Meta; ela devolve o identificador que o modelo leva. */
  async function sendExample(kind: MediaFormat, file: File) {
    const problem = mediaFileProblem(kind, file);
    if (problem) {
      setExampleError(problem);
      return;
    }
    setExampleError("");
    setUploadingExample(true);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("format", kind);
      const result = await uploadTemplateExample(form);
      if (result.ok) setExample({ kind, handle: result.handle, name: file.name });
      else setExampleError(result.error);
    } catch {
      setExampleError("Não foi possível enviar o exemplo. Tente de novo.");
    } finally {
      setUploadingExample(false);
    }
  }

  return {
    header, setHeader, headerKind, headerMedia, headerHandle, headerText, example, exampleError, uploadingExample,
    showHeader, setShowHeader, remove, changeKind, sendExample,
  };
}
export type TemplateHeader = ReturnType<typeof useTemplateHeader>;

function MediaExample({ id, header, format, pending }: { id: string; header: TemplateHeader; format: MediaFormat; pending: boolean }) {
  const { headerHandle, example, uploadingExample, sendExample } = header;
  return (
    <div className="space-y-2">
      <p className="text-xs text-white/55">
        Cada disparo escolhe o próprio arquivo. A Meta só precisa de um exemplo para
        analisar ({MEDIA_RULES[format].hint}). Modelo com arquivo serve só para
        Disparos, não para lembretes.
      </p>
      <input
        id={`${id}-file`}
        type="file"
        accept={mediaAccept(format)}
        className="sr-only"
        disabled={pending || uploadingExample}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void sendExample(format, file);
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          id={id}
          type="button"
          size="sm"
          variant={headerHandle ? "ghost" : "outline"}
          loading={uploadingExample}
          loadingLabel="Enviando exemplo para a Meta"
          disabled={pending}
          onClick={() => document.getElementById(`${id}-file`)?.click()}
        >
          <Upload size={14} aria-hidden />
          {headerHandle ? "Trocar exemplo" : "Enviar arquivo de exemplo"}
        </Button>
        {headerHandle && example && (
          <span className="flex min-w-0 items-center gap-1 text-xs text-white/70">
            <Check size={12} className="shrink-0 text-success" aria-hidden />
            <span className="truncate">{example.name}</span>
          </span>
        )}
      </div>
    </div>
  );
}

export function HeaderField({ id, header, pending, liveError, serverErrors }: {
  id: string;
  header: TemplateHeader;
  pending: boolean;
  liveError?: string;
  serverErrors: { header?: string; headerHandle?: string };
}) {
  const { headerMedia, headerKind, exampleError, uploadingExample } = header;
  return (
    <OptionalField
      id={id}
      label="Topo da mensagem"
      onRemove={header.remove}
      error={
        headerMedia
          ? exampleError || serverErrors.headerHandle
          : (liveError ?? serverErrors.header)
      }
    >
      <SegmentedControl
        label="Tipo do topo"
        value={headerKind}
        options={HEADER_KINDS}
        disabled={pending || uploadingExample}
        onSelect={header.changeKind}
        className="mb-3"
      />
      {headerMedia ? (
        <MediaExample id={id} header={header} format={headerMedia} pending={pending} />
      ) : (
        <Input
          id={id}
          value={header.header}
          maxLength={TEMPLATE_LIMITS.header}
          onChange={(e) => header.setHeader(e.target.value)}
          placeholder="Ex.: Lembrete de consulta"
          disabled={pending}
        />
      )}
    </OptionalField>
  );
}
