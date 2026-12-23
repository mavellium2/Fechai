import { PlayCircle } from "lucide-react";
import { parseVideoUrl } from "@/modules/integrations/video";

/**
 * Tutorial em vídeo da integração. Sem `url`, não renderiza nada: basta preencher
 * `videoUrl` em `src/modules/integrations/guides.ts` para o vídeo aparecer na
 * página, recolhido até a pessoa abrir. Também serve em qualquer outra tela:
 * `<IntegrationVideo url="https://youtu.be/..." title="Como conectar" />`.
 */
export function IntegrationVideo({ url, title = "Assistir ao tutorial" }: { url?: string | null; title?: string }) {
  const video = parseVideoUrl(url);
  if (!video) return null;

  if (video.kind === "link") {
    return (
      <a
        href={video.src}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-3 text-sm font-medium text-white transition-colors hover:border-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
      >
        <PlayCircle size={20} aria-hidden className="text-iris" />
        {title}
      </a>
    );
  }

  return (
    <details className="group rounded-2xl border border-white/10 bg-white/[0.03]">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-5 py-3 text-sm font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris [&::-webkit-details-marker]:hidden">
        <PlayCircle size={20} aria-hidden className="text-iris" />
        {title}
      </summary>
      <div className="px-5 pb-5">
        <div className="aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
          {video.kind === "embed" ? (
            <iframe
              src={video.src}
              title={title}
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="size-full"
            />
          ) : (
            <video src={video.src} controls preload="metadata" className="size-full" />
          )}
        </div>
      </div>
    </details>
  );
}
