"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Switch } from "@/components/ui/switch";
import { CrmTaskFields, CrmTaskForm, LeadForm, type TaskDefaults } from "../../crm/CrmLeadForms";

export type NextContactTask = TaskDefaults & { id: string; when: string; overdue: boolean; channelName: string; assignee: string | null; opportunity: string | null; createdBy?: string | null };
type Choice = { id: string; name: string };
type Action = { kind: "completeTask" | "rescheduleTask" | "cancelTask"; task: NextContactTask };

/** O que está marcado com o contato: concluir, reagendar ou cancelar, e deixar o seguinte definido. */
export function NextContact({ leadId, tasks, users, canOperate, optedOut, startOpen = false }: {
  leadId: string; tasks: NextContactTask[]; users: Choice[]; canOperate: boolean; optedOut: boolean; startOpen?: boolean;
}) {
  const [action, setAction] = useState<Action | null>(null);
  return (
    <div className="space-y-4">
      {tasks.length === 0 ? (
        <p className="text-sm text-white/60">{optedOut ? "Este contato pediu para não receber envios." : <span className="text-warn">Sem próximo passo marcado.</span>}</p>
      ) : (
        <ul className="divide-y divide-white/10">
          {tasks.map((task, index) => (
            <li key={task.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-56">
                <p className={index ? "break-words text-sm text-white/80" : "break-words text-sm font-medium text-white"}>{task.text}</p>
                <p className="text-xs text-white/55">
                  {task.when} · {task.channelName} · {task.assignee ?? "Sem responsável"}
                  {task.opportunity && ` · ${task.opportunity}`}
                  {task.createdBy && ` · marcado por ${task.createdBy}`}
                  {task.overdue && <span className="text-warn"> · atrasado</span>}
                </p>
              </div>
              {canOperate && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="action" size="sm" onClick={() => setAction({ kind: "completeTask", task })}>Concluir</Button>
                  <Button variant="outline" size="sm" onClick={() => setAction({ kind: "rescheduleTask", task })}>Reagendar</Button>
                  <Button variant="ghost" size="sm" onClick={() => setAction({ kind: "cancelTask", task })}>Cancelar</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canOperate && (
        <details key={String(startOpen)} open={startOpen}>
          <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-control border border-ink/15 px-4 text-sm font-medium text-ink panel:border-white/20 panel:text-white">Marcar retorno</summary>
          <div className="mt-3"><CrmTaskForm leadId={leadId} users={users} /></div>
        </details>
      )}
      {action && (
        <TaskDialog key={`${action.kind}:${action.task.id}`} leadId={leadId} action={action} users={users}
          // Com outro contato já marcado, ou com opt-out, o seguinte fica por conta de quem decide.
          suggestNext={tasks.length === 1 && !optedOut} onClose={() => setAction(null)} />
      )}
    </div>
  );
}

const TITLES = { completeTask: "Concluir contato", rescheduleTask: "Reagendar contato", cancelTask: "Cancelar contato" };
const SUBMIT = { completeTask: "Concluir", rescheduleTask: "Salvar nova data", cancelTask: "Cancelar contato" };

function TaskDialog({ leadId, action: { kind, task }, users, suggestNext, onClose }: {
  leadId: string; action: Action; users: Choice[]; suggestNext: boolean; onClose: () => void;
}) {
  const [scheduleNext, setScheduleNext] = useState(suggestNext);
  const rescheduling = kind === "rescheduleTask";
  return (
    <Modal open onClose={onClose} title={TITLES[kind]} description={task.text}>
      <LeadForm leadId={leadId} operation={kind} feedback="Tarefa" onSuccess={onClose}>
        {(pending) => (
          <div className="space-y-4">
            <input type="hidden" name="taskId" value={task.id} />
            {rescheduling ? <CrmTaskFields users={users} pending={pending} defaults={task} /> : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-white">Marcar o próximo contato</span>
                  <Switch accent="signal" label="Marcar o próximo contato" checked={scheduleNext} onCheckedChange={setScheduleNext} disabled={pending} />
                </div>
                {scheduleNext
                  ? <><input type="hidden" name="scheduleNext" value="on" />
                      <CrmTaskFields users={users} pending={pending} prefix="next." defaults={{ text: "", dueAt: "", channel: task.channel, assignedUserId: task.assignedUserId }} /></>
                  : <p className="text-xs text-white/55">Sem outro contato marcado, esta pessoa aparece em “Sem próximo passo”.</p>}
              </>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>Voltar</Button>
              <Button type="submit" variant={kind === "cancelTask" ? "destructive" : "action"} loading={pending}>{SUBMIT[kind]}</Button>
            </div>
          </div>
        )}
      </LeadForm>
    </Modal>
  );
}
