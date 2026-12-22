/**
 * Tutorial em vídeo de uma integração. Aceita o link como a pessoa copia dele:
 * YouTube, Vimeo, Bunny Stream ou um arquivo de vídeo. O que não for reconhecido
 * vira link para abrir em outra aba. Função pura, sem rede.
 */
export type VideoSource =
  | { kind: "embed"; src: string }
  | { kind: "file"; src: string }
  | { kind: "link"; src: string };

export function parseVideoUrl(raw: string | null | undefined): VideoSource | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\./, "");

  if (host === "youtu.be") {
    const id = url.pathname.slice(1).split("/")[0];
    if (/^[\w-]{6,20}$/.test(id)) return { kind: "embed", src: `https://www.youtube-nocookie.com/embed/${id}` };
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
    const id = url.searchParams.get("v") ?? url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{6,20})/)?.[1];
    if (id && /^[\w-]{6,20}$/.test(id)) return { kind: "embed", src: `https://www.youtube-nocookie.com/embed/${id}` };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = url.pathname.match(/(\d{6,})/)?.[1];
    if (id) return { kind: "embed", src: `https://player.vimeo.com/video/${id}` };
  }
  // Bunny Stream: o link de embed já vem pronto (iframe.mediadelivery.net/embed/...).
  if (host === "iframe.mediadelivery.net" && url.pathname.startsWith("/embed/")) {
    return { kind: "embed", src: `https://${host}${url.pathname}` };
  }
  if (/\.(mp4|webm)$/i.test(url.pathname)) return { kind: "file", src: url.toString() };
  return { kind: "link", src: url.toString() };
}
