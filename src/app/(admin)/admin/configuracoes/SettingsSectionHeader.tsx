import type { ReactNode } from "react";

/** Título de uma seção. O `h1` da página ("Configurações") fica no layout. */
export function SettingsSectionHeader({ title, description, aside }: {
  title: string;
  description: string;
  aside?: ReactNode;
}) {
  return (
    <header className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-xl font-semibold text-white">{title}</h2>
        {aside && <span className="text-sm tabular-nums text-white/60">{aside}</span>}
      </div>
      <p className="max-w-prose text-sm leading-relaxed text-white/70">{description}</p>
    </header>
  );
}
