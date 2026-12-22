import { useEffect, useState } from "react";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";
import { loadBroadcastTemplates } from "./prepare-actions";

/** Mensagens aprovadas pela Meta: carrega uma vez ao abrir e de novo quando a pessoa pede. */
export function useBroadcastTemplates({ onOpen, onLoaded }: {
  /** Roda uma vez, junto da primeira carga. */
  onOpen: () => void;
  onLoaded: (templates: BroadcastTemplate[]) => void;
}) {
  const [templates, setTemplates] = useState<BroadcastTemplate[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function reload() {
    setLoading(true);
    setError("");
    try {
      const result = await loadBroadcastTemplates();
      if (!result.ok) setError(result.error);
      else {
        setTemplates(result.templates);
        onLoaded(result.templates);
      }
    } catch {
      setError("Não foi possível carregar as mensagens aprovadas.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      void reload();
      onOpen();
    }, 0);
    return () => clearTimeout(timer);
    // Carrega uma vez ao abrir; "Atualizar lista" refaz depois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { templates, error, loading, reload };
}
