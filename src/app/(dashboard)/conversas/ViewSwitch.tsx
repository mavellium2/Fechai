import Link from "next/link";

/** "Lista | Fila": as duas formas de olhar as conversas. */
export function ViewSwitch({ active }: { active: "lista" | "fila" }) {
  const item = (key: "lista" | "fila", href: string, label: string) => (
    <Link href={href} aria-current={active === key ? "page" : undefined}
      className="rounded-md px-3 py-1.5 text-sm font-medium text-neutral aria-[current=page]:bg-signal/10 aria-[current=page]:text-signal panel:text-white/60">
      {label}
    </Link>
  );
  return (
    <nav aria-label="Forma de ver as conversas" className="inline-flex gap-1 rounded-lg border border-ink/10 p-1 panel:border-white/10">
      {item("lista", "/conversas", "Lista")}
      {item("fila", "/conversas/fila", "Fila")}
    </nav>
  );
}
