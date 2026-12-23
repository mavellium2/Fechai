import { LogOut, ShieldAlert } from "lucide-react";
import { stopImpersonation } from "@/app/(admin)/security-actions";

/** Aviso discreto no topo do painel enquanto o suporte está dentro da conta de um cliente. */
export function SupportBanner({ email }: { email: string }) {
  return (
    <div role="status" className="fixed bottom-4 right-4 z-40 flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border border-signal/40 bg-paper py-1 pl-3 pr-1 shadow-lg panel:bg-ink">
      <p className="flex min-w-0 items-center gap-2 text-xs text-ink panel:text-white/85">
        <ShieldAlert size={14} aria-hidden className="shrink-0 text-signal-ink panel:text-signal" />
        <span className="min-w-0 truncate">
          <span className="font-medium">Suporte</span>
          <span className="mx-1.5 opacity-40" aria-hidden>·</span>
          <span className="hidden max-w-[16ch] truncate align-bottom sm:inline-block" title={email}>{email}</span>
        </span>
      </p>
      <form action={stopImpersonation} className="shrink-0">
        <button
          type="submit" aria-label="Encerrar acesso de suporte"
          className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-ink transition-colors hover:bg-signal/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal panel:text-white/85"
        >
          <LogOut size={13} aria-hidden />
          Encerrar
        </button>
      </form>
    </div>
  );
}
