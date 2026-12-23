import { describe, expect, it } from "vitest";
import { parseVideoUrl } from "@/modules/integrations/video";

describe("link do vídeo de tutorial", () => {
  it("YouTube em qualquer formato vira embed sem cookies", () => {
    for (const url of ["https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "https://youtube.com/shorts/dQw4w9WgXcQ"]) {
      expect(parseVideoUrl(url)).toEqual({ kind: "embed", src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" });
    }
  });

  it("Vimeo e Bunny viram embed", () => {
    expect(parseVideoUrl("https://vimeo.com/123456789")).toEqual({ kind: "embed", src: "https://player.vimeo.com/video/123456789" });
    expect(parseVideoUrl("https://iframe.mediadelivery.net/embed/1/abc")).toEqual({ kind: "embed", src: "https://iframe.mediadelivery.net/embed/1/abc" });
  });

  it("arquivo de vídeo toca no player do navegador", () => {
    expect(parseVideoUrl("https://cdn.exemplo.com/tutorial.mp4")).toEqual({ kind: "file", src: "https://cdn.exemplo.com/tutorial.mp4" });
  });

  it("outro endereço https abre em link; vazio, inválido ou http não mostram nada", () => {
    expect(parseVideoUrl("https://exemplo.com/video")).toMatchObject({ kind: "link" });
    expect(parseVideoUrl("")).toBeNull();
    expect(parseVideoUrl(null)).toBeNull();
    expect(parseVideoUrl("não é link")).toBeNull();
    expect(parseVideoUrl("http://youtu.be/dQw4w9WgXcQ")).toBeNull();
  });
});
