"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { addWhatsappNumber } from "./actions";

/** Abre a próxima posição livre da unidade; a página recarrega e o cartão novo gera o código. */
export function AddWhatsappNumber({ unitId }: { unitId?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await addWhatsappNumber(unitId);
            if (!res.ok) {
              setError(res.error ?? "Não foi possível adicionar o número.");
              return;
            }
            setError(null);
            router.refresh();
          })
        }
      >
        <Plus className="size-4" aria-hidden /> {pending ? "Adicionando…" : "Adicionar número"}
      </Button>
      {error && <Alert tone="warn">{error}</Alert>}
    </div>
  );
}
