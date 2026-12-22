"use server";

import { createHash } from "node:crypto";
import { logProtectedFailure } from "@/lib/protected-log";
import { payloadTooLarge } from "@/lib/rate-limit";
import { ingestDocument, deleteDocument, getDocument, updateDocument, publishDocumentDraft } from "@/modules/knowledge-base/repository";
import { extractTextFromFile } from "@/modules/knowledge-base/extract";
import {
  KNOWLEDGE_SAVE_FAILED,
  hasReadableText,
  knowledgeEmptyTextMessage,
  knowledgePdfMessage,
  knowledgeScannedMessage,
} from "@/modules/knowledge-base/file-messages";
import { uploadToBunny } from "@/lib/bunny";
import { recordAudit, recordChange, recordDeletion } from "@/modules/audit/log";
import { type Result, requireAgent, revalidateAgent } from "./agent-guard";

// ----------------------------------------------------------- conhecimento

// Mantenha em sincronia com serverActions.bodySizeLimit em next.config.ts —
// aquele é o teto duro do Next.js (a requisição nem chega aqui se estourar);
// este é o que dá pro usuário uma mensagem legível em vez de um crash 413.
const MAX_KB_FILE_BYTES = 50 * 1024 * 1024;

export async function addDocument(_prev: Result | null, formData: FormData): Promise<Result> {
  const agentId = String(formData.get("agentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const title = String(formData.get("title") ?? "").trim();
  const pasted = String(formData.get("content") ?? "").trim();
  const file = formData.get("file");

  if (!title) return { ok: false, error: "Dê um título ao documento" };

  if (file instanceof File && file.size > MAX_KB_FILE_BYTES) {
    return { ok: false, error: `"${file.name}" tem ${(file.size / (1024 * 1024)).toFixed(1)} MB e o limite é 50 MB. Envie só as páginas que interessam ao atendimento, ou uma versão comprimida do PDF.` };
  }

  let content = pasted;
  let fileUrl: string | undefined;
  let fileName: string | undefined;
  try {
    if (file instanceof File && file.size > 0) {
      const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
      try {
        content = await extractTextFromFile(file);
      } catch (err) {
        logProtectedFailure("[knowledge-base] arquivo não lido");
        return {
          ok: false,
          error: isPdf
            ? knowledgePdfMessage(file.name, err)
            : `Não consegui ler "${file.name}". Confira se é um arquivo de texto (.txt ou .md) ou cole o conteúdo no campo de texto do Cérebro.`,
        };
      }
      // PDF escaneado abre sem erro, mas não tem texto: antes caía em "Cole
      // um texto ou envie um arquivo", como se nada tivesse sido enviado.
      if (isPdf ? !hasReadableText(content) : !content.trim()) {
        return { ok: false, error: isPdf ? knowledgeScannedMessage(file.name) : knowledgeEmptyTextMessage(file.name) };
      }

      // Guarda o arquivo original na CDN — antes ele era descartado depois de
      // extrair o texto, e o cliente não tinha como baixar de volta o que enviou.
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `knowledge/${tenantId}/${agent.id}/${Date.now()}-${safeName}`;
      const uploaded = await uploadToBunny(
        path,
        Buffer.from(await file.arrayBuffer()),
        file.type || "application/octet-stream",
      );
      if (uploaded.ok) {
        fileUrl = uploaded.url;
        fileName = file.name;
      } else {
        logProtectedFailure("[knowledge-base] falha ao guardar arquivo original na CDN");
      }
    }
  } catch {
    // Só sobra a CDN aqui (a leitura tem o próprio tratamento): sem cópia do
    // original o documento ainda entra na base.
    logProtectedFailure("[knowledge-base] falha ao guardar arquivo original");
  }

  if (!content) return { ok: false, error: "Cole um texto ou envie um arquivo" };

  let doc: Awaited<ReturnType<typeof ingestDocument>>;
  try {
    doc = await ingestDocument({ tenantId, agentId: agent.id, title, content, fileUrl, fileName });
  } catch {
    logProtectedFailure("[knowledge-base] falha ao gravar documento");
    return { ok: false, error: KNOWLEDGE_SAVE_FAILED };
  }

  await recordAudit({
    event: "knowledge.added",
    target: { type: "KnowledgeDocument", id: doc.id, label: title },
    // Sem o `content`: um documento pode ter dezenas de milhares de
    // caracteres, e o log guarda o que aconteceu, não uma segunda cópia da
    // base de conhecimento. Tamanho é o bastante para auditar.
    after: { title, status: doc.status, fileName, caracteres: content.length },
    meta: { agente: agent.name },
  });

  revalidateAgent(agent.id);
  const info =
    doc.status === "no_embeddings"
      ? "Documento salvo, mas a busca por significado está desligada neste ambiente: o agente só acha o documento por palavras exatas. Avise o suporte."
      : doc.status === "failed"
        ? "Documento salvo, mas a busca por significado falhou agora: o agente pode não encontrar este conteúdo. Remova e envie de novo em alguns minutos."
        : "Documento adicionado à base.";
  return { ok: true, info };
}

export async function removeDocument(agentId: string, documentId: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  // Lido antes de apagar: é este snapshot que permite restaurar o documento
  // com o mesmo id em /admin/configuracoes/historico. O `content` entra inteiro (é o que faz a
  // restauração valer a pena) e o redator corta se passar do teto — nesse
  // caso o revert recusa em vez de recriar um documento truncado.
  const doc = await getDocument(tenantId, agent.id, documentId);

  await deleteDocument(tenantId, documentId);

  if (doc) {
    await recordDeletion({
      event: "knowledge.deleted",
      target: { type: "KnowledgeDocument", id: documentId, label: doc.title },
      snapshot: {
        id: documentId,
        tenantId,
        agentId: agent.id,
        title: doc.title,
        content: doc.content,
        status: doc.status,
        // A URL volta, mas o arquivo em si já saiu da CDN — restaurar o
        // documento devolve o texto extraído, não o anexo original.
        fileUrl: doc.fileUrl,
        fileName: doc.fileName,
      },
      meta: { agente: agent.name, arquivoNaCdn: Boolean(doc.fileUrl) },
    });
  }

  revalidateAgent(agent.id);
  return { ok: true };
}

type DocumentContentResult =
  | { ok: true; title: string; content: string; revision: string }
  | { ok: false; error: string };

// Busca o texto sob demanda (ao abrir o modal de ver/editar) em vez de mandar
// o conteúdo de todo documento na lista — evita puxar texto grande sem precisar.
export async function getDocumentContent(
  agentId: string,
  documentId: string,
): Promise<DocumentContentResult> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const doc = await getDocument(tenantId, agent.id, documentId);
  if (!doc) return { ok: false, error: "Documento não encontrado" };
  return { ok: true, title: doc.title, content: doc.content, revision: createHash("sha256").update(JSON.stringify([doc.title, doc.content])).digest("hex") };
}

export async function updateDocumentAction(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const agentId = String(formData.get("agentId") ?? "");
  const documentId = String(formData.get("documentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const title = String(formData.get("title") ?? "").trim();
  const content = String(formData.get("content") ?? "").trim();
  if (!title) return { ok: false, error: "Dê um título ao documento" };
  if (!content) return { ok: false, error: "O texto não pode ficar vazio" };

  const previous = await getDocument(tenantId, agent.id, documentId);

  const isDraftPublish = formData.has("baseRevision");
  if (isDraftPublish && (!previous || createHash("sha256").update(JSON.stringify([previous.title, previous.content])).digest("hex") !== String(formData.get("baseRevision")))) return { ok: false, error: "Este documento mudou desde que você abriu. Reabra a versão publicada antes de tentar novamente." };
  const doc = isDraftPublish
    ? await publishDocumentDraft(tenantId, agent.id, documentId, { title, content, baseTitle: previous!.title, baseContent: previous!.content })
    : await updateDocument(tenantId, agent.id, documentId, { title, content });
  if (!doc) return { ok: false, error: "Documento não encontrado" };
  if ("ok" in doc && !doc.ok) return { ok: false, error: doc.error };

  await recordChange({
    event: "knowledge.updated",
    target: { type: "KnowledgeDocument", id: documentId, label: title },
    before: { title: previous?.title, content: previous?.content },
    after: { title, content },
    meta: { agente: agent.name },
  });

  revalidateAgent(agent.id);
  const info =
    doc.status === "no_embeddings"
      ? "Documento atualizado, mas a busca por significado está desligada neste ambiente: o agente só acha o documento por palavras exatas. Avise o suporte."
      : doc.status === "failed"
        ? "Documento atualizado, mas a busca por significado falhou agora: o agente pode não encontrar este conteúdo. Salve de novo em alguns minutos."
        : "Documento atualizado.";
  return { ok: true, info };
}
