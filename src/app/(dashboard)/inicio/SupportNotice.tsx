import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { dateLabel, timeLabel } from "@/lib/format";
import { PANEL_TICKET, SUPPORT_HISTORY_PATH, type latestSupportNotice } from "@/modules/audit/support-notice";

type Notice = NonNullable<Awaited<ReturnType<typeof latestSupportNotice>>>;

/** Mostra ao Dono quando o suporte entrou na conta pela última vez. */
export function SupportNotice({ notice }: { notice: Notice }) {
  return (
    <Alert title="Último acesso do Suporte Mavellium">
      <p>
        <time dateTime={notice.createdAt.toISOString()}>
          {dateLabel(notice.createdAt)} às {timeLabel(notice.createdAt)}
        </time>
        {notice.ticket !== PANEL_TICKET && ` · Chamado ${notice.ticket}`}
      </p>
      <p className="break-words">{notice.reason}</p>
      <Link href={SUPPORT_HISTORY_PATH} className="underline underline-offset-4">Ver histórico de acessos</Link>
    </Alert>
  );
}
