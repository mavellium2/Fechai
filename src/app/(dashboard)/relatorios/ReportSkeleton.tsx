export function ReportSkeleton() {
  return <div role="status" className="@container space-y-4 motion-safe:animate-pulse">
    <p className="text-sm text-neutral panel:text-white/70">Carregando indicadores…</p>
    <div className="grid gap-3 @min-[20rem]:grid-cols-2 @min-[64rem]:grid-cols-4">
      {[1, 2, 3, 4].map(id => <div key={id} className="h-36 rounded-surface bg-ink/5 panel:bg-white/5" />)}
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      {[1, 2].map(id => <div key={id} className="h-72 rounded-surface bg-ink/5 panel:bg-white/5" />)}
    </div>
  </div>;
}
