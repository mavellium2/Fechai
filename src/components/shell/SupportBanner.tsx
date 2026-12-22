import { ArrowLeft, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { stopImpersonation } from "@/app/(admin)/security-actions";

/** Aviso fixo no topo do painel enquanto o suporte está dentro da conta de um cliente. */
export function SupportBanner({ email }: { email: string }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border border-signal/30 bg-signal/10 px-4 py-3 md:px-5">
      <p className="flex min-w-0 items-center gap-2 text-xs leading-relaxed text-ink panel:text-white/85">
        <Eye size={16} aria-hidden className="shrink-0 text-signal-ink panel:text-signal" />
        <span className="min-w-0">Acesso de suporte como <span className="break-all font-semibold">{email}</span></span>
      </p>
      <form action={stopImpersonation}>
        <Button variant="action" size="sm" type="submit"><ArrowLeft size={16} aria-hidden />Encerrar acesso</Button>
      </form>
    </div>
  );
}
