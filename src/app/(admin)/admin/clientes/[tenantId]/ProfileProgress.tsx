/** Barra de quanto do perfil está preenchido. */
export function ProfileProgress({ percent }: { percent: number }) {
  return (
    <span className="flex items-center gap-3">
      <span aria-hidden className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-white/10">
        <span className="block h-full rounded-full bg-iris" style={{ width: `${percent}%` }} />
      </span>
      <span className="shrink-0 text-sm font-medium tabular-nums text-white">{percent}%<span className="sr-only"> do perfil preenchido</span></span>
    </span>
  );
}
