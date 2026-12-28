import { Button } from "@/components/ui/button";

/** Conta suspensa: bloqueia o app e orienta a contatar o suporte. */
export function SuspendedAccount({ signOutAction }: { signOutAction: () => Promise<void> }) {
  return (
    <div data-surface="dark" className="flex min-h-screen items-center justify-center bg-overlay px-4">
      <div className="max-w-md rounded-surface border border-danger/40 bg-soft p-8 text-center">
        <h1 className="font-display text-xl font-semibold text-fg">Conta suspensa</h1>
        <p className="mt-2 text-sm text-muted">
          Sua conta está temporariamente suspensa. Fale com o suporte para reativá-la.
        </p>
        <form action={signOutAction} className="mt-6">
          <Button variant="outline" size="sm" type="submit">Sair</Button>
        </form>
      </div>
    </div>
  );
}
