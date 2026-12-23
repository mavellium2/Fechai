"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ContactImportPreview } from "@/modules/contacts/import";
import { downloadContactExample, importContacts, previewContactImport, type ContactImportSummary } from "../actions";

function downloadBase64(base64: string, filename: string) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ImportContacts({ max }: { max: number }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ContactImportPreview | null>(null);
  const [done, setDone] = useState<{ summary: ContactImportSummary; invalid: number } | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function choose(next: File | null) {
    setFile(next);
    setPreview(null);
    setDone(null);
    setError("");
    if (!next) return;
    start(async () => {
      const form = new FormData();
      form.set("file", next);
      try {
        const result = await previewContactImport(form);
        if (result.ok) setPreview(result.preview);
        else setError(result.error);
      } catch {
        setError("Não foi possível ler o arquivo. Tente de novo.");
      }
    });
  }

  function confirm() {
    if (!file) return;
    start(async () => {
      const form = new FormData();
      form.set("file", file);
      try {
        const result = await importContacts(form);
        if (result.ok) { setDone({ summary: result.summary, invalid: result.invalid }); setPreview(null); }
        else setError(result.error);
      } catch {
        setError("A importação falhou. Confira a lista de contatos antes de tentar de novo.");
      }
    });
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <label htmlFor="contatos-arquivo" className="mb-2 block text-sm font-medium text-ink panel:text-white/80">Planilha de contatos</label>
          <input
            id="contatos-arquivo" type="file" accept=".xlsx" disabled={pending}
            onChange={(event) => choose(event.target.files?.[0] ?? null)}
            className="block w-full rounded-control border border-dashed border-neutral p-4 text-sm file:mr-3 file:rounded-control file:border-0 file:bg-iris/15 file:px-3 file:py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris panel:border-white/25 panel:text-white/70 panel:file:text-white"
          />
          <p className="mt-2 text-xs opacity-70" aria-live="polite">{pending && !preview ? "Lendo o arquivo…" : `Até ${max} contatos. Quem já está na lista não é alterado.`}</p>
        </div>
        <div className="space-y-3 rounded-control bg-black/5 p-5 panel:bg-black/20">
          <p className="flex items-center gap-2 text-sm font-medium"><FileSpreadsheet size={16} className="text-iris" aria-hidden />Não tem planilha pronta?</p>
          <p className="text-sm opacity-75">Baixe o modelo. Telefone com DDD (ex.: 11 98765-4321); o 55 é opcional.</p>
          <Button size="sm" variant="outline" onClick={async () => downloadBase64(await downloadContactExample(), "modelo-contatos.xlsx")}>Baixar modelo</Button>
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}

      {preview && (
        <div className="space-y-4 border-t border-neutral/40 pt-5">
          <p className="text-sm">
            <strong>{plural(preview.contacts.length, "contato pronto", "contatos prontos")}</strong> para importar
            {preview.duplicates > 0 && ` · ${plural(preview.duplicates, "repetido ignorado", "repetidos ignorados")}`}
            {preview.issues.length > 0 && ` · ${plural(preview.issues.length, "linha com problema", "linhas com problema")}`}.
          </p>
          {preview.issues.length > 0 && (
            <Alert tone="warn">
              <p className="mb-1 font-medium">Estas linhas não serão importadas:</p>
              <ul className="max-h-40 list-disc space-y-0.5 overflow-auto pl-5 text-sm">
                {preview.issues.slice(0, 50).map((issue) => <li key={issue.row}>Linha {issue.row}: {issue.error}</li>)}
              </ul>
              {preview.issues.length > 50 && <p className="mt-1 text-sm">…e mais {preview.issues.length - 50}.</p>}
            </Alert>
          )}
          <div className="flex justify-end">
            <Button variant="soft" disabled={!preview.contacts.length} loading={pending} loadingLabel="Importando contatos" onClick={confirm}>
              Importar {plural(preview.contacts.length, "contato", "contatos")}
            </Button>
          </div>
        </div>
      )}

      {done && (
        <Alert tone={done.summary.failed.length ? "warn" : "success"}>
          <p className="font-medium">
            {plural(done.summary.created, "contato adicionado", "contatos adicionados")}
            {done.summary.existing > 0 && ` · ${plural(done.summary.existing, "já estava na lista", "já estavam na lista")}`}
            {done.invalid > 0 && ` · ${plural(done.invalid, "linha ignorada", "linhas ignoradas")}`}
            {done.summary.failed.length > 0 && ` · ${plural(done.summary.failed.length, "falhou", "falharam")} (linhas ${done.summary.failed.slice(0, 20).map((f) => f.row).join(", ")})`}.
          </p>
          <Link href="/contatos" className="mt-1 inline-block text-sm underline underline-offset-4">Ver contatos</Link>
        </Alert>
      )}
    </div>
  );
}
