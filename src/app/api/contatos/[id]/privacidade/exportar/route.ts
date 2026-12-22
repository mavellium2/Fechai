import { hasPermission } from "@/lib/permissions";
import { logProtectedFailure } from "@/lib/protected-log";
import { requireProductAccess } from "@/lib/require-product";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { tryRecordAudit } from "@/modules/audit/log";
import { prepareContactPrivacyExport } from "@/modules/contacts/privacy-export";
import { ContactPrivacyPdfLimitError, renderContactPrivacyPdf } from "@/modules/contacts/privacy-export-pdf";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

function isAppOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const appUrl = process.env.AUTH_URL || process.env.NEXTAUTH_URL;
  if (!appUrl && process.env.NODE_ENV === "production") return false;
  try {
    const url = new URL(appUrl || request.url);
    return (url.protocol === "https:" || url.protocol === "http:") && origin === url.origin;
  } catch {
    return false;
  }
}

async function readExportRequest(request: Request) {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/x-www-form-urlencoded" || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 512) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
  const fields = new URLSearchParams(body + decoder.decode());
  const verification = fields.get("identityVerification");
  const format = fields.get("format") ?? "json";
  if ((verification !== "titular" && verification !== "representante") || (format !== "json" && format !== "pdf")
    || fields.size !== (fields.has("format") ? 2 : 1) || fields.getAll("identityVerification").length !== 1
    || fields.getAll("format").length > 1) return null;
  return { verification, format };
}

function backToContact(id: string, result: "invalida" | "indisponivel" | "arquivo-grande") {
  return new Response(null, {
    status: 303,
    headers: { ...privateHeaders, Location: `/contatos/${id}?secao=privacidade&exportacao=${result}` },
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isAppOrigin(request)) return new Response(null, { status: 403, headers: privateHeaders });

  await requireProductAccess();
  const access = await requirePermission("pacientes:lgpd").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  if (!access || access.member.impersonating || !hasPermission(access.member, "conversas:ver")) {
    return new Response(null, { status: 403, headers: privateHeaders });
  }

  const { id } = await params;
  if (!/^[\w-]{1,100}$/.test(id)) return new Response(null, { status: 404, headers: privateHeaders });
  const exportRequest = await readExportRequest(request);
  if (!exportRequest) return backToContact(id, "invalida");
  const { verification, format } = exportRequest;

  const { tenantId, member } = access;
  const contactExport = await prepareContactPrivacyExport(tenantId, member, id).catch(() => {
    logProtectedFailure("[contatos] não foi possível preparar a exportação");
    return undefined;
  });
  if (contactExport === undefined) return backToContact(id, "indisponivel");
  if (!contactExport) return new Response(null, { status: 404, headers: privateHeaders });

  const audited = await tryRecordAudit({
    event: "contacts.privacy_export_requested",
    tenantId,
    actor: { id: member.actorUserId, role: member.teamRole },
    target: { type: "Lead", id },
    meta: { verification, ...(format === "pdf" && { format }) },
  });
  if (!audited) return backToContact(id, "indisponivel");

  const day = new Date().toISOString().slice(0, 10);
  const attachmentHeaders = {
    ...privateHeaders,
    "Content-Type": format === "pdf" ? "application/pdf" : "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="fechai-dados-do-contato-${day}.${format}"`,
  };
  if (format === "pdf") {
    try {
      const pdf = await renderContactPrivacyPdf(contactExport.chunks());
      return new Response(Buffer.from(pdf), { headers: attachmentHeaders });
    } catch (error) {
      if (error instanceof ContactPrivacyPdfLimitError) return backToContact(id, "arquivo-grande");
      logProtectedFailure("[contatos] não foi possível gerar o PDF da exportação");
      return backToContact(id, "indisponivel");
    }
  }

  const iterator = contactExport.chunks();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch {
        logProtectedFailure("[contatos] não foi possível concluir a exportação");
        controller.error(new Error("Não foi possível concluir a exportação."));
      }
    },
    async cancel() { await iterator.return(); },
  });
  return new Response(body, { headers: attachmentHeaders });
}
