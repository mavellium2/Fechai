import { Card, CardTitle } from "@/components/ui/card";

export function Block({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="settings-surface min-w-0 p-5 lg:p-6">
      <CardTitle action={action}>{title}</CardTitle>
      {children}
    </Card>
  );
}

export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-white/55">{label}</dt>
          <dd className="break-words text-sm text-white">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Link solto de ação, com alvo de toque de 44px. */
export const textLink = "inline-flex min-h-11 items-center text-sm font-medium text-signal-ink hover:underline panel:text-signal";
