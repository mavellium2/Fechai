import type { Metadata } from "next";
import Link from "next/link";
import { FadeIn } from "@/components/ui/FadeIn";
import { Palco } from "./_components/palco/Palco";

/**
 * As telas de auth são client components, que não podem exportar `metadata` —
 * por isso o title/description delas vive aqui, no layout (server component).
 * Ficam indexáveis de propósito: "criar conta fechai" é consulta de marca.
 */
export const metadata: Metadata = {
  title: "Criar conta ou entrar",
  description:
    "Crie sua conta no fechai e coloque um agente de IA para atender o WhatsApp do seu negócio. Plano grátis, sem cartão de crédito.",
  alternates: { canonical: "/cadastro" },
};

/**
 * Tela de conversão: sem navegação completa, um único caminho (completar o form).
 * Desktop: split — form à esquerda (paper), cenas do produto em blocos à direita (ink).
 * Mobile: só o form, com o wordmark no topo.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  // O bloqueio de quem já tem sessão mora no layout de `(guest)`: /login,
  // /cadastro e /esqueci-senha redirecionam, mas /redefinir-senha não pode —
  // o link do e-mail costuma ser aberto com a sessão antiga ainda de pé.
  return (
    <div className="grid min-h-screen bg-paper lg:grid-cols-[1fr_1.05fr]">
      {/* Coluna do formulário */}
      <div className="flex flex-col px-4 py-8 sm:px-10">
        <Link href="/" className="font-display w-fit text-lg font-bold text-ink">
          fechai<span className="text-signal">.</span>
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          {/* `max-w-md` (e não `sm`): o cadastro virou um wizard com pares de
              campos lado a lado — em 384px eles ficavam espremidos demais. */}
          <FadeIn className="w-full max-w-md">{children}</FadeIn>
        </div>
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-neutral">
          atendimento com ia · 24/7
        </p>
      </div>

      <Palco />
    </div>
  );
}
