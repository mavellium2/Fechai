import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Blocos visuais desta área. Ela fica fora do painel, sempre em fundo claro. */
export function SecurityCard({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section data-ph-no-capture className={cn("ph-no-capture ph-no-record rounded-surface border border-ink/10 bg-white p-4 sm:p-6", className)}>
      {children}
    </section>
  );
}

export function SectionHeading({ icon, tone = "iris", title, badge, children }: {
  icon: ReactNode;
  tone?: "iris" | "success" | "warn";
  title: string;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  const box = { iris: "bg-iris/10 text-iris", success: "bg-success/15 text-ink", warn: "bg-warn/15 text-ink" }[tone];
  return (
    <div className="flex items-start gap-4">
      <span aria-hidden className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-control", box)}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
          {badge}
        </div>
        {children && <div className="mt-1 text-sm leading-relaxed text-neutral">{children}</div>}
      </div>
    </div>
  );
}

export function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-iris/10 text-sm font-semibold text-iris">{number}</span>
      <div className="min-w-0 flex-1 pt-1">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <div className="mt-1 text-sm leading-relaxed text-neutral">{children}</div>
      </div>
    </li>
  );
}
