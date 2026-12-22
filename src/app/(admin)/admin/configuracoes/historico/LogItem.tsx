"use client";

import { ChevronRight, Eye, LogIn, Pencil, Plus, ShieldAlert, ShieldBan, Trash2, Undo2, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { timeLabel } from "@/lib/format";
import type { LogRow } from "./LogList";

type LogItemProps = {
  row: LogRow;
  ipBlocked: boolean;
  pending: boolean;
  message: { ok: boolean; text: string } | null;
  onOpen: () => void;
  onBlock: () => void;
};

/** Só evento de acesso identifica pelo IP quem bate na porta; numa alteração, o IP é do próprio cliente. */
export function canBlockIp(row: LogRow, ipBlocked: boolean) {
  return Boolean(row.ip) && row.ip !== "desconhecido" && (row.kind === "auth" || row.kind === "access") && !ipBlocked;
}

/**
 * Um evento da linha do tempo. A linha inteira abre os detalhes; à vista ficam só
 * as ações que alguém procura com pressa: desfazer e, depois de uma falha ao
 * entrar, bloquear o endereço. Nos outros acessos, o bloqueio está nos detalhes.
 */
export function LogItem({ row, ipBlocked, pending, message, onOpen, onBlock }: LogItemProps) {
  const { icon: Icon, tone } = appearance(row);
  const canRevert = row.revertible && !row.revertedAt;
  const showBlock = isFailedLogin(row) && canBlockIp(row, ipBlocked);
  const target = row.targetLabel || row.leadLabel;
  const origin = [
    `${row.actorEmail ?? "Sistema"}${row.actorRole === "SUPERADMIN" ? " (admin)" : ""}`,
    row.tenantName,
    row.ip && `IP ${row.ip}`,
  ].filter(Boolean);

  return (
    <li className="relative flex gap-3 p-4 transition-colors first:rounded-t-surface last:rounded-b-surface hover:bg-white/5 @2xl:gap-4">
      <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-control ${tone}`}>
        <Icon size={16} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 wrap-anywhere text-sm font-medium leading-relaxed text-white">
            {row.label}
            {target && target !== row.actorEmail && <span className="font-normal text-white/70"> · {target}</span>}
          </p>
          <time dateTime={row.createdAt} className="shrink-0 text-sm leading-relaxed tabular-nums text-white/70">
            {timeLabel(new Date(row.createdAt))}
          </time>
        </div>
        <p className="wrap-anywhere text-sm leading-relaxed text-white/60">{origin.join(" · ")}</p>

        {(row.impersonated || row.revertedAt || ipBlocked) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {row.impersonated && <Badge>Como cliente</Badge>}
            {row.revertedAt && <Badge>Desfeito</Badge>}
            {ipBlocked && <Badge tone="danger">IP bloqueado</Badge>}
          </div>
        )}

        {(canRevert || showBlock) && (
          // Acima da área clicável da linha.
          <div className="relative z-10 mt-3 flex w-fit flex-wrap gap-2">
            {canRevert && (
              <Button size="sm" variant="outline" disabled={pending} onClick={onOpen}>
                <Undo2 size={14} aria-hidden />
                Ver e desfazer
              </Button>
            )}
            {showBlock && (
              <Button size="sm" variant="outline" disabled={pending} onClick={onBlock}>
                <ShieldBan size={14} aria-hidden />
                Bloquear IP
              </Button>
            )}
          </div>
        )}

        {message && (
          <p role="alert" className={`mt-2 text-sm ${message.ok ? "text-white/80" : "text-danger"}`}>{message.text}</p>
        )}
      </div>

      <button
        type="button"
        onClick={onOpen}
        aria-label={`Ver detalhes de: ${row.label}`}
        className="flex h-6 shrink-0 items-center text-white/60 after:absolute after:inset-0 after:rounded-surface focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-iris"
      >
        <ChevronRight size={16} aria-hidden />
      </button>
    </li>
  );
}

function isFailedLogin(row: LogRow) {
  return row.event === "auth.login_failed";
}

/** Ícone e cor por tipo. O título diz o que aconteceu; isto só ajuda a varrer a lista. */
function appearance(row: LogRow): { icon: LucideIcon; tone: string } {
  if (isFailedLogin(row)) return { icon: ShieldAlert, tone: "bg-danger/10 text-danger" };
  switch (row.kind) {
    case "delete": return { icon: Trash2, tone: "bg-danger/10 text-danger" };
    case "create": return { icon: Plus, tone: "bg-success/15 text-ink panel:text-success" };
    case "update": return { icon: Pencil, tone: "bg-iris/10 text-iris panel:bg-iris/25 panel:text-white" };
    case "access": return { icon: Eye, tone: "bg-warn/15 text-ink panel:text-warn" };
    default: return { icon: LogIn, tone: "bg-ink/5 text-white/70 panel:bg-white/10" };
  }
}
