import { Building2, Globe, Stethoscope } from "lucide-react";
import type { GuideId } from "@/modules/integrations/guides";
import { BrandIcon } from "../BrandIcon";

/** Ícone de cada integração: logotipo oficial quando existe, genérico quando não. */
export function GuideIcon({ id, size = 22 }: { id: GuideId; size?: number }) {
  switch (id) {
    case "whatsapp": return <BrandIcon brand="whatsapp" size={size} />;
    case "whatsapp-oficial": return <BrandIcon brand="meta" size={size} />;
    case "instagram": return <BrandIcon brand="instagram" size={size} />;
    case "google": return <BrandIcon brand="googleCalendar" size={size} />;
    case "icloud": return <BrandIcon brand="apple" size={size} />;
    case "widget": return <Globe size={size} aria-hidden className="text-iris" />;
    case "clinicorp": return <Stethoscope size={size} aria-hidden className="text-white/60" />;
    case "bitrix24": return <Building2 size={size} aria-hidden className="text-white/60" />;
  }
}
