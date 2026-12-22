import { useMemo, useState } from "react";
import {
  defaultVariables,
  hasName,
  parsePastedContacts,
  type ListContact,
  type NamelessMode,
  type VariableSource,
} from "@/modules/broadcasts/contacts";
import type { ColumnMapping } from "@/modules/broadcasts/import";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";
import type { UploadedMedia } from "@/modules/whatsapp/template-media";
import { autoMapping, namelessPlan, previewValuesFor, type Audience, type Review, type Source } from "./broadcast-draft";
import type { PickedContacts } from "./ContactPicker";
import type { MediaMode } from "./MediaPanel";

/** Estado da etapa "Para quem": contatos, espaços da mensagem, arquivo do topo e planilha. */
export function useAudience({ draft, template, templates }: {
  draft: Review | null;
  template: BroadcastTemplate | null;
  templates: BroadcastTemplate[] | null;
}) {
  const [source, setSource] = useState<Source>("list");
  const [picked, setPicked] = useState<PickedContacts>(
    () => new Map((draft?.recipients ?? []).map((r) => [r.phone, { phone: r.phone, name: r.name }])),
  );
  const [pasted, setPasted] = useState("");
  const [variables, setVariables] = useState<VariableSource[]>(
    defaultVariables(draft?.template.parameterCount ?? 0),
  );
  const [namelessChoice, setNamelessChoice] = useState<NamelessMode | null>(null);
  const [namelessAlt, setNamelessAlt] = useState<string | null>(null);
  const [media, setMedia] = useState<UploadedMedia | null>(
    draft?.media?.mode === "file" ? draft.media : null,
  );
  const [mediaMode, setMediaMode] = useState<MediaMode>(
    draft?.media?.mode === "column" ? "column" : "file",
  );
  const [mediaUploading, setMediaUploading] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({ phone: "", name: "", parameters: [], media: "" });

  const listContacts = useMemo<ListContact[]>(() => {
    if (source === "list") return [...picked.values()];
    if (source === "paste")
      return parsePastedContacts(pasted).flatMap((l) => (l.ok ? [{ phone: l.phone, name: l.name }] : []));
    return [];
  }, [source, picked, pasted]);

  const sample = listContacts.find(hasName) ?? listContacts[0] ?? null;
  const previewValues = useMemo(
    () => (template ? previewValuesFor(source, variables, sample) : undefined),
    [template, source, variables, sample],
  );
  const nameless = namelessPlan({
    source, variables, listContacts, template, templates, choice: namelessChoice, chosenAlt: namelessAlt,
  });
  function setFallback(text: string) {
    setVariables(variables.map((v) => (v.source === "text" ? v : { ...v, text })));
  }

  // Arquivo do topo: o mesmo para todos ou, só com planilha, o link de cada linha.
  const mediaFromColumn = source === "file" && mediaMode === "column";
  const audience: Audience = { source, listContacts, variables, media, mediaFromColumn, file, columns, mapping };

  /** Trocar de mensagem refaz os espaços e só mantém o arquivo do mesmo tipo. */
  function resetForTemplate(next: BroadcastTemplate) {
    if (next.mediaFormat !== template?.mediaFormat) setMedia(null);
    setNamelessChoice(null);
    setNamelessAlt(null);
    setVariables(defaultVariables(next.parameterCount));
    setMapping(autoMapping(columns, next.parameterCount));
  }
  function changeFile(next: File | null) {
    setFile(next);
    setColumns([]);
  }
  function changeColumns(next: string[], parameterCount: number) {
    setColumns(next);
    setMapping(autoMapping(next, parameterCount));
  }

  return {
    audience, sample, previewValues, nameless, picked, pasted, mediaUploading,
    setSource, setPicked, setPasted, setVariables, setFallback, setNamelessChoice, setNamelessAlt,
    setMedia, setMediaMode, setMediaUploading, setMapping, resetForTemplate, changeFile, changeColumns,
  };
}
export type AudienceState = ReturnType<typeof useAudience>;
