import { logProtectedFailure } from "@/lib/protected-log";
import { requireProductAccess } from "@/lib/require-product";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { listTenantAuditHistory, tenantAuditFilters, tenantAuditScope, type TenantAuditRow } from "@/modules/audit/tenant-history";

const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

function cell(value: string) {
  const clean = Array.from(value, (character) => {
    const code = character.charCodeAt(0);
    return code < 32 || (code >= 127 && code <= 159) ? " " : character;
  }).join("");
  const safe = /^[=+@-]/.test(clean.normalize("NFKC").trimStart()) ? "'" + clean : clean;
  return '"' + safe.replace(/"/g, '""') + '"';
}

function line(row: TenantAuditRow) {
  const changes = row.changes.map(({ field, before, after }) => `${field}: ${before} → ${after}`).join(" | ");
  return [row.createdAt.toISOString(), row.actorLabel, row.roleLabel, row.eventLabel,
    row.unitLabel ?? "", row.ip ?? "", changes, row.supportDetail?.ticket ?? "", row.supportDetail?.reason ?? "",
    row.retentionSummary?.join(" | ") ?? ""]
    .map(cell).join(";") + "\r\n";
}

export async function GET(request: Request) {
  await requireProductAccess();
  const access = await requirePermission("auditoria:ver").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  const scope = access && await tenantAuditScope(access.member);
  if (!scope) return new Response(null, { status: 403, headers });

  const filters = tenantAuditFilters(new URL(request.url).searchParams);
  filters.cursor = undefined;
  const first = await listTenantAuditHistory(scope, filters).catch(() => {
    logProtectedFailure("[auditoria] não foi possível preparar o CSV da conta");
    return null;
  });
  if (!first) return new Response("Não foi possível preparar o CSV.", { status: 503, headers });

  const chunks = async function* () {
    yield "\uFEFF" + ["Data e hora (UTC)", "Pessoa", "Papel", "Evento", "Unidade", "IP", "Alterações", "Chamado", "Motivo de suporte", "Simulação de retenção"].map(cell).join(";") + "\r\n";
    let page = first;
    for (;;) {
      yield page.rows.map(line).join("");
      if (!page.nextCursor) return;
      page = await listTenantAuditHistory(scope, { ...filters, cursor: page.nextCursor });
    }
  };

  const stream = chunks();
  const encoder = new TextEncoder();
  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const part = await stream.next();
        if (part.done) controller.close();
        else controller.enqueue(encoder.encode(part.value));
      } catch {
        logProtectedFailure("[auditoria] não foi possível concluir o CSV da conta");
        controller.error(new Error("Não foi possível concluir o CSV."));
      }
    },
    async cancel() { await stream.return(); },
  }), {
    headers: {
      ...headers,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="fechai-historico-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
