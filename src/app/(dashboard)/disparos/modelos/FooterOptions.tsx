import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TEMPLATE_LIMITS } from "@/modules/whatsapp/template-draft";
import type { TemplateHeader } from "./HeaderField";
import { OptionalField } from "./OptionalField";
import { OPT_OUT } from "./template-editor-rules";

/** Rodapé e os botões que acrescentam as partes opcionais da mensagem. */
export function FooterOptions({ id, footer, onFooter, showFooter, onShowFooter, header, marketing, error, pending }: {
  id: string;
  footer: string;
  onFooter: (footer: string) => void;
  showFooter: boolean;
  onShowFooter: (show: boolean) => void;
  header: TemplateHeader;
  /** Promoção: sugere dizer como parar de receber. */
  marketing: boolean;
  error?: string;
  pending: boolean;
}) {
  return (
    <>
      {showFooter ? (
        <OptionalField
          id={id}
          label="Rodapé"
          onRemove={() => {
            onShowFooter(false);
            onFooter("");
          }}
          error={error}
        >
          <Input
            id={id}
            value={footer}
            maxLength={TEMPLATE_LIMITS.footer}
            onChange={(e) => onFooter(e.target.value)}
            placeholder={OPT_OUT}
            disabled={pending}
          />
        </OptionalField>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {!header.showHeader && (
          <Button type="button" size="sm" variant="ghost" onClick={() => header.setShowHeader(true)}>
            <Plus size={14} aria-hidden />
            Título, imagem, vídeo ou documento
          </Button>
        )}
        {!showFooter && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onShowFooter(true)}>
            <Plus size={14} aria-hidden />
            Rodapé
          </Button>
        )}
        {marketing && !footer && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              onShowFooter(true);
              onFooter(OPT_OUT);
            }}
          >
            Adicionar “{OPT_OUT}”
          </Button>
        )}
      </div>
      {marketing && !footer && (
        <p className="text-xs text-white/55">
          Em promoções, dizer como parar de receber reduz denúncias do seu número.
        </p>
      )}
    </>
  );
}
