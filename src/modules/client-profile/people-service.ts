import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { discardAvatar } from "@/modules/account/avatar-store";
import { mainContacts, mergePeople, orderContacts, personText, splitPartners, PERSON_LABELS, type Person, type PersonData } from "./people";
import { parseRelationship, relationshipText, RELATIONSHIP_FIELDS, RELATIONSHIP_LABELS, type RelationshipData } from "./relationship";
import { createRole, listRoles } from "./roles-service";
import type { ProfileSource } from "./service";

/** Equipe do cliente. Quem chama já conferiu `requireSuperadmin`. */

type Actor = { id: string; label: string } | null;
type Db = Prisma.TransactionClient;

async function readPeople(db: Db, tenantId: string): Promise<Person[]> {
  const [logins, rows] = await Promise.all([
    // Superadmin é da plataforma, não da equipe do cliente.
    db.user.findMany({ where: { tenantId, role: { not: "SUPERADMIN" } }, select: { id: true, name: true, email: true, phone: true, teamRole: true, active: true, avatarUrl: true } }),
    db.clientPerson.findMany({ where: { tenantId } }),
  ]);
  return mergePeople(logins, rows);
}

/** Último acesso de quem tem login; null sem registro. */
export async function lastAccessOf(tenantId: string, userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, tenantId }, select: { lastSeenAt: true } });
  return user?.lastSeenAt ?? null;
}

export function listPeople(tenantId: string) {
  return readPeople(prisma, tenantId);
}

/** Grava a posição de quem mudou de lugar e devolve as linhas do histórico. */
async function saveOrder(tx: Db, tenantId: string, ordered: Person[]) {
  const changes: { label: string; before: string | null; after: string | null }[] = [];
  for (const [index, person] of ordered.entries()) {
    if (person.contactRank === index + 1) continue;
    await tx.clientPerson.updateMany({ where: { id: person.id!, tenantId }, data: { contactRank: index + 1 } });
    changes.push({ label: `${person.name} · ${PERSON_LABELS.contactRank}`, before: personText("contactRank", person.contactRank), after: personText("contactRank", index + 1) });
  }
  return changes;
}

const entry = (tenantId: string, field: string, before: string | null, after: string | null, source: ProfileSource, actor: Actor) => ({
  tenantId,
  section: "team",
  field,
  oldValue: before === null ? Prisma.DbNull : before,
  newValue: after === null ? Prisma.DbNull : after,
  source,
  changedById: actor?.id ?? null,
  changedByLabel: actor?.label ?? null,
});

export async function savePerson(input: { tenantId: string; data: PersonData; source: ProfileSource; actor: Actor }):
  Promise<{ ok: true; changed: string[] } | { ok: false; problem: "not_found" | "unknown_role" }> {
  const { tenantId, data, source, actor } = input;
  const roles = await listRoles();
  if (data.jobRoleIds.some((id) => !roles.some((role) => role.id === id))) return { ok: false, problem: "unknown_role" };
  return prisma.$transaction(async (tx) => {
    const people = await readPeople(tx, tenantId);
    const current = data.userId
      ? people.find((person) => person.userId === data.userId)
      : data.id ? people.find((person) => person.id === data.id && !person.userId) : null;
    if (current === undefined) return { ok: false as const, problem: "not_found" as const };

    // Com login, nome e e-mail são os do usuário: a ficha não os altera.
    const draft = {
      name: current?.userId ? current.name : data.name,
      email: current?.userId ? current.email : data.email,
      phone: data.phone,
      jobRoleIds: data.jobRoleIds,
      sex: data.sex,
      birthDate: data.birthDate,
      buyingRole: data.buyingRole,
      contactRank: data.contactRank,
    };
    // A posição pedida vira a real: a ordem não tem buraco nem empate.
    const others = people.filter((person) => person !== current);
    const target = { ...draft, contactRank: data.contactRank } as Person;
    const ordered = orderContacts(others, target, data.contactRank);
    const next = { ...draft, contactRank: ordered.indexOf(target) + 1 || null };
    const changes = (Object.keys(PERSON_LABELS) as (keyof typeof PERSON_LABELS)[]).flatMap((field) => {
      // Pessoa nova: o contato principal parte de "não", o resto parte de vazio.
      const before = current ? personText(field, current[field], roles) : field === "contactRank" ? personText(field, null) : null;
      const after = personText(field, next[field], roles);
      return before === after ? [] : [{ label: `${next.name} · ${PERSON_LABELS[field]}`, before, after }];
    });
    if (!changes.length) return { ok: true as const, changed: [] };

    const row = { ...next, userId: current?.userId ?? null };
    if (current?.id) await tx.clientPerson.update({ where: { id: current.id, tenantId }, data: row });
    else await tx.clientPerson.create({ data: { ...row, tenantId } });
    // `target` já está na posição certa: só os outros são regravados.
    changes.push(...await saveOrder(tx, tenantId, ordered.map((person) => (person === target ? { ...target, contactRank: ordered.indexOf(target) + 1 } : person))));
    await tx.tenantProfileHistory.createMany({
      data: changes.map((change) => entry(tenantId, change.label, change.before, change.after, source, actor)),
    });
    return { ok: true as const, changed: changes.map((change) => change.label) };
  });
}

/** Só quem não tem login sai por aqui; login se desativa ou exclui na equipe da conta. */
export async function removePerson(input: { tenantId: string; id: string; source: ProfileSource; actor: Actor }) {
  const { tenantId, id, source, actor } = input;
  const result = await prisma.$transaction(async (tx) => {
    const person = (await readPeople(tx, tenantId)).find((item) => item.id === id && !item.userId);
    if (!person) return { ok: false as const };
    await tx.clientPerson.deleteMany({ where: { id, tenantId } });
    // Quem estava depois sobe uma posição.
    const moved = await saveOrder(tx, tenantId, mainContacts((await readPeople(tx, tenantId))));
    const changes = [{ label: `${person.name} · removida da equipe`, before: person.name, after: null }, ...moved];
    await tx.tenantProfileHistory.createMany({ data: changes.map((change) => entry(tenantId, change.label, change.before, change.after, source, actor)) });
    return { ok: true as const, name: person.name, avatarUrl: person.avatarUrl };
  });
  if (result.ok) await discardAvatar(result.avatarUrl);
  return result;
}

/** Cadastra na equipe, como Sócio, quem veio do CNPJ e ainda não está nela. */
export async function addPartners(input: { tenantId: string; partners: string[]; actor: Actor }) {
  const { tenantId, partners, actor } = input;
  const { role } = await createRole({ name: "Sócio" });
  return prisma.$transaction(async (tx) => {
    const { add, found } = splitPartners(partners, (await readPeople(tx, tenantId)).map((person) => person.name));
    if (add.length) {
      await tx.clientPerson.createMany({ data: add.map((name) => ({ tenantId, name, jobRoleIds: [role.id] })) });
      await tx.tenantProfileHistory.createMany({
        data: add.map((name) => entry(tenantId, `${name} · adicionada pelo CNPJ`, null, role.name, "admin", actor)),
      });
    }
    return { added: add, found };
  });
}

/** Grava o que a Mavellium sabe sobre a pessoa; quem só tinha login ganha a linha aqui. */
export async function saveRelationship(input: { tenantId: string; person: { id: string | null; userId: string | null }; data: RelationshipData; source: ProfileSource; actor: Actor }) {
  const { tenantId, person, data, source, actor } = input;
  return prisma.$transaction(async (tx) => {
    const current = (await readPeople(tx, tenantId)).find((item) => (person.userId ? item.userId === person.userId : item.id === person.id && !item.userId));
    if (!current) return { ok: false as const };
    const next = parseRelationship(data);
    const changes = RELATIONSHIP_FIELDS.flatMap((field) => {
      const before = relationshipText(field, current.relationship[field]);
      const after = relationshipText(field, next[field]);
      return before === after ? [] : [{ label: `${current.name} · ${RELATIONSHIP_LABELS[field]}`, before, after }];
    });
    if (!changes.length) return { ok: true as const, changed: [] };
    const relationship = next as Prisma.InputJsonObject;
    if (current.id) await tx.clientPerson.update({ where: { id: current.id, tenantId }, data: { relationship, userId: current.userId } });
    else await tx.clientPerson.create({ data: { tenantId, userId: current.userId, name: current.name, email: current.email, phone: current.phone, relationship } });
    await tx.tenantProfileHistory.createMany({ data: changes.map((change) => entry(tenantId, change.label, change.before, change.after, source, actor)) });
    return { ok: true as const, changed: changes.map((change) => change.label) };
  });
}

/**
 * Troca (ou tira, com `url` null) a foto de uma pessoa. Com login a foto é a
 * da conta dela no Fechai; sem login fica no cadastro.
 */
export async function setPersonPhoto(input: { tenantId: string; person: { id: string | null; userId: string | null }; url: string | null; source: ProfileSource; actor: Actor }) {
  const { tenantId, person, url, source, actor } = input;
  const result = await prisma.$transaction(async (tx) => {
    const current = (await readPeople(tx, tenantId)).find((item) => (person.userId ? item.userId === person.userId : item.id === person.id && !item.userId));
    if (!current) return null;
    if (current.userId) {
      await tx.user.updateMany({ where: { id: current.userId, tenantId }, data: { avatarUrl: url } });
      if (current.id) await tx.clientPerson.updateMany({ where: { id: current.id, tenantId }, data: { avatarUrl: null } });
    } else await tx.clientPerson.updateMany({ where: { id: current.id!, tenantId }, data: { avatarUrl: url } });
    await tx.tenantProfileHistory.createMany({
      data: [entry(tenantId, `${current.name} · Foto`, current.avatarUrl ? "com foto" : null, url ? "foto nova" : null, source, actor)],
    });
    return { name: current.name, previous: current.avatarUrl };
  });
  if (result) await discardAvatar(result.previous);
  return result;
}

