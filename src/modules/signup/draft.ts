import { createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { DraftForm } from "./draft-form";

export const DRAFT_TTL_DAYS = 30;

const secret = () => {
  const value = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET ausente.");
  return value;
};

const sign = (id: string) => createHmac("sha256", secret()).update(`retomar-cadastro:${id}`).digest("base64url");

/** Token assinado a partir do id: o mesmo vale para o navegador e para o link do follow-up. */
export const draftToken = (id: string) => `${id}.${sign(id)}`;

function draftId(token: string): string | null {
  const [id, signature] = token.split(".");
  if (!id || !signature) return null;
  const expected = Buffer.from(sign(id));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null;
}

export async function readDraft(token: string) {
  const id = draftId(token);
  return id ? prisma.signupDraft.findUnique({ where: { id } }) : null;
}

/**
 * Grava onde a pessoa parou. Quem não prova ter o token de um rascunho já
 * existente só o sobrescreve: nada do que estava lá volta para a tela.
 */
export async function saveDraft(form: DraftForm, step: number, now = new Date()): Promise<string> {
  const data = {
    name: form.name,
    phone: form.phone,
    data: { form, step } as unknown as Prisma.InputJsonObject,
  };
  const row = await prisma.signupDraft.upsert({
    where: { email: form.email },
    update: data,
    create: { email: form.email, whatsappOptInAt: now, ...data },
    select: { id: true },
  });
  return draftToken(row.id);
}

export async function deleteDraft(email: string) {
  await prisma.signupDraft.deleteMany({ where: { email } });
}
