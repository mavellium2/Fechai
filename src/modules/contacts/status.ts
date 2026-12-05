export type ContactStatusTone = "neutral" | "iris" | "signal" | "success";

/** Como a lista e o perfil do contato mostram `Lead.status`. */
export function contactStatus(status: string): { label: string; tone: ContactStatusTone } {
  const known: Record<string, { label: string; tone: ContactStatusTone }> = {
    new: { label: "novo", tone: "neutral" },
    warm: { label: "morno", tone: "iris" },
    hot: { label: "quente", tone: "signal" },
    scheduled: { label: "agendado", tone: "success" },
    lost: { label: "perdido", tone: "neutral" },
  };
  return known[status] ?? { label: status, tone: "neutral" };
}
