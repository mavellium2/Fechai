// Execute com AUDIO_BROWSER_LAB=1 e abra http://127.0.0.1:48271/ uma vez
// em até dois minutos. Mantenha a aba aberta até a segunda resposta.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { expect, it, vi } from "vitest";
import { GET } from "@/app/api/conversation-audio/[kind]/[id]/route";

vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "lab" } }) }));
vi.mock("@/lib/session", () => ({ requirePermission: async () => ({ tenantId: "lab", member: { userId: "lab" } }) }));
vi.mock("@/lib/require-product", () => ({ requireProductAccess: async () => {} }));
vi.mock("@/modules/units/units", () => ({ conversationUnitWhere: () => ({}) }));
vi.mock("@/lib/prisma", () => ({ prisma: { message: { findFirst: async () => ({ conversationId: "lab", audioUrl: "lab" }) } } }));
vi.mock("@/modules/voice/storage", () => ({ readVoiceMessage: async () => ({
  upstream: new Response(new Uint8Array(32)), mime: "audio/wav",
}) }));

it.skipIf(process.env.AUDIO_BROWSER_LAB !== "1")("expira a mesma URL no navegador após cinco minutos reais", async () => {
  vi.stubEnv("AUTH_SECRET", randomBytes(32).toString("hex"));
  const origin = "http://127.0.0.1:48271";
  const path = "/api/conversation-audio/message/lab";
  let signed = "";
  let started = 0;
  const statuses: number[] = [];
  let finish!: () => void;
  const done = new Promise<void>(resolve => { finish = resolve; });
  const server = createServer(async (req, res) => {
    if (req.headers.host !== "127.0.0.1:48271") return res.writeHead(400).end();
    if (req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(`<pre id="out">Teste de expiração</pre><script>
        (async () => {
          const first = await fetch("${path}");
          const url = first.url;
          const size = (await first.arrayBuffer()).byteLength;
          out.textContent += " | inicial " + first.status + " | bytes " + size;
          setTimeout(async () => {
            const next = await fetch(url);
            out.textContent += " | após cinco minutos " + next.status;
          }, 301000);
        })();
      </script>`);
    }
    if (req.url !== path && req.url !== signed) return res.writeHead(404).end();
    const result = await GET(new Request(origin + req.url), { params: Promise.resolve({ kind: "message", id: "lab" }) });
    if (result.status === 307) {
      signed = path + result.headers.get("location");
      started = Date.now();
    }
    statuses.push(result.status);
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
    if (statuses.length === 3) finish();
  });
  server.listen(48271, "127.0.0.1");
  try {
    await done;
    expect(Date.now() - started).toBeGreaterThanOrEqual(300000);
    expect(statuses).toEqual([307, 200, 404]);
  } finally {
    server.close();
    vi.unstubAllEnvs();
  }
}, 480000);
