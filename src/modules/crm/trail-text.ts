import { crmDurationLabel } from "./sla";

export type TrailRow = { event: string; actorId: string | null; actorRole: string | null; meta: unknown };

const viaNames: Record<string, string> = { panel: "pelo painel", group: "pelo grupo", phone: "pelo celular da clínica", auto: "automaticamente, sem resposta da equipe" };
const triggerNames: Record<string, string> = { agent: "pelo agente", reaction: "por reação no celular da clínica", unanswered: "por pergunta sem resposta", campaign: "pela regra da campanha" };

/** Uma linha da trilha (CRM-11) em texto: quem, por onde e quanto tempo. Sem telefone nem conversa. */
export function trailEntry(event: TrailRow, names: Map<string, string>): { title: string; details: string | null } {
  const meta = event.meta && typeof event.meta === "object" && !Array.isArray(event.meta) ? event.meta as Record<string, unknown> : {};
  const text = (key: string) => (typeof meta[key] === "string" ? meta[key] as string : null);
  const num = (key: string) => (typeof meta[key] === "number" ? meta[key] as number : null);
  const person = (id: string | null | undefined) => (id ? names.get(id) ?? "pessoa da equipe" : null);
  const actor = person(event.actorId)
    ?? (event.actorRole === "GROUP" ? `número não vinculado${text("actorPhone") ? ` (${text("actorPhone")})` : ""}`
      : event.actorRole === "PHONE" ? "alguém pelo celular da clínica" : "Fechai");
  const wait = num("waitSeconds");
  const line = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ") || null;
  switch (event.event) {
    case "handoff.requested":
      return { title: "Transferido para a equipe", details: triggerNames[text("trigger") ?? ""] ?? null };
    case "handoff.assumed":
      return { title: `Assumido por ${actor}`, details: line(
        viaNames[text("via") ?? ""] ?? null,
        text("action") === "identify" ? "disse quem respondeu pelo celular" : null,
        wait === null ? null : `após ${crmDurationLabel(Math.floor(wait / 60))} de espera`) };
    case "handoff.transferred":
      return { title: `Transferido para ${person(text("toUserId")) ?? "outra pessoa da equipe"}`, details: `por ${actor}` };
    case "handoff.returned_to_ai":
      return { title: "Devolvido para a IA", details: text("via") === "auto" ? viaNames.auto : line(`por ${actor}`, viaNames[text("via") ?? ""] ?? null) };
    case "handoff.closed":
      return { title: "Atendimento encerrado", details: `por ${actor}` };
    case "handoff.sla_alerted":
      if (text("level") === "unanswered") return {
        title: "Pergunta ainda sem resposta",
        details: `Prazo de ${num("hours")} h atingido. A conversa continua com a equipe.`,
      };
      return { title: text("level") === "escalated" ? "Escalonado aos donos" : "Alerta de prazo no grupo",
        details: num("waitedMinutes") === null ? null : `aguardando há ${crmDurationLabel(num("waitedMinutes") ?? 0)}` };
    case "crm.tag_changed":
      return { title: `${text("action") === "remove" ? "Etiqueta removida" : "Etiqueta aplicada"}: ${text("tag") ?? ""}`, details: `por ${actor}` };
    case "crm.task_changed":
      return { title: { complete: "Tarefa concluída", cancel: "Tarefa cancelada", reschedule: "Tarefa reagendada" }[text("action") ?? ""] ?? "Tarefa criada", details: `por ${actor}` };
    case "crm.contact_edited": {
      if (meta.info === true) return { title: "Informações do contato atualizadas", details: `por ${actor}` };
      const fields = (text("fields") ?? "").split(",").filter(Boolean).map((key) => `{{${key}}}`).join(", ");
      return { title: "Dados do contato editados", details: line(fields || null, `por ${actor}`, text("via") === "contatos" ? "em Contatos" : null) };
    }
    case "crm.opt_out_changed":
      return { title: meta.optedOut === true ? "Marcado para não receber disparos" : "Voltou a poder receber disparos", details: `por ${actor}` };
    case "crm.stage_changed":
    case "crm.lost_reason_set":
      return { title: [text("fromStage"), text("toStage")].filter(Boolean).join(" → ") || "Etapa alterada",
        details: line(text("lossReason"), `por ${actor}`) };
    default:
      return { title: "Atualização no atendimento", details: null };
  }
}
