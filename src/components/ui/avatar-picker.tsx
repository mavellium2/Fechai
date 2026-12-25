"use client";

import { useRef } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSaveFeedback } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

type Result = { ok: boolean; error?: string; info?: string; code?: "validation" | "auth" | "forbidden" | "network" | "server" };

const SIDE = 512;
const MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;

/** Recorta o centro em quadrado e reduz no navegador: o envio fica leve com qualquer foto de celular. */
async function squarePhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const crop = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(SIDE, crop);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.drawImage(image, (image.width - crop) / 2, (image.height - crop) / 2, crop, crop, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob"))), "image/webp", 0.85),
  );
}

/** Foto redonda que troca ao clicar. Usada na própria conta e nas pessoas dos clientes (admin). */
export function AvatarPicker({ url, initials, upload, remove, className }: {
  url: string | null;
  initials: string;
  upload: (data: FormData) => Promise<Result>;
  remove: () => Promise<Result>;
  /** Tamanho e posição do círculo; o padrão é o da tela Perfil. */
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const photo = useSaveFeedback({ entity: "foto", gender: "f", action: "update" });

  function send(file: File) {
    void photo.run(async () => {
      if (file.size > MAX_ORIGINAL_BYTES) return { ok: false, code: "validation", error: "A imagem passa de 10 MB." };
      let blob: Blob;
      try {
        blob = await squarePhoto(file);
      } catch {
        return { ok: false, code: "validation", error: "Não foi possível ler essa imagem. Use JPG, PNG ou WebP." };
      }
      const data = new FormData();
      data.set("photo", blob, "foto");
      return upload(data);
    });
  }

  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={photo.saving}
        aria-label={url ? "Trocar foto de perfil" : "Adicionar foto de perfil"}
        className={cn("group relative h-20 w-20 cursor-pointer overflow-hidden rounded-full bg-iris-solid shadow-md focus-visible:ring-2 focus-visible:ring-iris focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60", className)}
      >
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="h-full w-full object-cover" />
        ) : (
          <span aria-hidden className="font-display flex h-full w-full items-center justify-center text-2xl font-semibold text-paper">
            {initials}
          </span>
        )}
        <span
          aria-hidden
          className="absolute inset-0 flex items-center justify-center bg-ink/55 text-paper opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          <Camera size={22} />
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Limpa o campo para dar para escolher o mesmo arquivo de novo.
          event.target.value = "";
          if (file) send(file);
        }}
      />
      {url && (
        <Button type="button" variant="ghost" size="sm" disabled={photo.saving} onClick={() => void photo.run(remove)}>
          Remover
        </Button>
      )}
    </div>
  );
}
