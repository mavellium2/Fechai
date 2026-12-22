import { readVoiceMessage } from "./storage";

export const privateAudioHeaders = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

export function acceptsAudioRange(range: string | null) {
  return !range || /^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range);
}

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

/** Cada rota autoriza a leitura antes de entregar a referência interna do banco. */
export async function servePrivateAudio(input: Parameters<typeof readVoiceMessage>[0]) {
  const { range } = input;
  try {
    const result = await readVoiceMessage(input);
    if (!result) return new Response(null, { status: 404, headers: privateAudioHeaders });
    const { upstream, mime } = result;
    if (upstream.status !== 200 && upstream.status !== 206 && upstream.status !== 416) {
      await upstream.body?.cancel();
      return new Response(null, { status: upstream.status === 404 ? 404 : 502, headers: privateAudioHeaders });
    }

    const headers = new Headers(privateAudioHeaders);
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
    return new Response(null, { status: 502, headers: privateAudioHeaders });
  }
}
