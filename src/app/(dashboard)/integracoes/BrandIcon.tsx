import { siApple, siGooglecalendar, siInstagram, siMeta, siWhatsapp, type SimpleIcon } from "simple-icons";

const BRANDS = {
  whatsapp: { icon: siWhatsapp },
  meta: { icon: siMeta },
  instagram: { icon: siInstagram },
  googleCalendar: { icon: siGooglecalendar },
  // Preto sobre painel escuro não aparece: a maçã usa a cor do texto.
  apple: { icon: siApple, color: "currentColor" },
} satisfies Record<string, { icon: SimpleIcon; color?: string }>;

/** Logotipo oficial da marca (Simple Icons), na cor da marca. */
export function BrandIcon({ brand, size = 22 }: { brand: keyof typeof BRANDS; size?: number }) {
  const entry: { icon: SimpleIcon; color?: string } = BRANDS[brand];
  return (
    <svg role="img" aria-label={entry.icon.title} viewBox="0 0 24 24" width={size} height={size} fill={entry.color ?? `#${entry.icon.hex}`} className="text-white">
      <path d={entry.icon.path} />
    </svg>
  );
}
