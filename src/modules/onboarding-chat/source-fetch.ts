/**
 * Busca o site que o cliente informou. O endereço é dele, mas quem faz a
 * requisição é o servidor: sem trava, um link apontaria para a rede interna
 * (SSRF). Por isso o IP é conferido no próprio `lookup` da conexão (resolver
 * antes e conectar depois deixaria o DNS trocar a resposta no meio), e cada
 * redirecionamento passa por tudo de novo.
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { SourceError } from "./source-error";

export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;
const TYPES = ["text/html", "application/xhtml+xml", "text/plain"];

const BLOCKED = "Esse endereço não pode ser lido. Envie o link público do site.";
const UNREACHABLE = "Não consegui abrir esse site. Confira o link, mande um arquivo ou me conte no chat.";

const blockedV4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
  ["168.63.129.16", 32], // serviço interno do Azure, em faixa pública
] as const) blockedV4.addSubnet(network, prefix, "ipv4");

/** Em IPv6 a lista é de permissão: só unicast global, sem túneis que embutem IPv4. */
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const tunnelV6 = new BlockList();
for (const [network, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  tunnelV6.addSubnet(network, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blockedV4.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !tunnelV6.check(address, "ipv6");
  return false;
}

/** Aceita só http/https, porta padrão, sem usuário e senha, e nunca IP interno. */
export function parsePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new SourceError("Esse link não parece válido.");
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.port) {
    throw new SourceError(BLOCKED);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) ? !isPublicAddress(host) : !host.includes(".") || /\.(local|localhost|internal)\.?$/i.test(host)) {
    throw new SourceError(BLOCKED);
  }
  return url;
}

const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, found) => {
    const addresses = found as LookupAddress[];
    if (error) return callback(error, "", 4);
    // Um IP interno entre as respostas já basta para recusar o nome.
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) return callback(new SourceError(BLOCKED), "", 4);
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export type Hop = { status: number; headers: IncomingMessage["headers"]; body: Readable };
export type Transport = (url: URL, signal: AbortSignal) => Promise<Hop>;

const request: Transport = (url, signal) =>
  new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    client
      .get(
        url,
        {
          signal,
          lookup: guardedLookup,
          // Sem pool: conexão reaproveitada não passaria pelo `lookup`.
          agent: false,
          headers: { "User-Agent": "FechaiOnboarding/1.0", Accept: TYPES.join(","), "Accept-Encoding": "identity" },
        },
        (res) => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: res }),
      )
      .on("error", reject);
  });

const DECOMPRESS: Record<string, () => NodeJS.ReadWriteStream> = { gzip: createGunzip, deflate: createInflate, br: createBrotliDecompress };

/** O teto vale para o conteúdo já descomprimido. */
async function readLimited({ body, headers }: Hop): Promise<Buffer> {
  const decompress = DECOMPRESS[String(headers["content-encoding"] ?? "")]?.();
  if (decompress) body.on("error", (error) => (decompress as unknown as Readable).destroy(error));
  const stream = (decompress ? body.pipe(decompress) : body) as AsyncIterable<Buffer>;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_PAGE_BYTES) throw new SourceError("Essa página é grande demais para eu ler.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function decode(data: Buffer, contentType: string): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /charset=["']?([\w-]+)/i.exec(data.subarray(0, 2048).toString("latin1"))?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(data);
  } catch {
    return new TextDecoder().decode(data);
  }
}

/** O conteúdo da página (HTML ou texto). `transport` existe para os testes. */
export async function fetchSite(raw: string, transport: Transport = request): Promise<{ url: URL; html: string }> {
  let url = parsePublicUrl(raw);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await transport(url, signal);
      try {
        if (res.status >= 300 && res.status < 400 && res.headers.location) {
          url = parsePublicUrl(new URL(res.headers.location, url).href);
          continue;
        }
        if (res.status !== 200) throw new SourceError(UNREACHABLE);
        const contentType = String(res.headers["content-type"] ?? "");
        if (!TYPES.includes(contentType.split(";")[0]!.trim().toLowerCase())) {
          throw new SourceError("Esse link não é uma página de site. Se for um PDF ou imagem, baixe e envie o arquivo.");
        }
        return { url, html: decode(await readLimited(res), contentType) };
      } finally {
        res.body.destroy();
      }
    }
    throw new SourceError(UNREACHABLE);
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw new SourceError(UNREACHABLE);
  }
}
