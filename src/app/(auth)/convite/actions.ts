"use server";

import bcrypt from "bcryptjs";
import { z } from "zod";
import { BCRYPT_COST } from "@/lib/password";
import { strongPassword } from "@/lib/password-schema";
import { payloadTooLarge, rateLimit } from "@/lib/rate-limit";
import { TEAM_ROLE_LABELS } from "@/lib/permissions";
import { recordAudit } from "@/modules/audit/log";
import { requestContext } from "@/modules/auth/attempts";
import { acceptInvitation } from "@/modules/team/invitations";

const schema = z
  .object({
    token: z.string().min(1),
    name: z.string().trim().min(2, "Diga o seu nome, como a equipe vai ver.").max(120, "O nome passa de 120 caracteres."),
    password: strongPassword(),
    confirmPassword: z.string().min(1),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "As duas senhas precisam ser iguais.",
    path: ["confirmPassword"],
  });

export type AcceptInviteState = { ok?: boolean; error?: string } | null;

const INVALID = "Este convite não vale mais. Peça um novo a quem convidou você.";

/**
 * Aceite do convite (SEG-06): cria o login com o papel do convite. O convite é
 * reconferido aqui (pode ter vencido ou sido usado em outra aba) e usado uma
 * vez só, na mesma transação da criação do login.
 */
export async function acceptInviteAction(_prev: AcceptInviteState, formData: FormData): Promise<AcceptInviteState> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { ip } = await requestContext();
  if (!(await rateLimit("team:accept", ip, 20, 3_600)).allowed) {
    return { ok: false, error: "Muitas tentativas. Tente de novo em uma hora." };
  }

  const parsed = schema.safeParse({
    token: formData.get("token"),
    name: formData.get("name"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  const passwordHash = await bcrypt.hash(parsed.data.password, BCRYPT_COST);
  const accepted = await acceptInvitation({ token: parsed.data.token, name: parsed.data.name, passwordHash });
  if (!accepted.ok) {
    return {
      ok: false,
      error: accepted.problem === "email_taken"
        ? "Este e-mail já tem login no fechai. Entre com ele ou peça um convite para outro e-mail."
        : INVALID,
    };
  }

  await recordAudit({
    event: "team.invite_accepted",
    tenantId: accepted.tenantId,
    actor: { id: accepted.userId, email: accepted.email, role: "OWNER" },
    target: { type: "User", id: accepted.userId, label: parsed.data.name },
    after: { cargo: TEAM_ROLE_LABELS[accepted.teamRole] },
  });
  return { ok: true };
}
