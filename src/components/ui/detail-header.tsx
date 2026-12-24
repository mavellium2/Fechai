import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { actionFocus, actionText } from "./action";

/** Cabeçalho de uma tela aberta a partir de uma lista: voltar, nome do item, descrição e ação. */
export function DetailHeader({ back, title, badges, description, descriptionTitle, actions }: {
  back: { href: string; label: string };
  title: string; badges?: ReactNode; description: ReactNode;
  /** Texto inteiro no `title`, para descrição que pode ser cortada em duas linhas. */
  descriptionTitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="space-y-2">
      <Link href={back.href} className={cn("inline-flex items-center gap-1.5 rounded-control py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2", actionText, actionFocus)}><ArrowLeft size={16} aria-hidden />{back.label}</Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-[1_1_20rem]">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words font-display text-2xl font-semibold leading-tight text-ink panel:text-white">{title}</h1>
            {badges}
          </div>
          <p title={descriptionTitle} className="mt-1 line-clamp-2 max-w-prose text-sm text-neutral panel:text-white/65">{description}</p>
        </div>
        {actions}
      </div>
    </header>
  );
}
