"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { noShowReasons } from "@/modules/crm/no-show-config";
import { CalendarCheck, Check, UserX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast/toast-provider";
import { useSaveFeedback } from "@/components/ui/toast/use-save-feedback";
import type { Attendance } from "@/modules/scheduling/dimensions";
import { cancelAppointmentAction, setAttendanceAction, setConfirmedAction } from "./actions";

/**
 * Ações de um compromisso de pé, uma por dimensão — nunca uma só que diga
 * tudo. O antigo "Concluir" fazia "realizado" valer como "compareceu".
 *
 * - **Antes do horário**: confirmar (o paciente disse que vem) e cancelar.
 * - **Depois do horário**: compareceu / faltou. Clicar de novo na marcação
 *   escolhida desfaz (volta a "não verificado").
 *
 * Quem pode o quê vem calculado do servidor (`canConfirm`/`canMarkAttendance`),
 * não do relógio do navegador; o servidor confere de novo na action.
 */
export function AppointmentActions({
  id,
  title,
  confirmed,
  attendance,
  reason, note,
  canConfirm,
  canMarkAttendance,
}: {
  id: string;
  title: string;
  confirmed: boolean;
  attendance: Attendance;
  reason?: string | null;
  note?: string | null;
  canConfirm: boolean;
  canMarkAttendance: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const toast = useToast();
  const save = useSaveFeedback({ entity: "agendamento" });

  async function run(task: () => ReturnType<typeof setAttendanceAction>) {
    const res = await save.run(task);
    if (res.ok) { setEditing(false); router.refresh(); }
    if ("warning" in res && typeof res.warning === "string") {
      toast.show({ kind: "warning", title: "Confira o cancelamento no Clinicorp", description: res.warning });
    }
  }

  const mark = (value: Attendance) => () => run(() => setAttendanceAction(id, attendance === value ? "unknown" : value));

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canConfirm && (
        <Button
          variant={confirmed ? "ghost" : "outline"}
          size="sm"
          loading={save.saving}
          aria-pressed={confirmed}
          onClick={() => run(() => setConfirmedAction(id, !confirmed))}
        >
          <CalendarCheck size={14} aria-hidden />
          {confirmed ? "Desfazer confirmação" : "Confirmar"}
        </Button>
      )}

      {canMarkAttendance && (
        <>
          <Button
            variant={attendance === "attended" ? "default" : "outline"}
            size="sm"
            disabled={save.saving}
            aria-pressed={attendance === "attended"}
            onClick={mark("attended")}
          >
            <Check size={14} aria-hidden />
            Compareceu
          </Button>
          <Button
            variant={attendance === "no_show" ? "default" : "outline"}
            size="sm"
            disabled={save.saving}
            aria-pressed={attendance === "no_show"}
            onClick={() => setEditing(true)}
          >
            <UserX size={14} aria-hidden />
            {attendance === "no_show" ? reason || "Faltou · Editar motivo" : "Faltou"}
          </Button>
          {editing && (
            <form className="grid w-full gap-3 rounded-control border border-current/15 p-3 text-sm" onSubmit={event => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void run(() => setAttendanceAction(id, "no_show", {
                reason: String(data.get("reason") ?? ""), note: String(data.get("note") ?? ""),
              }));
            }}>
              <label>Motivo da falta
                <select className="mt-1 w-full rounded-control border border-line-strong bg-surface p-2 text-fg" name="reason" defaultValue={reason ?? ""}>
                  <option value="">Não informado</option>
                  {noShowReasons.map(item => <option key={item}>{item}</option>)}
                </select>
              </label>
              <label>Observação opcional
                <textarea className="mt-1 w-full rounded-control border border-line-strong bg-surface p-2 text-fg" name="note" defaultValue={note ?? ""} maxLength={300} />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" type="submit" disabled={save.saving}>Salvar falta</Button>
                <Button size="sm" type="button" variant="outline" onClick={() => setEditing(false)}>Fechar</Button>
                {attendance === "no_show" && <Button size="sm" type="button" variant="outline" disabled={save.saving} onClick={mark("no_show")}>Desfazer falta</Button>}
              </div>
            </form>
          )}
        </>
      )}

      {/* Consulta que já teve comparecimento marcado não se cancela: o que
          aconteceu não deixa de ter acontecido. Desfaça a marcação antes. */}
      {attendance === "unknown" && (
        <ConfirmButton
          size="sm"
          aria-label={`Cancelar ${title}`}
          confirm={{
            title: `Cancelar ${title}?`,
            description:
              "O horário volta a ficar livre. Se a conta estiver conectada ao Google Agenda, o evento também é removido de lá. O contato não é avisado automaticamente.",
            confirmLabel: "Cancelar compromisso",
            tone: "danger",
          }}
          onConfirm={() => run(() => cancelAppointmentAction(id))}
        >
          <X size={14} aria-hidden />
          Cancelar
        </ConfirmButton>
      )}
    </div>
  );
}
