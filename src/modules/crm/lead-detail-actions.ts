import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dayKeyInZone, parseLocalDateTime, timeInZone } from "@/modules/scheduling/time";
import { lockCrmAdmission } from "./admission";
import { workspaceLeads } from "./lead-scope";
import { CRM_TIME_ZONE } from "./board-filters";
import { recordCrmTrail } from "./trail";
import { teamMemberWhere } from "@/modules/team/members";
import type { ContactChannel } from "@/modules/contacts/next-contact";

export function parseCrmTaskDue(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const [date, time] = value.split("T");
  const dueAt = parseLocalDateTime(date, time, CRM_TIME_ZONE);
  if (!dueAt || dayKeyInZone(dueAt, CRM_TIME_ZONE) !== date || timeInZone(dueAt, CRM_TIME_ZONE) !== time) return null;
  return dueAt;
}

export type TaskInput = { text: string; dueAt: Date; assignedUserId: string | null; channel?: ContactChannel };

type Edit =
  | { kind: "addTag"; tagId: string }
  | { kind: "newTag"; name: string }
  | { kind: "removeTag"; tagId: string }
  | ({ kind: "createTask" } & TaskInput)
  | ({ kind: "rescheduleTask"; taskId: string } & TaskInput)
  /** Concluir ou cancelar já pode deixar o seguinte marcado, na mesma gravação. */
  | { kind: "completeTask" | "cancelTask"; taskId: string; next?: TaskInput };

type Trail = { event: "crm.tag_changed" | "crm.task_changed"; meta: Record<string, string> };

/**
 * A action resolve a sessão e valida o formato. As referências ficam sempre no
 * escopo da conta. O que mudou de fato vira um evento na trilha (CRM-11), com o
 * nome da etiqueta ou o id da tarefa (nunca o texto da tarefa).
 */
export async function editCrmLead(tenantId: string, leadId: string, edit: Edit, actorUserId?: string) {
  const trail: Trail[] = [];
  const result = await applyCrmLeadEdit(tenantId, leadId, edit, (change) => { trail.push(change); });
  if (result === "ok" && actorUserId) {
    for (const change of trail) {
      await recordCrmTrail({ tenantId, leadId, event: change.event, actor: { kind: "user", userId: actorUserId }, meta: change.meta });
    }
  }
  return result;
}

function applyCrmLeadEdit(tenantId: string, leadId: string, edit: Edit, onChange: (change: Trail) => void) {
  return prisma.$transaction(async (db) => {
    await lockCrmAdmission(db, tenantId, "shared");
    const lead = await db.lead.findFirst({ where: { ...workspaceLeads(tenantId), id: leadId }, select: { id: true } });
    if (!lead) return "unavailable";
    const scope = { tenantId, leadId };

    switch (edit.kind) {
      case "newTag": {
        const key = edit.name.normalize("NFKC").toLocaleLowerCase("pt-BR");
        await db.tag.createMany({ data: { tenantId, key, name: edit.name }, skipDuplicates: true });
        const tag = await db.tag.findUniqueOrThrow({
          where: { tenantId_key: { tenantId, key } },
          select: { id: true, name: true },
        });
        const added = await db.leadTag.createMany({ data: { ...scope, tagId: tag.id }, skipDuplicates: true });
        if (added.count) onChange({ event: "crm.tag_changed", meta: { action: "add", tagId: tag.id, tag: tag.name } });
        return "ok";
      }
      case "addTag": {
        const tag = await db.tag.findUnique({ where: { tenantId_id: { tenantId, id: edit.tagId } }, select: { id: true, name: true } });
        if (!tag) return "unavailable";
        const added = await db.leadTag.createMany({ data: { ...scope, tagId: tag.id }, skipDuplicates: true });
        if (added.count) onChange({ event: "crm.tag_changed", meta: { action: "add", tagId: tag.id, tag: tag.name } });
        return "ok";
      }
      case "removeTag": {
        const removed = await db.leadTag.deleteMany({ where: { ...scope, tagId: edit.tagId } });
        if (removed.count) {
          const tag = await db.tag.findUnique({ where: { tenantId_id: { tenantId, id: edit.tagId } }, select: { name: true } });
          onChange({ event: "crm.tag_changed", meta: { action: "remove", tagId: edit.tagId, tag: tag?.name ?? "" } });
        }
        return "ok";
      }
      case "createTask": {
        if (!await validAssignee(db, tenantId, edit.assignedUserId)) return "unavailable";
        await createTask(db, scope, edit, onChange);
        return "ok";
      }
      case "rescheduleTask": {
        if (!await validAssignee(db, tenantId, edit.assignedUserId)) return "unavailable";
        const changed = await db.leadTask.updateMany({ where: { ...scope, id: edit.taskId, completedAt: null }, data: taskData(edit) });
        if (!changed.count) return "unavailable";
        onChange({ event: "crm.task_changed", meta: { action: "reschedule", taskId: edit.taskId, dueAt: edit.dueAt.toISOString() } });
        return "ok";
      }
      case "completeTask":
      case "cancelTask": {
        if (edit.next && !await validAssignee(db, tenantId, edit.next.assignedUserId)) return "unavailable";
        const task = await db.leadTask.findFirst({ where: { ...scope, id: edit.taskId }, select: { completedAt: true } });
        if (!task) return "unavailable";
        // Quem chega depois não encerra de novo nem marca um segundo próximo contato.
        if (task.completedAt) return "ok";
        const canceled = edit.kind === "cancelTask";
        const done = await db.leadTask.updateMany({
          where: { ...scope, id: edit.taskId, completedAt: null },
          data: { completedAt: new Date(), result: canceled ? "canceled" : "done" },
        });
        if (!done.count) return "ok";
        onChange({ event: "crm.task_changed", meta: { action: canceled ? "cancel" : "complete", taskId: edit.taskId } });
        if (edit.next) await createTask(db, scope, edit.next, onChange);
        return "ok";
      }
    }
  });
}

type Db = Prisma.TransactionClient;

async function validAssignee(db: Db, tenantId: string, userId: string | null) {
  return !userId || Boolean(await db.user.findFirst({ where: { id: userId, ...teamMemberWhere(tenantId) }, select: { id: true } }));
}

const taskData = ({ text, dueAt, assignedUserId, channel }: TaskInput) => ({ text, dueAt, assignedUserId, channel });

async function createTask(db: Db, scope: { tenantId: string; leadId: string }, input: TaskInput, onChange: (change: Trail) => void) {
  const task = await db.leadTask.create({ data: { ...scope, ...taskData(input) }, select: { id: true } });
  onChange({ event: "crm.task_changed", meta: { action: "create", taskId: task.id, dueAt: input.dueAt.toISOString() } });
}
