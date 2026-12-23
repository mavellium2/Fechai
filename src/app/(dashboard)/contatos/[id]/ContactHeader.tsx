import { CalendarClock, CalendarX, CircleDollarSign, Clock, Phone, Sprout, UserRound, Megaphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { formatBRLWhole, initials, phoneLabel } from "@/lib/format";
import type { Mood } from "@/modules/contacts/overview";
import { cn } from "@/lib/utils";

const ICONS = { soon: CalendarClock, away: Clock, missed: CalendarX, money: CircleDollarSign, new: Sprout };
const STRIP = { good: "bg-success/15", warn: "bg-warn/15", bad: "bg-danger/15" };
const ICON_TONE = { good: "text-success", warn: "text-warn", bad: "text-danger" };
const STATUS = { good: { label: "Em dia", tone: "success" }, warn: { label: "Pede atenção", tone: "warn" }, bad: { label: "Pede ação", tone: "danger" } } as const;
const RING = { good: "ring-success", warn: "ring-warn", bad: "ring-danger" };

/**
 * Quem é, como falar e o único aviso mais importante. `warnings` já vem na
 * ordem de prioridade; `tracked` diz se há histórico para chamar de "em dia".
 */
export function ContactHeader({ name, phone, owner, origin, warnings, tracked, badges, actions, value }: {
  name: string; phone: string; owner: string | null; origin: string; warnings: Mood[]; tracked: boolean;
  badges: React.ReactNode; actions: React.ReactNode;
  value: { approvedCents: number; openCents: number };
}) {
  const level = warnings.some((item) => item.level === "bad") ? "bad" : warnings.some((item) => item.level === "warn") ? "warn" : "good";
  const status = warnings.length || tracked ? STATUS[level] : null;
  const [first, ...others] = warnings;

  return (
    <Card className="settings-surface min-w-0 p-0">
      <div className="flex flex-wrap items-center gap-4 p-5 lg:p-6">
        <span aria-hidden className={cn("flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-iris font-display text-xl font-semibold text-white",
          status && ["ring-4", RING[level]])}>
          {initials(name) || "?"}
        </span>
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words font-display text-2xl font-semibold text-white">{name}</h1>
            {status && <Badge tone={status.tone}>{status.label}</Badge>}
            {badges}
          </div>
          <ul className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-white/70">
            <li className="flex items-center gap-2">
              <Phone size={14} aria-hidden /><span className="tabular-nums">{phoneLabel(phone, name)}</span>
              {!phone.startsWith("ig:") && <CopyButton value={phone} label="Copiar" variant="ghost" />}
            </li>
            <li className="flex items-center gap-2"><UserRound size={14} aria-hidden />{owner ? `Responsável: ${owner}` : "Sem responsável"}</li>
            <li className="flex items-center gap-2"><Megaphone size={14} aria-hidden />Como conheceu: {origin}</li>
            {(value.approvedCents > 0 || value.openCents > 0) && (
              <li className="rounded-full bg-success/15 px-3 py-1 tabular-nums text-white">
                <strong className="font-semibold">Já aprovou {formatBRLWhole(value.approvedCents)}</strong>
                {value.openCents > 0 && <span className="text-white/70"> · {formatBRLWhole(value.openCents)} em aberto</span>}
              </li>
            )}
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>

      {first && (
        <div className={cn("border-t border-ink/10 px-5 py-3 panel:border-white/10 lg:px-6", STRIP[first.level])}>
          <Warning mood={first} />
          {others.length > 0 && (
            <details>
              <summary className="flex min-h-11 w-fit cursor-pointer items-center text-sm font-medium text-white underline underline-offset-4">
                +{others.length} aviso{others.length === 1 ? "" : "s"}
              </summary>
              <ul className="space-y-3 pb-1">{others.map((mood) => <li key={mood.key}><Warning mood={mood} /></li>)}</ul>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}

function Warning({ mood }: { mood: Mood }) {
  const Icon = ICONS[mood.key];
  return (
    <div className="flex items-start gap-3">
      <Icon size={20} aria-hidden className={cn("mt-0.5 shrink-0", ICON_TONE[mood.level])} />
      <p className="min-w-0 text-sm text-white"><strong className="font-semibold">{mood.title}</strong> · {mood.detail}</p>
    </div>
  );
}
