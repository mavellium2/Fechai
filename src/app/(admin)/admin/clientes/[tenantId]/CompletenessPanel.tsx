import Link from "next/link";
import type { Completeness } from "@/modules/client-profile/completeness";
import { ProfileProgress } from "./ProfileProgress";

/** O que ainda falta saber sobre o cliente. */
export function CompletenessPanel({ base, progress }: { base: string; progress: Completeness }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-fg">Perfil preenchido</h3>
      <ProfileProgress percent={progress.percent} />
      <ul className="space-y-3">
        {progress.sections.filter((section) => section.missing.length).map((section) => (
          <li key={section.param} className="text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-fg">{section.title}</span>
              <span className="text-xs text-muted">{section.total - section.missing.length} de {section.total}</span>
              <Link href={`${base}?secao=${section.param}`} className="text-xs text-muted underline">Preencher</Link>
            </p>
            <p className="mt-1 text-muted">Falta: {section.missing.join(", ")}.</p>
          </li>
        ))}
        {!progress.missing && <li className="text-sm text-muted">Nada faltando.</li>}
      </ul>
    </section>
  );
}
