import { prisma } from "@/lib/prisma";
import { requireProductAccess } from "@/lib/require-product";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { conversationUnitWhere } from "@/modules/units/units";
import { readVoiceMessage } from "@/modules/voice/storage";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

/** Se a Storage API ignorar Range, o player ainda pode avançar no áudio. */
function audioRange(body: ReadableStream<Uint8Array>, headers: Headers, range: string, length: number) {
  const [first, last] = range.slice(6).split("-");
  const start = first ? Number(first) : Math.max(0, length - Number(last));
  const end = first && last ? Math.min(length - 1, Number(last)) : length - 1;
  if (start > end) {
    void body.cancel().catch(() => {});
    headers.set("Content-Range", `bytes */${length}`);
    return new Response(null, { status: 416, headers });
  }

  const reader = body.getReader();
  let offset = 0;
  const partial = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (offset <= end) {
        const { value, done } = await reader.read();
        if (done) throw new Error("Áudio incompleto");
        const from = Math.max(0, start - offset);
        const to = Math.min(value.byteLength, end + 1 - offset);
        offset += value.byteLength;
        if (from < to) {
          controller.enqueue(value.subarray(from, to));
          break;
        }
      }
      if (offset > end) {
        controller.close();
        await reader.cancel().catch(() => {});
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
  headers.set("Content-Range", `bytes ${start}-${end}/${length}`);
  headers.set("Content-Length", String(end - start + 1));
  headers.set("Accept-Ranges", "bytes");
  return new Response(partial, { status: 206, headers });
}

export async function GET(request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  await requireProductAccess();
  const access = await requirePermission("conversas:ver").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  if (!access) return new Response(null, { status: 403, headers: privateHeaders });

  const { kind, id } = await params;
  const notFound = () => new Response(null, { status: 404, headers: privateHeaders });
  if ((kind !== "message" && kind !== "survey") || !/^[\w-]{1,100}$/.test(id)) return notFound();

  const { tenantId, member } = access;
  const conversation = { tenantId, tenant: { status: "active" }, ...await conversationUnitWhere(tenantId, member) };
  const record = kind === "message"
    ? await prisma.message.findFirst({ where: { id, conversation }, select: { conversationId: true, audioUrl: true } })
    : await prisma.satisfactionSurvey.findFirst({
        where: { id, tenantId, conversation }, select: { conversationId: true, commentAudioUrl: true },
      });
  const reference = record && ("audioUrl" in record ? record.audioUrl : record.commentAudioUrl);
  if (!record || !reference) return notFound();

  const range = request.headers.get("range");
  if (range && !/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range)) {
    return new Response(null, { status: 416, headers: privateHeaders });
  }

  try {
    const result = await readVoiceMessage({ reference, tenantId, conversationId: record.conversationId, range, signal: request.signal });
    if (!result) return notFound();
    const { upstream, mime } = result;
    if (upstream.status !== 200 && upstream.status !== 206 && upstream.status !== 416) {
      await upstream.body?.cancel();
      return upstream.status === 404 ? notFound() : new Response(null, { status: 502, headers: privateHeaders });
    }

    const headers = new Headers(privateHeaders);
    const contentRange = upstream.headers.get("content-range");
    if (upstream.status === 416) {
      await upstream.body?.cancel();
      if (contentRange) headers.set("Content-Range", contentRange);
      return new Response(null, { status: 416, headers });
    }

    headers.set("Content-Type", mime);
    const contentLength = upstream.headers.get("content-length");
    if (contentLength && !upstream.headers.has("content-encoding")) {
      const length = Number(contentLength);
      if (range && upstream.status === 200 && upstream.body && Number.isSafeInteger(length) && length >= 0) {
        return audioRange(upstream.body, headers, range, length);
      }
      headers.set("Content-Length", contentLength);
    }
    if (contentRange) headers.set("Content-Range", contentRange);
    if (upstream.headers.get("accept-ranges") === "bytes" || upstream.status === 206) headers.set("Accept-Ranges", "bytes");
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return new Response(null, { status: 502, headers: privateHeaders });
  }
}
