"use client";

import { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CADASTRO_AFILIADO } from "@/modules/affiliates/config";
import { useSecaoAtiva } from "./useSecaoAtiva";
import { useSobreClaro } from "./useTom";

/** `id` só em âncora da própria página: rota de verdade nunca acende no scrollspy. */
type NavLink = { href: string; id?: string; label: string };

const HOME_LINKS: NavLink[] = [
  { href: "#acoes", id: "acoes", label: "O que ele faz" },
  { href: "#crm", id: "crm", label: "CRM" },
  { href: "#como-funciona", id: "como-funciona", label: "Como funciona" },
  { href: "#planos", id: "planos", label: "Planos" },
  { href: "#faq", id: "faq", label: "Perguntas" },
  { href: "/afiliados", label: "Afiliados" },
];

// Seções da própria página de afiliados: as âncoras da home não existem lá.
const AFILIADOS_LINKS: NavLink[] = [
  { href: "#ganhos", id: "ganhos", label: "Ganhos" },
  { href: "#como-funciona", id: "como-funciona", label: "Como funciona" },
  { href: "#quando-indicar", id: "quando-indicar", label: "Quando indicar" },
  { href: "#faq", id: "faq", label: "Perguntas" },
  { href: "/", label: "O produto" },
];

// Páginas de texto (termos, privacidade) não têm seções: os links voltam para a home.
const FORA_DA_HOME: NavLink[] = HOME_LINKS.map((link) => (link.id ? { href: `/${link.href}`, label: link.label } : link));

const idsDe = (links: NavLink[]) => links.flatMap((link) => (link.id ? [link.id] : []));
const IDS = new Map([HOME_LINKS, AFILIADOS_LINKS, FORA_DA_HOME].map((links) => [links, idsDe(links)]));

const naPaginaDeAfiliados = (pathname: string | null) => Boolean(pathname?.startsWith("/afiliados"));

function linksDe(pathname: string | null) {
  if (naPaginaDeAfiliados(pathname)) return AFILIADOS_LINKS;
  return pathname === "/" ? HOME_LINKS : FORA_DA_HOME;
}

/** Quem se cadastra a partir da página de afiliados já entra no programa. */
function cadastroDe(pathname: string | null) {
  return naPaginaDeAfiliados(pathname)
    ? { href: CADASTRO_AFILIADO, curto: "Ser afiliado", longo: "Quero ser afiliado" }
    : { href: "/cadastro", curto: "Criar conta", longo: "Criar minha conta grátis" };
}

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-iris";

function Marca({ onClick }: { onClick?: () => void }) {
  return (
    <Link href="/" onClick={onClick} className={cn("rounded-control font-display text-xl font-bold tracking-tight", FOCO)}>
      fechai<span className="text-signal">.</span>
    </Link>
  );
}

/** Âncora da própria página usa `<a>` (rolagem nativa); rota usa `<Link>`. */
function ItemDoMenu({ link, ativo, className, onClick }: { link: NavLink; ativo: boolean; className: string; onClick?: () => void }) {
  const Tag = link.id ? "a" : Link;
  return (
    <Tag href={link.href} onClick={onClick} aria-current={ativo ? "true" : undefined} className={cn("rounded-control transition-colors", FOCO, className)}>
      {link.label}
    </Tag>
  );
}

/** Menu do site público. Na home ele acompanha a seção de trás: escuro à noite, claro de dia. */
export function Navbar() {
  const pathname = usePathname();
  const links = linksDe(pathname);
  const ativa = useSecaoAtiva(IDS.get(links)!, pathname);
  const claro = useSobreClaro(pathname);
  const cadastro = cadastroDe(pathname);
  const menu = useRef<HTMLDialogElement>(null);
  const fecha = () => menu.current?.close();

  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b backdrop-blur-md transition-colors duration-500",
        claro ? "border-ink/10 bg-paper/85 text-ink" : "border-white/10 bg-ink/85 text-white",
      )}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-4">
        <Marca />
        <nav aria-label="Principal" className="hidden items-center gap-8 lg:flex">
          {links.map((link) => {
            const ativo = Boolean(link.id) && link.id === ativa;
            return (
              <ItemDoMenu
                key={link.href}
                link={link}
                ativo={ativo}
                className={cn(
                  "text-sm font-medium",
                  claro ? "hover:text-ink" : "hover:text-white",
                  ativo ? "text-current" : claro ? "text-neutral" : "text-white/65",
                )}
              />
            );
          })}
        </nav>
        <div className="flex items-center gap-5">
          <Link href="/login" className={cn("hidden rounded-control text-sm font-medium lg:inline", FOCO)}>
            Entrar
          </Link>
          <ButtonLink
            href={cadastro.href}
            variant="outline"
            className={cn(
              "hidden transition-colors duration-500 lg:inline-flex",
              claro ? "border-ink/20 bg-transparent text-ink" : "border-white/30 bg-transparent text-white",
            )}
          >
            {cadastro.curto}
          </ButtonLink>
          <button
            type="button"
            aria-label="Abrir menu"
            onClick={() => menu.current?.showModal()}
            className={cn("-mr-2 flex size-11 items-center justify-center rounded-control lg:hidden", FOCO)}
          >
            <Menu size={22} aria-hidden />
          </button>
        </div>
      </div>

      <dialog
        ref={menu}
        aria-label="Menu"
        className="m-0 h-dvh max-h-none w-full max-w-none bg-ink p-0 text-white lg:hidden"
      >
        <div className="flex h-full flex-col px-4 pb-8">
          <div className="flex h-16 items-center justify-between">
            <Marca onClick={fecha} />
            <button
              type="button"
              aria-label="Fechar menu"
              onClick={fecha}
              className={cn("-mr-2 flex size-11 items-center justify-center rounded-control", FOCO)}
            >
              <X size={22} aria-hidden />
            </button>
          </div>
          <nav aria-label="Principal" className="mt-6 flex flex-col">
            {links.map((link) => (
              <ItemDoMenu
                key={link.href}
                link={link}
                ativo={Boolean(link.id) && link.id === ativa}
                onClick={fecha}
                className="rounded-none border-b border-white/10 py-4 font-display text-2xl font-semibold"
              />
            ))}
          </nav>
          <div className="mt-auto grid gap-3 pt-8">
            <ButtonLink href={cadastro.href} onClick={fecha} variant="cta" size="lg" className="text-ink">
              {cadastro.longo}
            </ButtonLink>
            <ButtonLink href="/login" onClick={fecha} variant="outline" size="lg" className="border-white/30 bg-transparent text-white">
              Entrar
            </ButtonLink>
          </div>
        </div>
      </dialog>
    </header>
  );
}
