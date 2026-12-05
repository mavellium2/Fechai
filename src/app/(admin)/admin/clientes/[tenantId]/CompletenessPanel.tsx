import Link from "next/link";
import type { Completeness } from "@/modules/client-profile/completeness";
import { ProfileProgress } from "./ProfileProgress";

/** O que ainda falta saber sobre o cliente. */
export function CompletenessPanel({ base, progress }: { base: string; progress: Completeness }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-white">Perfil preenchido</h3>
      <ProfileProgress percent={progress.percent} />
      <ul className="space-y-3">
        {progress.sections.filter((section) => section.missing.length).map((section) => (
          <li key={section.param} className="text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-white">{section.title}</span>
              <span className="text-xs text-white/55">{section.total - section.missing.length} de {section.total}</span>
              <Link href={`${base}?secao=${section.param}`} className="text-xs text-white/70 underline">Preencher</Link>
            </p>
            <p className="mt-1 text-white/60">Falta: {section.missing.join(", ")}.</p>
          </li>
        ))}
        {!progress.missing && <li className="text-sm text-white/70">Nada faltando.</li>}
      </ul>
    </section>
  );
}
