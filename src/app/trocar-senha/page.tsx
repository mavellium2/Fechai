import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { ToastProvider } from "@/components/ui/toast";
import { UnsavedChangesProvider } from "@/components/ui/unsaved-changes";
import { PasswordForm } from "../(dashboard)/configuracoes/PasswordForm";

export const metadata: Metadata = { title: "Criar sua senha", robots: { index: false, follow: false } };

async function signOutAction() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

/**
 * Primeiro acesso de quem foi criado com senha temporária. Fica fora do grupo
 * `(dashboard)`, cujo layout manda para cá: dentro dele seria um laço.
 */
export default async function TrocarSenhaPage() {
  const { session, tenantId } = await requireTenant();
  const user = await prisma.user.findUnique({ where: { id: session.user.id, tenantId }, select: { mustChangePassword: true } });
  if (!user?.mustChangePassword || session.user.impersonating) redirect("/inicio");

  return (
    <main data-surface="dark" className="flex min-h-screen items-center justify-center bg-ink px-4 py-8">
      <div className="w-full max-w-md rounded-surface border border-white/10 bg-white/5 p-6 sm:p-8">
        <h1 className="font-display text-xl font-semibold text-white">Crie sua senha</h1>
        <p className="mb-6 mt-2 text-sm text-white/65">
          Você entrou com uma senha temporária. Escolha a sua para continuar; depois é só entrar de novo com ela.
        </p>
        <UnsavedChangesProvider>
          <ToastProvider>
            <PasswordForm currentLabel="Senha temporária" />
          </ToastProvider>
        </UnsavedChangesProvider>
        <form action={signOutAction} className="mt-4">
          <Button type="submit" size="sm" variant="ghost">Sair</Button>
        </form>
      </div>
    </main>
  );
}
